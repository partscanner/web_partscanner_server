/**
 * IO-only operations to Temu RapidAPI. Uses shared utils/http and utils/circuitBreaker, handles API responses, maps errors to AppError.
 *
 * Responsibilities:
 * - Perform HTTP requests to Temu RapidAPI
 * - Use shared utils/http with timeout/retry/logging
 * - Use shared utils/circuitBreaker keyed by Temu host
 * - Parse Temu API responses and extract items array
 * - Map HTTP/network errors to AppError instances
 * - Return standardized { status, raw, items[], telemetry } format
 *
 * Layer: Services (IO execution only)
 * Input: Validated parameters from controllers
 * Output: Raw Temu data + telemetry
 * Dependencies: utils/http, utils/circuitBreaker, config/temu.config
 *
 * @module services/TemuService
 */

const { createHttpClient, withRetries, withLogging } = require('../utils/http');
const { withCircuitBreaker } = require('../utils/circuitBreaker');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { temu, config, maskKey } = require('../config/env');

// One-time configuration logging on service initialization
if (config.features.marketDebug) {
  logger.info(
    {
      provider: 'temu',
      enabled: temu.enabled,
      host: temu.host,
      baseUrl: temu.baseUrl,
      apiKeyLast4: maskKey(temu.apiKey),
      timeoutMs: temu.timeoutMs,
      retries: temu.retries,
    },
    '[TEMU] Service initialized with configuration'
  );
}

// Create HTTP client with circuit breaker
const baseClient = createHttpClient({
  timeoutMs: temu.timeoutMs,
  baseURL: temu.baseUrl,
  headers: {
    'x-rapidapi-key': temu.apiKey,
    'x-rapidapi-host': temu.host,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
  },
});

const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: temu.retries,
      baseDelayMs: 200, // Standard base delay
      factor: 2,
    }),
    {
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization'],
    }
  ),
  temu.host // Circuit breaker keyed by hostname
);

/**
 * Search Temu marketplace
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Validated search terms
 * @param {string[]} params.oemNumbers - Optional OEM numbers for context
 * @param {string} params.country - Country code (US, UK, CA, DE)
 * @param {number} params.page - Page number (1-5)
 * @returns {Promise<Object>} Standardized service response
 * @returns {number} return.status - HTTP status from Temu API
 * @returns {Object} return.raw - Raw Temu API response
 * @returns {Array} return.items - Extracted items array
 * @returns {Object} return.telemetry - Service-level telemetry
 */
