// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file is the OpenAI SDK transport layer, which is not part of the new architecture.
// Translation will use Google Translate service instead.

/**
 * OpenAI Service - Transport-only interface to OpenAI SDK
 *
 * Responsibilities:
 * - Stateless OpenAI SDK wrapper with timeouts, retries, and circuit breaker
 * - Handle authentication, base URL configuration, and headers
 * - Implement retry logic for idempotent operations (429, 5xx)
 * - Provide structured error mapping to AppError codes
 * - NO prompt logic, NO business rules, NO response ranking/deduplication
 *
 * Architecture: Integration (thin API client)
 * Dependencies: openai SDK, utils/circuitBreaker, errors/AppError
 * Used by: OpenAIManager (never called directly by controllers)
 *
 * Environment Variables:
 * - OPENAI_API_KEY (required) - OpenAI API authentication key
 * - OPENAI_MODEL (default: 'gpt-4') - Model name for requests
 * - OPENAI_TIMEOUT_MS (default: 45000) - Request timeout in ms
 * - OPENAI_RETRIES (default: 2) - Max retry attempts for 5xx/429
 * - OPENAI_BASE_URL (optional) - Custom base URL for API
 * - OPENAI_CB_* - Circuit breaker configuration
 *
 * @module integrations/OpenAIService
 */

const https = require('https');
const { logger } = require('../utils/logger');
const { AppError } = require('../errors/AppError');
const { extractErrorInfo } = require('../utils/aiJson');

// Environment configuration
const OPENAI_ENABLED = process.env.OPENAI_ENABLED !== 'false'; // Default true
const OPENAI_MODE = process.env.OPENAI_MODE || 'mock'; // mock | live | recorded
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com';
const OPENAI_ORG_ID = process.env.OPENAI_ORG_ID; // Optional
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4';
// Timeout configuration: 0 = no timeout, number = timeout in ms
const OPENAI_TIMEOUT_MS = Number(process.env.OPENAI_TIMEOUT_MS) || 45000; // 45s default
const OPENAI_RETRIES = Number(process.env.OPENAI_RETRIES) || 2;

// Circuit breaker configuration
const OPENAI_CB_FAILURE_THRESHOLD = Number(process.env.OPENAI_CB_FAILURE_THRESHOLD) || 5;
const OPENAI_CB_COOLDOWN_MS = Number(process.env.OPENAI_CB_COOLDOWN_MS) || 30000;

// Circuit breakers by base URL
const circuitBreakers = new Map();

/**
 * Circuit Breaker implementation for OpenAI endpoints
 * Provides protection against cascading failures
 */
class CircuitBreaker {
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold || OPENAI_CB_FAILURE_THRESHOLD;
    this.cooldownMs = options.cooldownMs || OPENAI_CB_COOLDOWN_MS;

    this.state = 'CLOSED'; // CLOSED | OPEN | HALF_OPEN
    this.failureCount = 0;
    this.lastFailureTime = 0;
    this.nextAttemptTime = 0;
  }

  /**
   * Get current circuit breaker state
   * @returns {string} Current state: 'CLOSED' | 'OPEN' | 'HALF_OPEN'
   */
  getState() {
    const now = Date.now();

    if (this.state === 'OPEN' && now >= this.nextAttemptTime) {
      this.state = 'HALF_OPEN';
      logger.debug(
        {
          state: this.state,
          cooldownMs: this.cooldownMs,
        },
        'openai-cb:state-transition'
      );
    }

    return this.state;
  }

  /**
   * Check if request can proceed
   * @throws {AppError} When circuit breaker is OPEN
   */
  canExecute() {
    const state = this.getState();

    if (state === 'OPEN') {
      throw new AppError('OPENAI_BREAKER_OPEN', 503, 'OpenAI circuit breaker is OPEN', {
        state,
        failureCount: this.failureCount,
      });
    }

    return true;
  }

  /**
   * Record successful execution
   */
  recordSuccess() {
    const wasOpen = this.state === 'OPEN' || this.state === 'HALF_OPEN';

    this.failureCount = 0;
    this.state = 'CLOSED';

    if (wasOpen) {
      logger.debug(
        {
          state: this.state,
          resetFailures: true,
        },
        'openai-cb:state-transition'
      );
    }
  }

  /**
   * Record failed execution
   */
  recordFailure() {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.nextAttemptTime = this.lastFailureTime + this.cooldownMs;

      logger.debug(
        {
          state: this.state,
          failureCount: this.failureCount,
          threshold: this.failureThreshold,
          nextAttemptMs: this.cooldownMs,
        },
        'openai-cb:state-transition'
      );
    }
  }
}

