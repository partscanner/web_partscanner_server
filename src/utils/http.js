/**
 * Shared HTTP client wrapper with timeout/retry defaults. Marketplace services will use this.
 * 
 * Responsibilities:
 * - Provide consistent HTTP client for all marketplace services
 * - Handle timeouts, retries with exponential backoff
 * - Support different retry policies per request type
 * - Log requests/responses with proper redaction
 * - Reusable across Amazon, eBay, Temu services
 * 
 * Layer: Utils (stateless, deterministic helpers)
 * Used by: Services (AmazonService, EbayService, TemuService)
 * 
 * @module utils/http
 */

const { logger } = require('./logger');

/**
 * Create HTTP client with default configuration
 * @param {Object} [options] - Client options
 * @param {number} [options.timeoutMs=10000] - Request timeout in milliseconds
 * @param {Object} [options.headers] - Default headers
 * @param {string} [options.baseURL] - Base URL for requests
 * @returns {Object} Configured HTTP client
 */
function createHttpClient(options = {}) {
  const { timeoutMs = 10000, headers = {}, baseURL = '' } = options;
  
  const defaultHeaders = {
    'User-Agent': 'auto-backend/1.0',
    'Accept': 'application/json',
    ...headers
  };

  /**
   * Make HTTP request with timeout
   * @param {string} method - HTTP method
   * @param {string} url - Request URL
   * @param {Object} [config] - Request configuration
   * @returns {Promise<Response>}
   */
  async function request(method, url, config = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    
    try {
      const fullUrl = baseURL ? `${baseURL}${url}` : url;
      const requestHeaders = { ...defaultHeaders, ...config.headers };
      
      const response = await fetch(fullUrl, {
        method,
        headers: requestHeaders,
        body: config.body,
        signal: controller.signal,
        ...config
      });
      
      clearTimeout(timeoutId);
      return response;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error.name === 'AbortError') {
        throw new Error(`Request timeout after ${timeoutMs}ms`);
      }
      throw error;
    }
  }

  return {
    get: (url, config) => request('GET', url, config),
    post: (url, config) => request('POST', url, config),
    put: (url, config) => request('PUT', url, config),
    delete: (url, config) => request('DELETE', url, config)
  };
}

/**
 * Wrap HTTP client with retry logic
 * @param {Object} client - HTTP client to wrap
 * @param {Object} [policy] - Retry policy configuration
 * @param {number} [policy.retries=2] - Maximum retry attempts
 * @param {number} [policy.baseDelayMs=200] - Base delay between retries
 * @param {number} [policy.factor=2] - Backoff multiplier
 * @returns {Object} HTTP client with retry capability
 */
function withRetries(client, policy = {}) {
  const { retries = 2, baseDelayMs = 200, factor = 2 } = policy;
  
  /**
   * Check if request should be retried
   * @param {string} method - HTTP method
   * @param {Response|Error} error - Response or error from request
   * @returns {boolean}
   */
  function shouldRetry(method, error) {
    // Only retry idempotent methods
    if (!['GET', 'PUT', 'DELETE'].includes(method.toUpperCase())) {
      return false;
    }
    
    // Retry on network errors
    if (error instanceof Error) {
      return true;
    }
    
    // Retry on 5xx server errors and 429 rate limiting
    if (error.status >= 500 || error.status === 429) {
      return true;
    }
    
    return false;
  }
  
  /**
   * Sleep for specified milliseconds
   * @param {number} ms - Milliseconds to sleep
   * @returns {Promise}
   */
  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  /**
   * Wrap client method with retry logic
   * @param {string} method - HTTP method name
   * @param {Function} clientMethod - Original client method
   * @returns {Function} Wrapped method with retry
   */
  function wrapWithRetry(method, clientMethod) {
    return async (url, config = {}) => {
      let lastError;
      
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const response = await clientMethod(url, config);
          
          // Check if response indicates failure that should be retried
          if (!shouldRetry(method, response)) {
            return response;
          }
          
          // If this is the last attempt, return the response even if it failed
          if (attempt === retries) {
            return response;
          }
          
          lastError = response;
        } catch (error) {
          lastError = error;
          
          // If shouldn't retry or last attempt, throw error
          if (!shouldRetry(method, error) || attempt === retries) {
            throw error;
          }
        }
        
        // Calculate delay with exponential backoff and jitter
        const delay = baseDelayMs * Math.pow(factor, attempt);
        const jitter = Math.random() * 0.1 * delay;
        const totalDelay = delay + jitter;
        
        logger.debug({
          method,
          url: typeof url === 'string' ? url.split('?')[0] : url,
          attempt: attempt + 1,
          delayMs: Math.round(totalDelay)
        }, 'http:retry');
        
        await sleep(totalDelay);
      }
      
      throw lastError;
    };
  }
  
  return {
    get: wrapWithRetry('GET', client.get),
    post: wrapWithRetry('POST', client.post),
    put: wrapWithRetry('PUT', client.put),
    delete: wrapWithRetry('DELETE', client.delete)
  };
}

/**
 * Add request/response logging to HTTP client
 * @param {Object} client - HTTP client to wrap
 * @param {Object} [options] - Logging options
 * @param {boolean} [options.logHeaders=false] - Whether to log headers
 * @param {string[]} [options.redactHeaders] - Headers to redact
 * @returns {Object} HTTP client with logging
 */
function withLogging(client, options = {}) {
  const { 
    logHeaders = false, 
    redactHeaders = ['x-rapidapi-key', 'authorization', 'x-api-key'] 
  } = options;
  
  /**
   * Redact sensitive headers for logging
   * @param {Object} headers - Headers object
   * @returns {Object} Headers with sensitive values redacted
   */
  function redactHeadersForLog(headers = {}) {
    if (!logHeaders) return {};
    
    const safeHeaders = {};
    for (const [key, value] of Object.entries(headers)) {
      if (redactHeaders.some(pattern => key.toLowerCase().includes(pattern.toLowerCase()))) {
        safeHeaders[key] = '[REDACTED]';
      } else {
        safeHeaders[key] = value;
      }
    }
    return safeHeaders;
  }
  
  /**
   * Wrap client method with logging
   * @param {string} method - HTTP method name
   * @param {Function} clientMethod - Original client method
   * @returns {Function} Wrapped method with logging
   */
  function wrapWithLogging(method, clientMethod) {
    return async (url, config = {}) => {
      const startTime = Date.now();
      const urlPath = typeof url === 'string' ? url.split('?')[0] : url;
      
      try {
        logger.debug({
          method,
          url: urlPath,
          headers: redactHeadersForLog(config.headers)
        }, 'http:request');
        
        const response = await clientMethod(url, config);
        const latencyMs = Date.now() - startTime;
        
        logger.info({
          method,
          url: urlPath,
          status: response.status,
          latencyMs
        }, 'http:response');
        
        return response;
      } catch (error) {
        const latencyMs = Date.now() - startTime;
        
        logger.error({
          method,
          url: urlPath,
          error: error.message,
          latencyMs
        }, 'http:error');
        
        throw error;
      }
    };
  }
  
  return {
    get: wrapWithLogging('GET', client.get),
    post: wrapWithLogging('POST', client.post),
    put: wrapWithLogging('PUT', client.put),
    delete: wrapWithLogging('DELETE', client.delete)
  };
}

module.exports = {
  createHttpClient,
  withRetries,
  withLogging
};
