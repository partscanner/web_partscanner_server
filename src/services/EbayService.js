/**
 * IO-only operations to eBay RapidAPI. Uses shared utils/http and utils/circuitBreaker, handles API responses, maps errors to AppError.
 *
 * Responsibilities:
 * - Perform HTTP requests to eBay RapidAPI
 * - Use shared utils/http with timeout/retry/logging
 * - Use shared utils/circuitBreaker keyed by eBay host
 * - Parse eBay API responses and extract items array
 * - Map HTTP/network errors to AppError instances
 * - Return standardized { status, raw, items[], telemetry } format
 *
 * Layer: Services (IO execution only)
 * Input: Validated parameters from controllers
 * Output: Raw eBay data + telemetry
 * Dependencies: utils/http, utils/circuitBreaker, config/ebay.config
 *
 * @module services/EbayService
 */

const { createHttpClient, withRetries, withLogging } = require('../utils/http');
const { withCircuitBreaker } = require('../utils/circuitBreaker');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const ebayConfig = require('../config/ebay.config');

// Create HTTP client with circuit breaker
const baseClient = createHttpClient({
  timeoutMs: ebayConfig.timeoutMs,
  baseURL: ebayConfig.baseURL,
  headers: {
    'x-rapidapi-key': ebayConfig.apiKey,
    'x-rapidapi-host': ebayConfig.host,
    'Accept': 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  }
});

const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: ebayConfig.retries,
      baseDelayMs: ebayConfig.baseDelayMs,
      factor: 2
    }),
    {
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization']
    }
  ),
  ebayConfig.host // Circuit breaker keyed by hostname
);

/**
 * Search eBay marketplace
 * @param {Object} params - Search parameters
 * @param {string} params.searchClean - Validated search terms
 * @param {string[]} params.oemNumbers - Optional OEM numbers for context
 * @param {string} params.country - Country code (US, UK, CA, DE)
 * @param {number} params.page - Page number (1-5)
 * @returns {Promise<Object>} Standardized service response
 * @returns {number} return.status - HTTP status from eBay API
 * @returns {Object} return.raw - Raw eBay API response
 * @returns {Array} return.items - Extracted items array
 * @returns {Object} return.telemetry - Service-level telemetry
 */
async function search({ searchClean, oemNumbers, country, page }) {
  const startTime = Date.now();

  // Check MARKET_EBAY_ENABLED flag
  if (!ebayConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay marketplace is currently disabled', {
      service: 'ebay',
      reason: 'disabled_by_config'
    });
  }

  try {
    // Build eBay-specific query parameters
    const queryParams = new URLSearchParams({
      query: searchClean,
      country: country || 'US',
      page: page || 1
    });

    const url = `/search?${queryParams.toString()}`;
    
    // Debug logging for eBay API diagnosis (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const normalizedQuery = searchClean.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
      logger.info({
        service: 'ebay',
        debugMode: true,
        env: {
          hasApiKey: Boolean(ebayConfig.apiKey),
          keyMask: ebayConfig.apiKey ? `***${ebayConfig.apiKey.slice(-4)}` : 'MISSING',
          baseURL: ebayConfig.baseURL,
          host: ebayConfig.host
        },
        upstream: {
          method: 'GET',
          fullUrl: `${ebayConfig.baseURL}${url}`,
          path: url,
          headers: {
            'x-rapidapi-key': '***MASKED***',
            'x-rapidapi-host': ebayConfig.host
          }
        },
        params: {
          query: normalizedQuery,
          country: country || 'US',
          page: page || 1
        },
        queryNormalization: {
          originalLength: searchClean.length,
          normalizedLength: normalizedQuery.length,
          hasNonAscii: searchClean !== normalizedQuery
        }
      }, 'ebay-service:debug:upstream-request');
    }

    logger.debug({
      service: 'ebay',
      searchCleanLength: searchClean.length,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      country,
      page
    }, 'ebay-service:search:start');

    // Make HTTP request using shared HTTP client + circuit breaker
    const response = await httpClient.get(url);
    
    // Parse response and extract items array with fallback field mapping
    const raw = response.data || response;
    
    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      logger.info({
        service: 'ebay',
        debugMode: true,
        response: {
          status: response.status,
          isArray: Array.isArray(raw),
          topLevelKeys: responseKeys,
          hasData: Boolean(raw && raw.data),
          hasResults: Boolean(raw && raw.results),
          hasItems: Boolean(raw && raw.items),
          dataType: Array.isArray(raw?.data) ? `data[${raw.data.length}]` : 
                   Array.isArray(raw?.results) ? `results[${raw.results.length}]` :
                   Array.isArray(raw?.items) ? `items[${raw.items.length}]` : 'unknown'
        }
      }, 'ebay-service:debug:response');
    }
    
    const items = extractItemsFromEbayResponse(raw);
    
    // Debug logging for final results (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      logger.info({
        service: 'ebay',
        debugMode: true,
        finalResults: {
          itemCount: items.length,
          firstTwoUrls: items.slice(0, 2).map(item => 
            item.viewItemURL || item.itemURL || item.link || 'no_url'
          )
        }
      }, 'ebay-service:debug:final-results');
    }

    const telemetry = createServiceTelemetry({ searchClean, oemNumbers, country, page }, startTime);

    logger.info({
      service: 'ebay',
      status: response.status,
      itemsFound: items.length,
      latencyMs: telemetry.latencyMs
    }, 'ebay-service:search:success');

    return {
      status: response.status,
      raw: raw,
      items: items,
      telemetry: telemetry
    };

  } catch (error) {
    const latencyMs = Date.now() - startTime;

    logger.error({
      service: 'ebay',
      error: error.message,
      code: error.code,
      latencyMs
    }, 'ebay-service:search:error');

    // Map HTTP errors to AppError (timeout, 5xx, 4xx, circuit breaker)
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay API circuit breaker is open', {
        service: 'ebay',
        reason: 'circuit_breaker_open'
      });
    }

    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'eBay API request timeout', {
        service: 'ebay',
        reason: 'timeout'
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'eBay API server error', {
        service: 'ebay',
        status: error.status,
        reason: 'server_error'
      });
    }

    if (error.status === 429) {
      throw new AppError('UPSTREAM_ERROR', 429, 'eBay API rate limit exceeded', {
        service: 'ebay',
        status: error.status,
        reason: 'rate_limit'
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'eBay API client error', {
        service: 'ebay',
        status: error.status,
        reason: 'client_error'
      });
    }

    // Unknown error
    throw new AppError('UPSTREAM_ERROR', 503, 'eBay API error', {
      service: 'ebay',
      error: error.message,
      reason: 'unknown_error'
    });
  }
}