/**
 * Get circuit breaker for base URL
 * @param {string} baseUrl - OpenAI base URL
 * @returns {CircuitBreaker} Circuit breaker instance
 */
function getCircuitBreaker(baseUrl) {
  if (!circuitBreakers.has(baseUrl)) {
    circuitBreakers.set(baseUrl, new CircuitBreaker());
  }
  return circuitBreakers.get(baseUrl);
}

/**
 * Sleep utility for retries and backoff
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calculate exponential backoff delay
 * @param {number} attempt - Attempt number (0-based)
 * @returns {number} Delay in milliseconds
 */
function calculateBackoff(attempt) {
  const baseDelay = 200;
  const maxDelay = 1500;
  const delay = baseDelay * Math.pow(2, attempt);
  return Math.min(delay, maxDelay);
}

/**
 * Make HTTP request to OpenAI API with timeout and error handling
 * @param {Object} options - Request options
 * @returns {Promise<Object>} Response data
 */
async function makeHttpRequest(options) {
  const { url, method, headers, body, timeoutMs } = options;

  return new Promise((resolve, reject) => {
    const controller = new AbortController();

    // Only set timeout if timeoutMs > 0 (0 = no timeout)
    let timeoutId = null;
    if (timeoutMs > 0) {
      timeoutId = setTimeout(() => {
        controller.abort();
      }, timeoutMs);
    }

    const requestOptions = new URL(url);
    const requestHeaders = { ...headers };

    // Log request (with redacted secrets)
    const logHeaders = { ...requestHeaders };
    if (logHeaders.Authorization) {
      logHeaders.Authorization = 'Bearer ***REDACTED***';
    }

    logger.debug(
      {
        method,
        url: `${requestOptions.origin}${requestOptions.pathname}`,
        headers: logHeaders,
        // correlationId removed,
        bodyLength: body?.length || 0,
      },
      'openai-transport:request'
    );

    const req = https.request(
      {
        hostname: requestOptions.hostname,
        port: requestOptions.port || 443,
        path: requestOptions.pathname,
        method,
        headers: requestHeaders,
        signal: controller.signal,
      },
      res => {
        if (timeoutId) clearTimeout(timeoutId);

        let data = '';
        res.on('data', chunk => {
          data += chunk;
        });

        res.on('end', () => {
          try {
            const responseData = JSON.parse(data);

            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({
                status: res.statusCode,
                headers: res.headers,
                data: responseData,
              });
            } else {
              const error = new Error(
                `HTTP ${res.statusCode}: ${responseData.error?.message || 'Unknown error'}`
              );
              error.response = {
                status: res.statusCode,
                headers: res.headers,
                data: responseData,
              };
              reject(error);
            }
          } catch (parseError) {
            const error = new Error(`Invalid JSON response: ${parseError.message}`);
            error.response = {
              status: res.statusCode,
              headers: res.headers,
              data: data,
            };
            reject(error);
          }
        });
      }
    );

    req.on('error', error => {
      if (timeoutId) clearTimeout(timeoutId);
      reject(error);
    });

    // Disable Node.js built-in timeout handling since we use AbortController
    req.setTimeout(0); // Explicitly disable any default timeout
    req.setNoDelay(true); // Disable Nagle algorithm for faster responses

    req.on('timeout', () => {
      if (timeoutId) clearTimeout(timeoutId);
      const error = new Error('Request timeout');
      error.name = 'AbortError';
      reject(error);
    });

    if (body) {
      req.write(body);
    }

    req.end();
  });
}

/**
 * Create structured response from OpenAI API with full resilience patterns
 * 
 * @param {Object} payload - OpenAI request payload
 * @param {string} payload.model - Model name (e.g., 'gpt-4')
//  * @param {number} [payload.temperature] - Sampling temperature 0.0-2.0
 * @param {number} [payload.max_output_tokens] - Maximum tokens in response
 * @param {Object} payload.text - Text format configuration
 * @param {Object} payload.text.format - Output format configuration
 * @param {string} payload.text.format.type - Format type: 'json_object', 'text', or 'json_schema'
 * @param {Array} [payload.tools] - Available tools (e.g., web_search)
 * @param {string} [payload.tool_choice] - Tool selection strategy
 * @param {string} payload.input - Combined prompt and user input
 * @param {string} [payload.mockResponse] - Mock response for testing
 * @param {Object} [payload.headers] - Additional headers for request
 * @returns {Promise<Object>} OpenAI API response with structured output
 * @throws {AppError} Mapped error codes for various failure scenarios
 */
