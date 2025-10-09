/**
 * IO-only to AliExpress RapidAPI. Receives { cleanSearch, oemNumbers?, country?, page? }. Uses shared http + circuitBreaker. No ranking/policy.
 *
 * Responsibilities:
 * - Single purpose: perform IO to AliExpress RapidAPI
 * - Accept prepared payloads from Controllers
 * - Use shared utils/http.js and utils/circuitBreaker.js
 * - Implement timeouts, retries with backoff, expose typed errors
 * - NO prompt building, NO business rules, NO response ranking
 *
 * Input: { cleanSearch, oemNumbers?, country?, page? }
 * Output: Raw/minimally normalized RapidAPI response + telemetry metadata
 *
 * Layer: Services (IO execution only)
 * Dependencies: utils/http, utils/circuitBreaker, config
 *
 * @module services/AliExpressService
 */

const { createHttpClient, withRetries, withLogging } = require('../utils/http');
const { withCircuitBreaker } = require('../utils/circuitBreaker');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { aliexpress, config, maskKey } = require('../config/env');

// One-time configuration logging on service initialization
if (config.features.marketDebug) {
  logger.info(
    {
      provider: 'aliexpress',
      enabled: aliexpress.enabled,
      host: aliexpress.host,
      baseUrl: aliexpress.baseUrl,
      apiKeyLast4: maskKey(aliexpress.apiKey),
      timeoutMs: aliexpress.timeoutMs,
      retries: aliexpress.retries,
    },
    '[ALIEXPRESS] Service initialized with configuration'
  );
}

/**
 * Deduplicate items by URL, product ID, or title+price combination
 * @param {Array} items - Array of items to deduplicate
 * @returns {Object} { items: Array, duplicatesRemoved: number }
 */
function deduplicateItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { items, duplicatesRemoved: 0 };
  }

  const seen = new Set();
  const dedupedItems = [];
  let duplicatesRemoved = 0;

  for (const item of items) {
    // Create dedup key based on available fields (AliExpress specific field names)
    const url = item.product_detail_url || item.detail_url || item.link || item.url;
    const productId = item.product_id || item.itemId || item.id;
    const title = item.title || item.subject || item.product_title || item.name || '';
    const price = item.salePrice || item.app_sale_price || item.price;

    // Build dedup key (prioritize URL > productId > title+price)
    let dedupKey = null;
    if (url) {
      dedupKey = `url:${url}`;
    } else if (productId) {
      dedupKey = `id:${productId}`;
    } else if (title && price) {
      dedupKey = `title-price:${title.toLowerCase().trim()}:${JSON.stringify(price)}`;
    } else if (title) {
      dedupKey = `title:${title.toLowerCase().trim()}`;
    } else {
      // No usable dedup key, keep item
      dedupedItems.push(item);
      continue;
    }

    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      dedupedItems.push(item);
    } else {
      duplicatesRemoved++;
    }
  }

  return { items: dedupedItems, duplicatesRemoved };
}

// Create configured HTTP client for AliExpress API
const baseClient = createHttpClient({
  timeoutMs: aliexpress.timeoutMs,
  baseURL: aliexpress.baseUrl,
  headers: {
    'x-rapidapi-key': aliexpress.apiKey,
    'x-rapidapi-host': aliexpress.host,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
  },
});

// Wrap with retry logic and circuit breaker
const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: aliexpress.retries,
      baseDelayMs: 200, // Standard base delay
      factor: 2,
    }),
    {
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization'],
    }
  ),
  aliexpress.host // Circuit breaker keyed by hostname
);

/**
 * Create telemetry metadata
 * @param {Object} params - Request parameters
 * @param {number} startTime - Request start timestamp
 * @returns {Object} Telemetry object
 */