/**
 * Get eBay product details by item ID
 * @param {Object} params - Details parameters
 * @param {string} params.itemId - eBay item ID
 * @param {string} params.country - Country code (US, UK, CA, DE)
 * @returns {Promise<Object>} Standardized service response
 * @returns {number} return.status - HTTP status from eBay API
 * @returns {Object} return.raw - Raw eBay API response
 * @returns {Object} return.item - Single item details
 * @returns {Object} return.telemetry - Service-level telemetry
 */
async function details({ itemId, country }) {
  // TODO Phase 5: Implement eBay details - ONLY if frontend usage confirmed
  // Note: Mark as TODO until frontend usage audit complete
  throw new AppError('NOT_IMPLEMENTED', 501, 'eBay details endpoint pending frontend usage confirmation', {
    service: 'ebay',
    reason: 'pending_usage_confirmation'
  });
}

/**
 * eBay API health check
 * @returns {Promise<Object>} Health check response
 * @returns {string} return.status - 'healthy' | 'degraded' | 'unhealthy'
 * @returns {number} return.latencyMs - API response time
 * @returns {Object} return.details - Additional health info
 */
async function health() {
  const startTime = Date.now();

  try {
    // Make lightweight request to eBay API to verify connectivity
    const response = await httpClient.get('/health');
    const latencyMs = Date.now() - startTime;

    return {
      status: 'healthy',
      latencyMs: latencyMs,
      details: {
        service: 'ebay',
        baseURL: ebayConfig.baseURL,
        enabled: ebayConfig.enabled
      }
    };
  } catch (error) {
    const latencyMs = Date.now() - startTime;

    logger.warn({
      service: 'ebay',
      error: error.message,
      latencyMs
    }, 'ebay-service:health:degraded');

    return {
      status: error.status >= 500 ? 'unhealthy' : 'degraded',
      latencyMs: latencyMs,
      details: {
        service: 'ebay',
        error: error.message,
        enabled: ebayConfig.enabled
      }
    };
  }
}

/**
 * Extract items from eBay API response with fallback field mapping
 * @param {Object} data - Raw eBay API response
 * @returns {Array} Extracted items array
 */
function extractItemsFromEbayResponse(data) {
  // Handle various eBay response formats
  let items = [];

  if (data && Array.isArray(data.results)) {
    items = data.results;
  } else if (data && Array.isArray(data.items)) {
    items = data.items;
  } else if (data && Array.isArray(data.products)) {
    items = data.products;
  } else if (Array.isArray(data)) {
    items = data;
  } else {
    logger.warn({ 
      service: 'ebay',
      dataKeys: Object.keys(data || {})
    }, 'ebay-service:response:unexpected_format');
    return [];
  }

  return items || [];
}

/**
 * Create service telemetry object
 * @param {Object} params - Search parameters
 * @param {number} startTime - Request start timestamp
 * @returns {Object} Telemetry object
 */
function createServiceTelemetry(params, startTime) {
  return {
    searchCleanLength: params.searchClean?.length || 0,
    oemNumbersCount: Array.isArray(params.oemNumbers) ? params.oemNumbers.length : 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString()
  };
}

module.exports = {
  search,
  details,
  health
};