async function createResponse(payload) {
  const startTime = Date.now();
  // Correlation tracking removed for simplicity

  // Check current environment state (allow runtime changes)
  const currentEnabled = process.env.OPENAI_ENABLED !== 'false';
  const currentMode = process.env.OPENAI_MODE || 'mock';

  const timeoutDisplay = OPENAI_TIMEOUT_MS === 0 ? 'no timeout' : `${OPENAI_TIMEOUT_MS}ms`;
  logger.debug(
    {
      model: payload.model || OPENAI_MODEL,
      mode: currentMode,
      enabled: currentEnabled,
      hasJsonFormat: Boolean(payload.text?.format?.type === 'json_object'),
      inputLength: payload.input?.length || 0,
      toolsCount: Array.isArray(payload.tools) ? payload.tools.length : 0,
      timeout: timeoutDisplay,
    },
    'openai-service:create:start'
  );

  // Handle disabled mode
  if (!currentEnabled) {
    logger.info({ mode: 'disabled' }, 'openai-service:disabled');
    return {
      mock: true,
      disabled: true,
      output_text: '{}',
      model: payload.model || OPENAI_MODEL,
      usage: { total_tokens: 0 },
      latencyMs: Date.now() - startTime,
    };
  }

  // Handle mock mode
  if (currentMode === 'mock') {
    const mockResponse = payload.mockResponse || '{}';

    logger.info(
      {
        mode: currentMode,
        mockResponseLength: mockResponse.length,
        // correlationId removed
      },
      'openai-service:mock'
    );

    // Simulate API latency
    await sleep(50 + Math.random() * 200);

    return {
      mock: true,
      output_text: mockResponse,
      model: payload.model || OPENAI_MODEL,
      usage: { total_tokens: mockResponse.length },
      latencyMs: Date.now() - startTime,
    };
  }

  // Handle recorded mode (read fixtures)
  if (currentMode === 'recorded') {
    // TODO: Implement fixture reading in future phases
    logger.info(
      {
        mode: currentMode,
        fallbackToMock: true,
        // correlationId removed
      },
      'openai-service:recorded-fallback'
    );

    const fallbackResponse = payload.mockResponse || '{}';
    return {
      mock: true,
      recorded: true,
      output_text: fallbackResponse,
      model: payload.model || OPENAI_MODEL,
      usage: { total_tokens: fallbackResponse.length },
      latencyMs: Date.now() - startTime,
    };
  }

  // Live mode - full transport implementation
  if (currentMode === 'live') {
    if (!OPENAI_API_KEY) {
      throw new AppError('OPENAI_AUTH_FAILED', 401, 'OpenAI API key is required for live mode', {
        baseUrl: OPENAI_BASE_URL,
      });
    }

    const circuitBreaker = getCircuitBreaker(OPENAI_BASE_URL);

    // Check circuit breaker before attempting request
    try {
      circuitBreaker.canExecute();
    } catch (error) {
      logger.warn(
        {
          breakerState: circuitBreaker.getState(),
          failureCount: circuitBreaker.failureCount,
          // correlationId removed
        },
        'openai-service:breaker-open'
      );
      throw error;
    }

    // Prepare request body for Responses API
    const requestBody = {
      model: payload.model || OPENAI_MODEL || 'gpt-5',
    };

    // Add input array for Responses API
    if (payload.input && Array.isArray(payload.input)) {
      requestBody.input = payload.input;
    } else if (payload.input) {
      requestBody.input = payload.input;
    } else {
      throw new Error('Input array is required for Responses API');
    }

    // Modalities not supported in current Responses API version

    // Add text format if provided
    if (payload.text) {
      requestBody.text = payload.text;
    }

    // Add optional parameters only if they have values and are supported
    // Note: Some models don't support certain parameters
    const modelName = payload.model || OPENAI_MODEL || 'gpt-4o';
    console.log('modelName: ', modelName);
    console.log('==============================================');

    // Only add temperature for compatible models (gpt-5 doesn't support temperature)
    if (
      payload.temperature !== undefined &&
      !['gpt-5', 'o1-preview', 'o1-mini'].includes(modelName)
    ) {
      requestBody.temperature = payload.temperature;
    }

    if (payload.max_output_tokens !== undefined) {
      requestBody.max_output_tokens = payload.max_output_tokens;
    }

    // Add tools if provided (but not when using JSON format due to OpenAI limitations)
    const isJsonFormat = requestBody.text?.format?.type === 'json_object';
    if (payload.tools && !isJsonFormat) {
      requestBody.tools = payload.tools;
    }
    if (payload.tool_choice && !isJsonFormat) {
      requestBody.tool_choice = payload.tool_choice;
    }

    // Log warning if tools are being skipped due to JSON format
    if (payload.tools && isJsonFormat) {
      logger.warn(
        {
          message: 'Tools skipped due to JSON format incompatibility with OpenAI API',
          toolsCount: payload.tools.length,
        },
        'openai-service:tools-skipped'
      );
    }

    // Prepare headers
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      ...(payload.headers || {}),
    };

    if (OPENAI_ORG_ID) {
      headers['OpenAI-Organization'] = OPENAI_ORG_ID;
    }

    const url = `${OPENAI_BASE_URL}/v1/responses`;

    // Debug logging for development
    const requestTimeoutDisplay = OPENAI_TIMEOUT_MS === 0 ? 'no timeout' : `${OPENAI_TIMEOUT_MS}ms`;
    logger.debug(
      {
        url,
        modelUsed: requestBody.model,
        hasJsonFormat: Boolean(requestBody.text?.format?.type),
        inputLength: requestBody.input?.length || 0,
        timeout: requestTimeoutDisplay,
      },
      'openai-service:request-prepared'
    );

    const maxAttempts = 1 + OPENAI_RETRIES;
    let lastError;

    // Retry loop
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const isLastAttempt = attempt === maxAttempts - 1;
      const attemptStartTime = Date.now();

      try {
        // Apply backoff delay (except for first attempt)
        if (attempt > 0) {
          const backoffMs = calculateBackoff(attempt - 1);
          logger.info(
            {
              attempt: attempt + 1,
              maxAttempts,
              backoffMs,
              totalElapsedMs: Date.now() - startTime,
              // correlationId removed
            },
            'openai-service:retry-backoff'
          );

          await sleep(backoffMs);
        }

        // Log request start with timeout configuration
        const attemptTimeoutDisplay =
          OPENAI_TIMEOUT_MS === 0 ? 'no timeout' : `${OPENAI_TIMEOUT_MS}ms`;
        logger.info(
          {
            attempt: attempt + 1,
            maxAttempts,
            timeout: attemptTimeoutDisplay,
            model: requestBody.model,
          },
          `Starting OpenAI request with timeout=${attemptTimeoutDisplay}`
        );

        const response = await makeHttpRequest({
          url,
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
          timeoutMs: OPENAI_TIMEOUT_MS,
        });

        // Success - record in circuit breaker and return
        circuitBreaker.recordSuccess();

        const attemptLatency = Date.now() - attemptStartTime;
        const totalLatency = Date.now() - startTime;

        logger.info(
          {
            status: response.status,
            model: requestBody.model,
            attempt: attempt + 1,
            attemptLatencyMs: attemptLatency,
            totalLatencyMs: totalLatency,
            timeout: attemptTimeoutDisplay,
            timedOut: false,
            usage: response.data.usage,
          },
          `OpenAI request completed in ${attemptLatency}ms (${timeoutDisplay})`
        );

        return {
          ...response.data,
          latencyMs: Date.now() - startTime,
          attempt: attempt + 1,
        };
      } catch (error) {
        const errorInfo = extractErrorInfo(error);
        lastError = error;

        // Record failure in circuit breaker
        circuitBreaker.recordFailure();

        logger.warn(
          {
            error: errorInfo.message,
            status: errorInfo.status,
            attempt: attempt + 1,
            maxAttempts,
            retryAfterMs: errorInfo.retryAfterMs,
            // correlationId removed
          },
          'openai-service:attempt-failed'
        );

        // Determine if we should retry
        const shouldRetry = !isLastAttempt && isRetryableError(errorInfo.status);

        if (!shouldRetry) {
          break;
        }

        // Handle Retry-After for 429 responses
        if (errorInfo.status === 429 && errorInfo.retryAfterMs) {
          logger.debug(
            {
              retryAfterMs: errorInfo.retryAfterMs,
              // correlationId removed
            },
            'openai-service:retry-after-wait'
          );

          await sleep(errorInfo.retryAfterMs);
        }
      }
    }

    // All retries failed - map error and throw
    const finalError = mapHttpErrorToAppError(lastError, {
      baseUrl: OPENAI_BASE_URL,
      model: requestBody.model,
      attempts: maxAttempts,
      timeoutMs: OPENAI_TIMEOUT_MS,
    });

    logger.error(
      {
        error: finalError.message,
        code: finalError.code,
        status: finalError.status,
        attempts: maxAttempts,
        latencyMs: Date.now() - startTime,
        // correlationId removed
      },
      'openai-service:final-failure'
    );

    throw finalError;
  }

  // Unknown mode
  throw new AppError('OPENAI_CONFIG_ERROR', 500, `Unknown OPENAI_MODE: ${currentMode}`, {
    mode: currentMode,
    supportedModes: ['mock', 'live', 'recorded'],
  });
}

