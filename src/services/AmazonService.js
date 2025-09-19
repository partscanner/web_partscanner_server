/**
 * IO-only to Amazon RapidAPI. Receives { searchClean, oemNumbers?, country?, page? }. Uses shared http + circuitBreaker. No ranking/policy.
 * 
 * Responsibilities:
 * - Single purpose: perform IO to Amazon RapidAPI
 * - Accept prepared payloads from Controllers
 * - Use shared utils/http.js and utils/circuitBreaker.js
 * - Implement timeouts, retries with backoff, expose typed errors
 * - NO prompt building, NO business rules, NO response ranking
 * 
 * Input: { searchClean, oemNumbers?, country?, page? }
 * Output: Raw/minimally normalized RapidAPI response + telemetry metadata
 * 
 * Layer: Services (IO execution only)
 * Dependencies: utils/http, utils/circuitBreaker, config
 * 
 * @module services/AmazonService
 */

const { createHttpClient, withRetries, withLogging } = require('../utils/http');
const { withCircuitBreaker } = require('../utils/circuitBreaker');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const amazonConfig = require('../config/amazon.config');

// Create configured HTTP client for Amazon API
const baseClient = createHttpClient({
  timeoutMs: amazonConfig.timeoutMs,
  baseURL: amazonConfig.baseURL,
  headers: {
    'x-rapidapi-key': amazonConfig.apiKey,
    'x-rapidapi-host': amazonConfig.host,
    'Accept': 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  }
});

// Wrap with retry logic and circuit breaker
const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: amazonConfig.retries,
      baseDelayMs: amazonConfig.baseDelayMs,
      factor: 2
    }),
    { 
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization'] 
    }
  ),
  amazonConfig.host // Circuit breaker keyed by hostname
);

/**
 * Create telemetry metadata
 * @param {Object} params - Request parameters
 * @param {number} startTime - Request start timestamp
 * @returns {Object} Telemetry object
 */
function createTelemetry(params, startTime) {
  return {
    searchCleanLength: params.searchClean?.length || 0,
    oemNumbersCount: Array.isArray(params.oemNumbers) ? params.oemNumbers.length : 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString()
  };
}

/**
 * Parse Amazon API response
 * @param {Response} response - Fetch response object
 * @returns {Promise<Object>} Parsed response data
 */
async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  
  if (contentType.includes('application/json')) {
    return await response.json();
  }
  
  // Fallback to text if not JSON
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: 'Invalid response format', raw: text };
  }
}

/**
 * Search Amazon marketplace via RapidAPI
 * @param {Object} params - Search parameters
 * @param {string} params.searchClean - Clean search query (required)
 * @param {string[]} [params.oemNumbers] - OEM part numbers for context
 * @param {string} [params.country='US'] - Country code
 * @param {number} [params.page=1] - Page number (1-5 limit)
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ searchClean, oemNumbers, country = 'US', page = 1 }) {
  const startTime = Date.now();
  
  // Check if service is enabled
  if (!amazonConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon API is disabled', { 
      service: 'amazon',
      reason: 'MARKET_AMAZON_ENABLED=false'
    });
  }

  try {
    // Build query parameters
    const queryParams = new URLSearchParams({
      query: searchClean,
      page: String(page),
      country: country,
      sort_by: 'RELEVANCE',
      product_condition: 'ALL'
    });

    const url = `/search?${queryParams.toString()}`;
    
    logger.debug({
      searchCleanLength: searchClean.length,
      country,
      page,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0
    }, 'amazon-service:search:start');

    // Make API request
    const response = await httpClient.get(url);
    const rawData = await parseResponse(response);
    
    // Extract items array from response (best effort)
    let items = [];
    if (Array.isArray(rawData)) {
      items = rawData;
    } else if (rawData && Array.isArray(rawData.data)) {
      items = rawData.data;
    } else if (rawData && Array.isArray(rawData.products)) {
      items = rawData.products;
    } else if (rawData && Array.isArray(rawData.results)) {
      items = rawData.results;
    }

    const telemetry = createTelemetry({ searchClean, oemNumbers, country, page }, startTime);
    
    logger.info({
      status: response.status,
      itemsFound: items.length,
      ...telemetry
    }, 'amazon-service:search:success');

    return {
      status: response.status,
      raw: rawData,
      items,
      telemetry
    };

  } catch (error) {
    const telemetry = createTelemetry({ searchClean, oemNumbers, country, page }, startTime);
    
    logger.error({
      error: error.message,
      code: error.code,
      ...telemetry
    }, 'amazon-service:search:error');

    // Map different error types to AppError
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon API circuit breaker is open', {
        service: 'amazon',
        reason: 'circuit_breaker_open'
      });
    }
    
    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'Amazon API request timeout', {
        service: 'amazon',
        reason: 'timeout'
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'Invalid request to Amazon API', {
        service: 'amazon',
        status: error.status,
        reason: 'client_error'
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'Amazon API server error', {
        service: 'amazon',
        status: error.status,
        reason: 'server_error'
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'Amazon API request failed', {
      service: 'amazon',
      reason: 'network_error',
      message: error.message
    });
  }
}

/**
 * Get Amazon product details via RapidAPI
 * @param {Object} params - Detail parameters
 * @param {string} params.asin - Amazon product identifier (required)
 * @param {string} [params.country='US'] - Country code
 * @returns {Promise<{status: number, raw: Object, item: Object, telemetry: Object}>}
 */
async function details({ asin, country = 'US' }) {
  // TODO: Confirm if details endpoint is actively used before implementing
  // Implementation would be similar to search() but for /product-details endpoint
  
  logger.warn({ asin, country }, 'amazon-service:details:not-implemented');
  
  throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon details endpoint not yet implemented', {
    service: 'amazon',
    endpoint: 'details',
    reason: 'not_implemented'
  });
}

/**
 * Health check Amazon API connectivity
 * @returns {Promise<{status: string, latency: number}>}
 */
async function health() {
  const startTime = Date.now();
  
  if (!amazonConfig.enabled) {
    return {
      status: 'disabled',
      latency: 0,
      message: 'Amazon API is disabled via configuration'
    };
  }

  try {
    // Make minimal test request
    const response = await httpClient.get('/search?query=test&page=1&country=US');
    const latency = Date.now() - startTime;
    
    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';
    
    logger.info({
      status,
      latency,
      httpStatus: response.status
    }, 'amazon-service:health:check');

    return {
      status,
      latency,
      httpStatus: response.status
    };

  } catch (error) {
    const latency = Date.now() - startTime;
    
    logger.error({
      error: error.message,
      latency
    }, 'amazon-service:health:error');

    return {
      status: 'error',
      latency,
      error: error.message
    };
  }
}

module.exports = {
  search,
  details,
  health
};
