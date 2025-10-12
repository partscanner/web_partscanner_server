/**
 * IO-only to Made-in-China RapidAPI. Receives { cleanSearch, oemNumbers?, country?, page? }. Uses shared http + circuitBreaker. No ranking/policy.
 *
 * Responsibilities:
 * - Single purpose: perform IO to Made-in-China RapidAPI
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
 * @module services/MadeInChinaService
 */

import { createHttpClient, withRetries, withLogging } from '../utils/http.js';
import { withCircuitBreaker } from '../utils/circuitBreaker.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { config, maskKey } from '../config/env.js';

const madeInChina = config.madeInChina;

// One-time configuration logging on service initialization
if (config.features.marketDebug) {
  logger.info(
    {
      provider: 'madeinchina',
      enabled: madeInChina.enabled,
      host: madeInChina.host,
      baseUrl: madeInChina.baseUrl,
      apiKeyLast4: maskKey(madeInChina.apiKey),
      timeoutMs: madeInChina.timeoutMs,
      retries: madeInChina.retries,
    },
    '[MADEINCHINA] Service initialized with configuration'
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
    // Create dedup key based on available fields (Made-in-China specific field names)
    const url = item.product_url || item.detail_url || item.link || item.url;
    const productId = item.product_id || item.itemId || item.id;
    const title = item.title || item.product_title || item.name || '';
    const price = item.price || item.unit_price || item.fob_price;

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

// Create configured HTTP client for Made-in-China API
const baseClient = createHttpClient({
  timeoutMs: madeInChina.timeoutMs,
  baseURL: madeInChina.baseUrl,
  headers: {
    'x-rapidapi-key': madeInChina.apiKey,
    'x-rapidapi-host': madeInChina.host,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
  },
});

// Wrap with retry logic and circuit breaker
const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: madeInChina.retries,
      baseDelayMs: 200, // Default base delay
      factor: 2,
    }),
    {
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization'],
    }
  ),
  madeInChina.host // Circuit breaker keyed by hostname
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
 * Parse Made-in-China API response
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
 * Search Made-in-China marketplace via RapidAPI
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Clean search query (required)
 * @param {string[]} [params.oemNumbers] - OEM part numbers for context
 * @param {string} [params.country='US'] - Country code
 * @param {number} [params.page=1] - Page number (1-5 limit)
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ cleanSearch, oemNumbers, country = 'US', page = 1, correlationId }) {
  const startTime = Date.now();

  // Log incoming cleanSearch with correlationId
  if (correlationId) {
    console.log(`[MADE-IN-CHINA][${correlationId}] IN cleanSearch="${cleanSearch}"`);
  }

  // Check if service is enabled
  if (!config.madeInChina.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Made-in-China API is disabled', {
      service: 'madeinchina',
      reason: 'MARKET_MADE_IN_CHINA_ENABLED=false or missing API key',
    });
  }

  try {
    // Normalize cleanSearch to English-only ASCII
    const normalizedCleanSearch = cleanSearch
      .replace(/[^\x20-\x7E]/g, ' ') // Replace non-ASCII with spaces
      .replace(/\s+/g, ' ') // Collapse whitespace
      .trim();

    if (!normalizedCleanSearch) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'cleanSearch cannot be empty after normalization'
      );
    }

    // Build query parameters using configurable names
    const queryParams = new URLSearchParams();
    queryParams.set(madeInChina.queryParam, normalizedCleanSearch);
    queryParams.set('page', String(page)); // Keep page as-is
    queryParams.set(madeInChina.countryParam, madeInChina.countryDefault);
    queryParams.set(madeInChina.sortParam, madeInChina.sortDefault);
    queryParams.set(madeInChina.categoryParam, madeInChina.categoryDefault);

    const url = `${madeInChina.searchPath}?${queryParams.toString()}`;

    // Debug logging for Made-in-China API diagnosis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const normalizedQuery = cleanSearch.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
      logger.info(
        {
          service: 'madeinchina',
          debugMode: true,
          env: {
            hasApiKey: Boolean(config.madeInChina.apiKey),
            keyMask: config.madeInChina.apiKey
              ? `***${config.madeInChina.apiKey.slice(-4)}`
              : 'MISSING',
            baseURL: config.madeInChina.baseUrl,
            host: config.madeInChina.host,
          },
          upstream: {
            method: 'GET',
            fullUrl: `${config.madeInChina.baseUrl}${url}`,
            path: url,
            headers: {
              'x-rapidapi-key': '***MASKED***',
              'x-rapidapi-host': config.madeInChina.host,
            },
          },
          params: {
            q: normalizedQuery,
            page: String(page),
            country: country.toLowerCase(),
            sort: 'relevance',
            category: 'auto',
          },
          queryNormalization: {
            originalLength: cleanSearch.length,
            normalizedLength: normalizedQuery.length,
            hasNonAscii: cleanSearch !== normalizedQuery,
          },
        },
        'madeinchina-service:debug:upstream-request'
      );
    }

    logger.debug(
      {
        cleanSearchLength: cleanSearch.length,
        country,
        page,
        oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      },
      'madeinchina-service:search:start'
    );

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${madeInChina.baseUrl}${url}`;
      logger.info(
        {
          provider: 'madeinchina',
          method: 'GET',
          fullUrl: fullUrl,
          'x-rapidapi-host': madeInChina.host,
          apiKeyLast4: maskKey(madeInChina.apiKey),
        },
        '[DEBUG] Outbound RapidAPI request'
      );
    }

    // Make API request with proper headers
    const response = await httpClient.get(url, {
      headers: {
        'x-rapidapi-key': madeInChina.apiKey,
        'x-rapidapi-host': madeInChina.host,
      },
    });
    const rawData = await parseResponse(response);

    // Debug logging for error responses (MARKET_DEBUG=true)
    if (response.status >= 400 && config.features.marketDebug) {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];

      let hint = 'Check API status and request parameters';
      if (response.status === 403) {
        hint =
          '403 often indicates: wrong key, key tied to different RapidAPI app, missing subscription to this API/plan, or host/header mismatch.';
      } else if (response.status === 404) {
        hint = 'Wrong path — check MIC_SEARCH_PATH env';
      }

      logger.error(
        {
          provider: 'madeinchina',
          status: response.status,
          responseTopLevelKeys: responseKeys,
          hint: hint,
        },
        '[DEBUG] RapidAPI error response'
      );
    }

    // Legacy 403 debugging (keep for backward compatibility)
    if (response.status === 403) {
      console.log(`[MADE_IN_CHINA] 403 Forbidden - RapidAPI subscription issue`);
      console.log(`[MADE_IN_CHINA] Host: ${madeInChina.host}`);
      console.log(`[MADE_IN_CHINA] BaseURL: ${madeInChina.baseUrl}`);
      console.log(`[MADE_IN_CHINA] API Key Last 4: ${maskKey(madeInChina.apiKey)}`);
      console.log(
        `[MADE_IN_CHINA] Hint: RapidAPI 403 – likely wrong app/key or not subscribed to this product/plan`
      );
    }

    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
      logger.info(
        {
          service: 'madeinchina',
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
        'madeinchina-service:debug:response'
      );
    }

    // Extract items array from response (Made-in-China ECommerce API format)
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

    // Add URL and raw count logging
    console.log(`[MADEINCHINA] URL: ${madeInChina.baseUrl}${url}`);
    console.log(`[MADEINCHINA] Raw count: ${items.length} (path: ${extractionPath})`);
    if (items.length > 0) {
      const firstItem = items[0];
      const title = firstItem.product_title || firstItem.title || 'No title';
      const productId = firstItem.product_id || firstItem.id || 'No ID';
      console.log(`[MADEINCHINA] First item: "${title}" (ID: ${productId})`);
    }

    // Debug logging for extraction results (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'madeinchina',
          debugMode: true,
          extraction: {
            path: extractionPath,
            itemCount: items.length,
            firstItemTitle:
              items[0]?.title || items[0]?.product_title || items[0]?.name || 'no_title_field',
            sampleFields: items[0] ? Object.keys(items[0]).slice(0, 5) : [],
            firstItemUrl:
              items[0]?.product_url ||
              items[0]?.detail_url ||
              items[0]?.link ||
              items[0]?.url ||
              'no_url_field',
          },
        },
        'madeinchina-service:debug:extraction'
      );
    }

    // Apply deduplication
    const { items: dedupedItems, duplicatesRemoved } = deduplicateItems(items);

    // Debug logging for deduplication (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'madeinchina',
          debugMode: true,
          deduplication: {
            originalCount: items.length,
            finalCount: dedupedItems.length,
            duplicatesRemoved: duplicatesRemoved,
            firstTwoUrls: dedupedItems
              .slice(0, 2)
              .map(
                item => item.product_url || item.detail_url || item.link || item.url || 'no_url'
              ),
          },
        },
        'madeinchina-service:debug:deduplication'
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
              service: 'madeinchina',
              debugMode: true,
              fallback: {
                originalQuery: cleanSearch.replace(/[^\x20-\x7E]/g, '?'),
                fallbackQuery: fallbackQuery.replace(/[^\x20-\x7E]/g, '?'),
                reason: 'zero_results_page1',
              },
            },
            'madeinchina-service:debug:fallback-attempt'
          );
        }

        try {
          // Build fallback query parameters using configurable names
          const fallbackParams = new URLSearchParams();
          fallbackParams.set(madeInChina.queryParam, fallbackQuery);
          fallbackParams.set('page', String(page));
          fallbackParams.set(madeInChina.countryParam, madeInChina.countryDefault);
          fallbackParams.set(madeInChina.sortParam, madeInChina.sortDefault);
          fallbackParams.set(madeInChina.categoryParam, madeInChina.categoryDefault);

          const fallbackUrl = `${madeInChina.searchPath}?${fallbackParams.toString()}`;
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
                service: 'madeinchina',
                debugMode: true,
                fallback: {
                  success: fallbackDedupedItems.length > 0,
                  itemCount: fallbackDedupedItems.length,
                  duplicatesRemoved: fallbackDuplicatesRemoved,
                },
              },
              'madeinchina-service:debug:fallback-result'
            );
          }
        } catch (fallbackError) {
          // Log fallback failure but continue with original results
          logger.warn(
            {
              service: 'madeinchina',
              fallbackError: fallbackError.message,
            },
            'madeinchina-service:fallback-failed'
          );
        }
      }
    }

    const telemetry = createTelemetry({ cleanSearch, oemNumbers, country, page }, startTime);

    // Debug logging for final results (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'madeinchina',
          debugMode: true,
          finalResults: {
            itemCount: finalItems.length,
            fallbackUsed: fallbackUsed,
            duplicatesRemoved: finalDuplicatesRemoved,
            firstTwoUrls: finalItems
              .slice(0, 2)
              .map(
                item => item.product_url || item.detail_url || item.link || item.url || 'no_url'
              ),
          },
        },
        'madeinchina-service:debug:final-results'
      );
    }

    logger.info(
      {
        status: response.status,
        itemsFound: finalItems.length,
        duplicatesRemoved: finalDuplicatesRemoved,
        fallbackUsed: fallbackUsed,
        ...telemetry,
      },
      'madeinchina-service:search:success'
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
      'madeinchina-service:search:error'
    );

    // Map different error types to AppError
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'Made-in-China API circuit breaker is open', {
        service: 'madeinchina',
        reason: 'circuit_breaker_open',
      });
    }

    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'Made-in-China API request timeout', {
        service: 'madeinchina',
        reason: 'timeout',
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'Invalid request to Made-in-China API', {
        service: 'madeinchina',
        status: error.status,
        reason: 'client_error',
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'Made-in-China API server error', {
        service: 'madeinchina',
        status: error.status,
        reason: 'server_error',
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'Made-in-China API request failed', {
      service: 'madeinchina',
      reason: 'network_error',
      message: error.message,
    });
  }
}

/**
 * Get Made-in-China product details via RapidAPI
 * @param {Object} params - Detail parameters
 * @param {string} params.productId - Made-in-China product identifier (required)
 * @param {string} [params.country='US'] - Country code
 * @returns {Promise<{status: number, raw: Object, item: Object, telemetry: Object}>}
 */
async function details({ productId, country = 'US' }) {
  // TODO: Implement details endpoint once usage requirements are confirmed
  // Implementation would be similar to search() but for /product-details endpoint

  logger.warn({ productId, country }, 'madeinchina-service:details:not-implemented');

  throw new AppError(
    'SERVICE_UNAVAILABLE',
    503,
    'Made-in-China details endpoint not yet implemented',
    {
      service: 'madeinchina',
      endpoint: 'details',
      reason: 'not_implemented',
    }
  );
}

/**
 * Health check Made-in-China API connectivity
 * @returns {Promise<{status: string, latency: number}>}
 */
async function health() {
  const startTime = Date.now();

  if (!config.madeInChina.enabled) {
    return {
      status: 'disabled',
      latency: 0,
      message: 'Made-in-China API is disabled via configuration',
    };
  }

  try {
    // Make minimal test request
    const testParams = new URLSearchParams();
    testParams.set(madeInChina.queryParam, 'test');
    testParams.set('page', '1');
    testParams.set(madeInChina.countryParam, madeInChina.countryDefault);

    const response = await httpClient.get(`${madeInChina.searchPath}?${testParams.toString()}`);
    const latency = Date.now() - startTime;

    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';

    logger.info(
      {
        status,
        latency,
        httpStatus: response.status,
      },
      'madeinchina-service:health:check'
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
      'madeinchina-service:health:error'
    );

    return {
      status: 'error',
      latency,
      error: error.message,
    };
  }
}

export { search, details, health };