/**
 * Check if HTTP status code is retryable
 * @param {number} status - HTTP status code
 * @returns {boolean} Whether the error is retryable
 */
function isRetryableError(status) {
  if (!status) return true; // Network errors are retryable
  if (status === 429) return true; // Rate limits are retryable
  if (status >= 500 && status < 600) return true; // Server errors are retryable
  return false; // 4xx errors (except 429) are not retryable
}

/**
 * Map HTTP error to standardized AppError
 * @param {Error} error - Original HTTP error
 * @param {Object} context - Additional context for error
 * @returns {AppError} Mapped application error
 */
function mapHttpErrorToAppError(error, context = {}) {
  const errorInfo = extractErrorInfo(error);

  // Timeout errors - use specific timeout error code
  if (error.name === 'AbortError' || error.message.includes('timeout')) {
    const timeoutDisplay =
      context.timeoutMs === 0
        ? 'no timeout configured'
        : context.timeoutMs
          ? `${context.timeoutMs}ms`
          : 'unknown timeout';
    return new AppError('UPSTREAM_TIMEOUT', 503, `OpenAI request timeout (${timeoutDisplay})`, {
      ...context,
      timeout: true,
      errorType: 'timeout',
    });
  }

  // Network errors (no status code)
  if (!errorInfo.status) {
    return new AppError('UPSTREAM_NETWORK_ERROR', 503, 'OpenAI network connection failed', {
      ...context,
      errorType: 'network',
    });
  }

  switch (errorInfo.status) {
    case 401:
      return new AppError('OPENAI_AUTH_FAILED', 401, 'OpenAI authentication failed', {
        ...context,
        errorType: 'auth',
      });

    case 429:
      return new AppError('UPSTREAM_RATE_LIMITED', 429, 'OpenAI rate limit exceeded', {
        ...context,
        retryAfterMs: errorInfo.retryAfterMs,
        errorType: 'rate_limit',
      });

    case undefined: // Network errors
      return new AppError(
        'UPSTREAM_UNAVAILABLE',
        503,
        `OpenAI network error: ${errorInfo.message}`,
        context
      );

    default:
      if (errorInfo.status >= 500) {
        return new AppError(
          'UPSTREAM_UNAVAILABLE',
          503,
          `OpenAI server error: ${errorInfo.message}`,
          { ...context, status: errorInfo.status }
        );
      } else {
        return new AppError(
          'OPENAI_ERROR',
          errorInfo.status || 500,
          `OpenAI client error: ${errorInfo.message}`,
          { ...context, status: errorInfo.status }
        );
      }
  }
}