function createTelemetry(params, startTime) {
  return {
    cleanSearchLength: params.cleanSearch?.length || 0,
    oemNumbersCount: Array.isArray(params.oemNumbers) ? params.oemNumbers.length : 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Parse AliExpress API response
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
 * Create fallback query by removing OEM-specific terms and keeping vehicle + part
 * @param {string} originalQuery - Original search query
 * @returns {string} Simplified fallback query
 */
function createFallbackQuery(originalQuery) {
  const query = originalQuery.toLowerCase();

  // Remove OEM-specific terms
  const cleanedQuery = query
    .replace(/\b(oem|genuine|original|part|parts|number|#)\b/g, '')
    .replace(/\b[a-z0-9\-]{5,20}\b/g, '') // Remove potential OEM numbers
    .replace(/\s+/g, ' ')
    .trim();

  // If query becomes too short, return original
  if (cleanedQuery.length < 5) {
    return originalQuery;
  }

  return cleanedQuery;
}

/**
 * Search AliExpress marketplace via RapidAPI
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Clean search query (required)
 * @param {string[]} [params.oemNumbers] - OEM part numbers for context
 * @param {string} [params.country='US'] - Country code
 * @param {number} [params.page=1] - Page number (1-5 limit)
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ cleanSearch, oemNumbers, country = 'US', page = 1 }) {
  const startTime = Date.now();

  // Check if service is enabled
  if (!aliexpressConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'AliExpress API is disabled', {
      service: 'aliexpress',
      reason: 'MARKET_ALI_EXPRESS_ENABLED=false',
    });
  }

  try {
    // Build query parameters for AliExpress DataHub API
    const queryParams = new URLSearchParams({
      keywords: cleanSearch,
      page: String(page),
      region: country.toUpperCase(),
      sort: 'relevance',
      minPrice: '1',
    });

    const url = `/item_search?${queryParams.toString()}`;

    // Debug logging for AliExpress API diagnosis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const normalizedQuery = cleanSearch.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
      logger.info(
        {
          service: 'aliexpress',
          debugMode: true,
          env: {
            hasApiKey: Boolean(aliexpressConfig.apiKey),
            keyMask: aliexpressConfig.apiKey
              ? `***${aliexpressConfig.apiKey.slice(-4)}`
              : 'MISSING',
            baseURL: aliexpressConfig.baseURL,
            host: aliexpressConfig.host,
          },
          upstream: {
            method: 'GET',
            fullUrl: `${aliexpressConfig.baseURL}${url}`,
            path: url,
            headers: {
              'x-rapidapi-key': '***MASKED***',
              'x-rapidapi-host': aliexpressConfig.host,
            },
          },
          params: {
            keywords: normalizedQuery,
            page: String(page),
            region: country.toUpperCase(),
            sort: 'relevance',
            minPrice: '1',
          },
          queryNormalization: {
            originalLength: cleanSearch.length,
            normalizedLength: normalizedQuery.length,
            hasNonAscii: cleanSearch !== normalizedQuery,
          },
        },
        'aliexpress-service:debug:upstream-request'
      );
    }

    logger.debug(
      {
        cleanSearchLength: cleanSearch.length,
        country,
        page,
        oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      },
      'aliexpress-service:search:start'
    );

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${aliexpress.baseUrl}${url}`;
      logger.info(
        {
          provider: 'aliexpress',
          method: 'GET',
          fullUrl: fullUrl,
          'x-rapidapi-host': aliexpress.host,
          apiKeyLast4: maskKey(aliexpress.apiKey),
        },
        '[DEBUG] Outbound RapidAPI request'
      );
    }

    // Make API request
    const response = await httpClient.get(url);
    const rawData = await parseResponse(response);

    // Debug logging for error responses (MARKET_DEBUG=true)
    if (response.status >= 400 && config.features.marketDebug) {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
      logger.error(
        {
          provider: 'aliexpress',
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
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
      logger.info(
        {
          service: 'aliexpress',
          debugMode: true,
          response: {
            status: response.status,
            isArray: Array.isArray(rawData),
            topLevelKeys: responseKeys,
            hasData: Boolean(rawData && rawData.data),
            hasResults: Boolean(rawData && rawData.results),
            hasItems: Boolean(rawData && rawData.items),
            hasProducts: Boolean(rawData && rawData.products),
            dataType: Array.isArray(rawData?.data)
              ? `data[${rawData.data.length}]`
              : Array.isArray(rawData?.results)
                ? `results[${rawData.results.length}]`
                : Array.isArray(rawData?.items)
                  ? `items[${rawData.items.length}]`
                  : Array.isArray(rawData?.products)
                    ? `products[${rawData.products.length}]`
                    : 'unknown',
          },
        },
        'aliexpress-service:debug:response'
      );
    }

    // Extract items array from response (best effort)
    let items = [];
    let extractionPath = 'none';
    if (Array.isArray(rawData)) {
      items = rawData;
      extractionPath = 'root_array';
    } else if (rawData && Array.isArray(rawData.data)) {
      items = rawData.data;
      extractionPath = 'data';
    } else if (rawData && Array.isArray(rawData.results)) {
      items = rawData.results;
      extractionPath = 'results';
    } else if (rawData && Array.isArray(rawData.items)) {
      items = rawData.items;
      extractionPath = 'items';
    } else if (rawData && Array.isArray(rawData.products)) {
      items = rawData.products;
      extractionPath = 'products';
    }

    // Debug logging for extraction results (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'aliexpress',
          debugMode: true,
          extraction: {
            path: extractionPath,
            itemCount: items.length,
            firstItemTitle:
              items[0]?.title || items[0]?.subject || items[0]?.product_title || 'no_title_field',
            sampleFields: items[0] ? Object.keys(items[0]).slice(0, 5) : [],
          },
        },
        'aliexpress-service:debug:extraction'
      );
    }

    // Apply deduplication
    const { items: dedupedItems, duplicatesRemoved } = deduplicateItems(items);

    // Debug logging for deduplication (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'aliexpress',
          debugMode: true,
          deduplication: {
            originalCount: items.length,
            finalCount: dedupedItems.length,
            duplicatesRemoved: duplicatesRemoved,
          },
        },
        'aliexpress-service:debug:deduplication'
      );
    }

    // Fallback query if no results and page=1
    let fallbackUsed = false;
    let finalItems = dedupedItems;
    let finalDuplicatesRemoved = duplicatesRemoved;

    if (dedupedItems.length === 0 && page === 1) {
      const fallbackQuery = createFallbackQuery(cleanSearch);

      if (fallbackQuery !== cleanSearch) {
        // Debug logging for fallback attempt (MARKET_DEBUG=true)
        if (config.features.marketDebug) {
          logger.info(
            {
              service: 'aliexpress',
              debugMode: true,
              fallback: {
                originalQuery: cleanSearch.replace(/[^\x20-\x7E]/g, '?'),
                fallbackQuery: fallbackQuery.replace(/[^\x20-\x7E]/g, '?'),
                reason: 'zero_results_page1',
              },
            },
            'aliexpress-service:debug:fallback-attempt'
          );
        }

        try {
          // Build fallback query parameters
          const fallbackParams = new URLSearchParams({
            keywords: fallbackQuery,
            page: String(page),
            region: country.toUpperCase(),
            sort: 'relevance',
            minPrice: '1',
          });

          const fallbackUrl = `/item_search?${fallbackParams.toString()}`;
          const fallbackResponse = await httpClient.get(fallbackUrl);
          const fallbackRawData = await parseResponse(fallbackResponse);

          // Extract items from fallback response
          let fallbackItems = [];
          if (Array.isArray(fallbackRawData)) {
            fallbackItems = fallbackRawData;
          } else if (fallbackRawData && Array.isArray(fallbackRawData.data)) {
            fallbackItems = fallbackRawData.data;
          } else if (fallbackRawData && Array.isArray(fallbackRawData.results)) {
            fallbackItems = fallbackRawData.results;
          } else if (fallbackRawData && Array.isArray(fallbackRawData.items)) {
            fallbackItems = fallbackRawData.items;
          } else if (fallbackRawData && Array.isArray(fallbackRawData.products)) {
            fallbackItems = fallbackRawData.products;
          }

          // Deduplicate fallback results
          const { items: fallbackDedupedItems, duplicatesRemoved: fallbackDuplicatesRemoved } =
            deduplicateItems(fallbackItems);

          if (fallbackDedupedItems.length > 0) {
            finalItems = fallbackDedupedItems;
            finalDuplicatesRemoved = fallbackDuplicatesRemoved;
            fallbackUsed = true;
          }

          // Debug logging for fallback results (MARKET_DEBUG=true)
          if (config.features.marketDebug) {
            logger.info(
              {
                service: 'aliexpress',
                debugMode: true,
                fallback: {
                  success: fallbackDedupedItems.length > 0,
                  itemCount: fallbackDedupedItems.length,
                  duplicatesRemoved: fallbackDuplicatesRemoved,
                },
              },
              'aliexpress-service:debug:fallback-result'
            );
          }
        } catch (fallbackError) {
          // Log fallback failure but continue with original results
          logger.warn(
            {
              service: 'aliexpress',
              fallbackError: fallbackError.message,
            },
            'aliexpress-service:fallback-failed'
          );
        }
      }
    }

    const telemetry = createTelemetry({ cleanSearch, oemNumbers, country, page }, startTime);

    logger.info(
      {
        status: response.status,
        itemsFound: finalItems.length,
        duplicatesRemoved: finalDuplicatesRemoved,
        fallbackUsed: fallbackUsed,
        ...telemetry,
      },
      'aliexpress-service:search:success'
    );

    return {
      status: response.status,
      raw: rawData,
      items: finalItems,
      telemetry: {
        ...telemetry,
        duplicatesRemoved: finalDuplicatesRemoved,
        fallbackUsed: fallbackUsed,
      },
    };
  } catch (error) {
    const telemetry = createTelemetry({ cleanSearch, oemNumbers, country, page }, startTime);

    logger.error(
      {
        error: error.message,
        code: error.code,
        ...telemetry,
      },
      'aliexpress-service:search:error'
    );

    // Map different error types to AppError
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'AliExpress API circuit breaker is open', {
        service: 'aliexpress',
        reason: 'circuit_breaker_open',
      });
    }

    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'AliExpress API request timeout', {
        service: 'aliexpress',
        reason: 'timeout',
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'Invalid request to AliExpress API', {
        service: 'aliexpress',
        status: error.status,
        reason: 'client_error',
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'AliExpress API server error', {
        service: 'aliexpress',
        status: error.status,
        reason: 'server_error',
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'AliExpress API request failed', {
      service: 'aliexpress',
      reason: 'network_error',
      message: error.message,
    });
  }
}

/**
 * Get AliExpress product details via RapidAPI
 * @param {Object} params - Detail parameters
 * @param {string} params.itemId - AliExpress product identifier (required)
 * @param {string} [params.country='US'] - Country code
 * @returns {Promise<{status: number, raw: Object, item: Object, telemetry: Object}>}
 */
async function details({ itemId, country = 'US' }) {
  // TODO: Implement details endpoint once usage requirements are confirmed
  // Implementation would be similar to search() but for /item_detail endpoint

  logger.warn({ itemId, country }, 'aliexpress-service:details:not-implemented');

  throw new AppError(
    'SERVICE_UNAVAILABLE',
    503,
    'AliExpress details endpoint not yet implemented',
    {
      service: 'aliexpress',
      endpoint: 'details',
      reason: 'not_implemented',
    }
  );
}

/**
 * Health check AliExpress API connectivity
 * @returns {Promise<{status: string, latency: number}>}
 */
async function health() {
  const startTime = Date.now();

  if (!aliexpressConfig.enabled) {
    return {
      status: 'disabled',
      latency: 0,
      message: 'AliExpress API is disabled via configuration',
    };
  }

  try {
    // Make minimal test request
    const response = await httpClient.get('/item_search?keywords=test&page=1&region=US');
    const latency = Date.now() - startTime;

    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';

    logger.info(
      {
        status,
        latency,
        httpStatus: response.status,
      },
      'aliexpress-service:health:check'
    );

    return {
      status,
      latency,
      httpStatus: response.status,
    };
  } catch (error) {
    const latency = Date.now() - startTime;

    logger.error(
      {
        error: error.message,
        latency,
      },
      'aliexpress-service:health:error'
    );

    return {
      status: 'error',
      latency,
      error: error.message,
    };
  }
}

module.exports = {
  search,
  details,
  health,
};