async function search({ cleanSearch, oemNumbers, country, page }) {
  const startTime = Date.now();

  // Check MARKET_TEMU_ENABLED flag
  if (!temuConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Temu marketplace is currently disabled', {
      service: 'temu',
      reason: 'disabled_by_config',
    });
  }

  try {
    // Build Temu-specific query parameters
    const queryParams = new URLSearchParams({
      query: cleanSearch,
      country: country || 'US',
      page: page || 1,
    });

    const url = `/search?${queryParams.toString()}`;

    // Debug logging for Temu API diagnosis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const normalizedQuery = cleanSearch.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
      logger.info(
        {
          service: 'temu',
          debugMode: true,
          env: {
            hasApiKey: Boolean(temuConfig.apiKey),
            keyMask: temuConfig.apiKey ? `***${temuConfig.apiKey.slice(-4)}` : 'MISSING',
            baseURL: temuConfig.baseURL,
            host: temuConfig.host,
          },
          upstream: {
            method: 'GET',
            fullUrl: `${temuConfig.baseURL}${url}`,
            path: url,
            headers: {
              'x-rapidapi-key': '***MASKED***',
              'x-rapidapi-host': temuConfig.host,
            },
          },
          params: {
            query: normalizedQuery,
            country: country || 'US',
            page: page || 1,
          },
          queryNormalization: {
            originalLength: cleanSearch.length,
            normalizedLength: normalizedQuery.length,
            hasNonAscii: cleanSearch !== normalizedQuery,
          },
        },
        'temu-service:debug:upstream-request'
      );
    }

    logger.debug(
      {
        service: 'temu',
        cleanSearchLength: cleanSearch.length,
        oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
        country,
        page,
      },
      'temu-service:search:start'
    );

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${temu.baseUrl}${url}`;
      logger.info(
        {
          provider: 'temu',
          method: 'GET',
          fullUrl: fullUrl,
          'x-rapidapi-host': temu.host,
          apiKeyLast4: maskKey(temu.apiKey),
        },
        '[DEBUG] Outbound RapidAPI request'
      );
    }

    // Make HTTP request using shared HTTP client + circuit breaker
    const response = await httpClient.get(url);

    // Parse response and extract items array with fallback field mapping
    const raw = response.data || response;

    // Debug logging for error responses (MARKET_DEBUG=true)
    if (response.status >= 400 && config.features.marketDebug) {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      logger.error(
        {
          provider: 'temu',
          status: response.status,
          responseTopLevelKeys: responseKeys,
          hint:
            response.status === 403
              ? '403 often indicates: wrong key, key tied to different RapidAPI app, missing subscription to this API/plan, or host/header mismatch.'
              : 'Check API status and request parameters',
        },
        '[DEBUG] RapidAPI error response'
      );
    }

    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      logger.info(
        {
          service: 'temu',
          debugMode: true,
          response: {
            status: response.status,
            isArray: Array.isArray(raw),
            topLevelKeys: responseKeys,
            hasData: Boolean(raw && raw.data),
            hasResults: Boolean(raw && raw.results),
            hasItems: Boolean(raw && raw.items),
            dataType: Array.isArray(raw?.data)
              ? `data[${raw.data.length}]`
              : Array.isArray(raw?.results)
                ? `results[${raw.results.length}]`
                : Array.isArray(raw?.items)
                  ? `items[${raw.items.length}]`
                  : 'unknown',
          },
        },
        'temu-service:debug:response'
      );
    }

    const items = extractItemsFromTemuResponse(raw);

    // Debug logging for final results (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'temu',
          debugMode: true,
          finalResults: {
            itemCount: items.length,
            firstTwoUrls: items
              .slice(0, 2)
              .map(item => item.goods_url || item.link || item.url || 'no_url'),
          },
        },
        'temu-service:debug:final-results'
      );
    }

    const telemetry = createServiceTelemetry({ cleanSearch, oemNumbers, country, page }, startTime);

    logger.info(
      {
        service: 'temu',
        status: response.status,
        itemsFound: items.length,
        latencyMs: telemetry.latencyMs,
      },
      'temu-service:search:success'
    );

    return {
      status: response.status,
      raw: raw,
      items: items,
      telemetry: telemetry,
    };
  } catch (error) {
    const latencyMs = Date.now() - startTime;

    logger.error(
      {
        service: 'temu',
        error: error.message,
        code: error.code,
        latencyMs,
      },
      'temu-service:search:error'
    );

    // Map HTTP errors to AppError (timeout, 5xx, 4xx, circuit breaker)
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'Temu API circuit breaker is open', {
        service: 'temu',
        reason: 'circuit_breaker_open',
      });
    }

    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'Temu API request timeout', {
        service: 'temu',
        reason: 'timeout',
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'Temu API server error', {
        service: 'temu',
        status: error.status,
        reason: 'server_error',
      });
    }

    if (error.status === 429) {
      throw new AppError('UPSTREAM_ERROR', 429, 'Temu API rate limit exceeded', {
        service: 'temu',
        status: error.status,
        reason: 'rate_limit',
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'Temu API client error', {
        service: 'temu',
        status: error.status,
        reason: 'client_error',
      });
    }

    // Unknown error
    throw new AppError('UPSTREAM_ERROR', 503, 'Temu API error', {
      service: 'temu',
      error: error.message,
      reason: 'unknown_error',
    });
  }
}

/**
 * Get Temu product details by product ID
 * @param {Object} params - Details parameters
 * @param {string} params.productId - Temu product ID
 * @param {string} params.country - Country code (US, UK, CA, DE)
 * @returns {Promise<Object>} Standardized service response
 * @returns {number} return.status - HTTP status from Temu API
 * @returns {Object} return.raw - Raw Temu API response
 * @returns {Object} return.item - Single item details
 * @returns {Object} return.telemetry - Service-level telemetry
 */
async function details({ itemId, country }) {
  // TODO Phase 5: Implement Temu details - ONLY if frontend usage confirmed
  // Note: Mark as TODO until frontend usage audit complete
  throw new AppError(
    'NOT_IMPLEMENTED',
    501,
    'Temu details endpoint pending frontend usage confirmation',
    {
      service: 'temu',
      reason: 'pending_usage_confirmation',
    }
  );
}

/**
 * Temu API health check
 * @returns {Promise<Object>} Health check response
 * @returns {string} return.status - 'healthy' | 'degraded' | 'unhealthy'
 * @returns {number} return.latencyMs - API response time
 * @returns {Object} return.details - Additional health info
 */
async function health() {
  const startTime = Date.now();

  try {
    // Make lightweight request to Temu API to verify connectivity
    const response = await httpClient.get('/health');
    const latencyMs = Date.now() - startTime;

    return {
      status: 'healthy',
      latencyMs: latencyMs,
      details: {
        service: 'temu',
        baseURL: temuConfig.baseURL,
        enabled: temuConfig.enabled,
      },
    };
  } catch (error) {
    const latencyMs = Date.now() - startTime;

    logger.warn(
      {
        service: 'temu',
        error: error.message,
        latencyMs,
      },
      'temu-service:health:degraded'
    );

    return {
      status: error.status >= 500 ? 'unhealthy' : 'degraded',
      latencyMs: latencyMs,
      details: {
        service: 'temu',
        error: error.message,
        enabled: temuConfig.enabled,
      },
    };
  }
}

/**
 * Extract items from Temu API response with fallback field mapping
 * @param {Object} data - Raw Temu API response
 * @returns {Array} Extracted items array
 */
function extractItemsFromTemuResponse(data) {
  // Handle various Temu response formats
  let items = [];

  if (data && Array.isArray(data.results)) {
    items = data.results;
  } else if (data && Array.isArray(data.items)) {
    items = data.items;
  } else if (data && Array.isArray(data.products)) {
    items = data.products;
  } else if (data && Array.isArray(data.goods_list)) {
    items = data.goods_list;
  } else if (Array.isArray(data)) {
    items = data;
  } else {
    logger.warn(
      {
        service: 'temu',
        dataKeys: Object.keys(data || {}),
      },
      'temu-service:response:unexpected_format'
    );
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
    cleanSearchLength: params.cleanSearch?.length || 0,
    oemNumbersCount: Array.isArray(params.oemNumbers) ? params.oemNumbers.length : 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
  };
}

module.exports = {
  search,
  details,
  health,
};