/**
 * OpenAI responses client with structured outputs support
 * Provides transport-layer access to OpenAI API with resilience patterns
 */
const responses = {
  create: createResponse,
};

/**
 * Health check for OpenAI service availability
 *
 * @returns {Promise<Object>} Service health status
 * @returns {boolean} returns.available - Service availability
 * @returns {string} returns.model - Configured model name
 * @returns {number} returns.latencyMs - Last known latency
 *
 * TODO: Implement health check with lightweight API call
 */
async function checkHealth() {
  // TODO: Implement health check:
  // 1. Minimal API call (e.g., models list or simple completion)
  // 2. Measure latency and availability
  // 3. Return structured health status
  // 4. Cache results for 30-60s to avoid quota impact

  throw new Error('OpenAI health check not implemented yet');
}

/**
 * Get circuit breaker state for testing
 * @param {string} [baseUrl] - Base URL to check (defaults to OPENAI_BASE_URL)
 * @returns {string} Circuit breaker state: 'CLOSED' | 'OPEN' | 'HALF_OPEN'
 */
function getCircuitBreakerState(baseUrl = OPENAI_BASE_URL) {
  const breaker = circuitBreakers.get(baseUrl);
  return breaker ? breaker.getState() : 'CLOSED';
}

/**
 * Reset circuit breaker for testing
 * @param {string} [baseUrl] - Base URL to reset (defaults to OPENAI_BASE_URL)
 */
function resetCircuitBreaker(baseUrl = OPENAI_BASE_URL) {
  const breaker = circuitBreakers.get(baseUrl);
  if (breaker) {
    breaker.state = 'CLOSED';
    breaker.failureCount = 0;
    breaker.lastFailureTime = 0;
    breaker.nextAttemptTime = 0;
  }
}

module.exports = {
  responses,
  checkHealth,
  // Test utilities
  getCircuitBreakerState,
  resetCircuitBreaker,
};
