// =============================
// ORIGINAL SERVICE CODE (Commented - Backup)
// Phase 1: eBay RapidAPI → Official eBay Buy/Browse API Migration
// This code is preserved for rollback capability
// DO NOT DELETE - Uncomment to restore original functionality
// =============================

// /**
//  * eBay Service - Updated with configurable paths and primary/fallback pattern
//  * IO-only operations to eBay RapidAPI. Uses shared utils/http and utils/circuitBreaker, handles API responses, maps errors to AppError.
//  *
//  * Responsibilities:
//  * - Perform HTTP requests to eBay RapidAPI with configurable paths/params
//  * - Handle primary search with fallback on failure/empty results
//  * - Map eBay response format to standardized item structure
//  * - Provide proper error handling and telemetry
//  * - Support both /ebay_search (primary) and /search_more (fallback) endpoints
//  *
//  * Layer: Services (IO execution only)
//  * Dependencies: utils/http, utils/circuitBreaker, config/env
//  * Used by: Managers (MarketplacesManager)
//  *
//  * @module services/EbayService
//  */
//
// import { createHttpClient, withRetries, withLogging } from '../utils/http.js';
// import { withCircuitBreaker } from '../utils/circuitBreaker.js';
// import { AppError } from '../errors/AppError.js';
// import { logger } from '../utils/logger.js';
// import { config, maskKey } from '../config/env.js';
//
// const ebay = config.ebay;
//
// // ---- Soft rate limiter (min-gap + concurrency 1) ----
// let lastCallTs = 0;
// let inFlight = 0;
// const queue = [];
//
// function sleep(ms) {
//   return new Promise(r => setTimeout(r, ms));
// }
//
// async function runJob(fn) {
//   // respect concurrency
//   while (inFlight >= ebay.maxConcurrency) {
//     await sleep(10);
//   }
//   inFlight += 1;
//   try {
//     // respect minimum gap
//     const now = Date.now();
//     const wait = Math.max(0, lastCallTs + ebay.rateGapMs - now);
//     if (wait > 0) await sleep(wait);
//     lastCallTs = Date.now();
//     return await fn();
//   } finally {
//     inFlight -= 1;
//   }
// }
//
// function enqueue(fn) {
//   return new Promise((resolve, reject) => {
//     queue.push({ fn, resolve, reject });
//     drain();
//   });
// }
//
// async function drain() {
//   // FIFO processing
//   while (queue.length > 0 && inFlight < ebay.maxConcurrency) {
//     const { fn, resolve, reject } = queue.shift();
//     runJob(fn).then(resolve).catch(reject);
//   }
// }
//
// // One-time configuration logging on service initialization
// if (config.features.marketDebug) {
//   logger.info(
//     {
//       provider: 'ebay',
//       enabled: ebay.enabled,
//       host: ebay.host,
//       baseUrl: ebay.baseUrl,
//       searchPath: ebay.searchPath,
//       searchQueryParam: ebay.searchQueryParam,
//       searchLimitParam: ebay.searchLimitParam,
//       apiKeyLast4: maskKey(ebay.apiKey),
//       timeoutMs: ebay.timeoutMs,
//       retries: ebay.retries,
//       rateGapMs: ebay.rateGapMs,
//       maxConcurrency: ebay.maxConcurrency,
//     },
//     '[EBAY] Service initialized with configuration'
//   );
// }
//
// // Create HTTP client with circuit breaker
// const baseClient = createHttpClient({
//   timeoutMs: ebay.timeoutMs,
//   baseURL: ebay.baseUrl,
//   headers: {
//     'x-rapidapi-key': ebay.apiKey,
//     'x-rapidapi-host': ebay.host,
//     Accept: 'application/json',
//     'Accept-Language': 'en-US,en;q=0.9',
//   },
// });
//
// const httpClient = withCircuitBreaker(
//   withLogging(
//     withRetries(baseClient, {
//       retries: 0, // No automatic retries for eBay to reduce burst pressure
//       baseDelayMs: 200,
//       factor: 2,
//     }),
//     {
//       logHeaders: false,
//       redactHeaders: ['x-rapidapi-key', 'authorization'],
//     }
//   ),
//   ebay.host // Circuit breaker keyed by hostname
// );
//
// /**
//  * Create telemetry metadata
//  * @param {Object} params - Request parameters
//  * @param {number} startTime - Request start timestamp
//  * @returns {Object} Telemetry object
//  */
// function createTelemetry(params, startTime) {
//   return {
//     cleanSearchLength: params.cleanSearch?.length || 0,
//     oemNumbersCount: Array.isArray(params.oemNumbers) ? params.oemNumbers.length : 0,
//     country: params.country,
//     page: params.page,
//     latencyMs: Date.now() - startTime,
//     timestamp: new Date().toISOString(),
//   };
// }
//
// // eBay health check state for circuit breaker
// let ebayHealthState = {
//   failures: 0,
//   lastHealthCheck: 0,
//   disabled: false,
//   disabledUntil: 0,
// };
//
// /**
//  * Check eBay service health with canary query
//  * @returns {Promise<boolean>} True if healthy
//  */
// async function checkEbayHealth() {
//   try {
//     const result = await performEbaySearch({
//       cleanSearch: 'iphone',
//       country: 'US',
//       page: 1,
//       startTime: Date.now(),
//       limit: 5, // Force lightweight probe
//     });
//
//     // Count results only from itemSummaries
//     const isHealthy =
//       result.status >= 200 &&
//       result.status < 400 &&
//       Array.isArray(result.raw?.itemSummaries) &&
//       result.raw.itemSummaries.length > 0;
//
//     if (isHealthy) {
//       ebayHealthState.failures = 0;
//     } else {
//       ebayHealthState.failures++;
//     }
//
//     ebayHealthState.lastHealthCheck = Date.now();
//     return isHealthy;
//   } catch (error) {
//     ebayHealthState.failures++;
//     ebayHealthState.lastHealthCheck = Date.now();
//     logger.warn(
//       {
//         error: error.message,
//         failures: ebayHealthState.failures,
//       },
//       'ebay-service:health-check:failed'
//     );
//     return false;
//   }
// }
//
// /**
//  * Check if eBay should be temporarily disabled
//  * @returns {boolean} True if should be disabled
//  */
// function shouldDisableEbay() {
//   const now = Date.now();
//
//   // Check if still in disabled period
//   if (ebayHealthState.disabled && now < ebayHealthState.disabledUntil) {
//     return true;
//   }
//
//   // Reset disabled state if period expired
//   if (ebayHealthState.disabled && now >= ebayHealthState.disabledUntil) {
//     ebayHealthState.disabled = false;
//     ebayHealthState.failures = 0;
//     logger.info(
//       'eBay service re-enabled after disabled period',
//       'ebay-service:circuit-breaker:re-enabled'
//     );
//   }
//
//   // Check if should disable due to failures
//   if (ebayHealthState.failures >= 3) {
//     ebayHealthState.disabled = true;
//     ebayHealthState.disabledUntil = now + 5 * 60 * 1000; // 5 minutes
//     logger.warn(
//       {
//         failures: ebayHealthState.failures,
//         disabledUntil: new Date(ebayHealthState.disabledUntil).toISOString(),
//       },
//       'eBay service disabled for 5m due to failed health checks'
//     );
//     return true;
//   }
//
//   return false;
// }
//
// /**
//  * Search eBay marketplace using single endpoint
//  * @param {Object} params - Search parameters
//  * @param {string} params.cleanSearch - Validated search terms
//  * @param {string[]} params.oemNumbers - Optional OEM numbers for context
//  * @param {string} params.country - Country code (US, UK, CA, DE)
//  * @param {number} params.page - Page number (1-5)
//  * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
//  */
// async function search({ cleanSearch, oemNumbers, country = 'US', page = 1, correlationId }) {
//   const startTime = Date.now();
//
//   // Log incoming cleanSearch with correlationId
//   if (correlationId) {
//     console.log(`[EBAY][${correlationId}] IN cleanSearch="${cleanSearch}"`);
//   }
//
//   // Check if service is enabled
//   if (!ebay.enabled) {
//     throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay API is disabled', {
//       service: 'ebay',
//       reason: 'disabled_by_config_or_missing_api_key',
//     });
//   }
//
//   // Check circuit breaker / health state
//   if (shouldDisableEbay()) {
//     throw new AppError(
//       'SERVICE_UNAVAILABLE',
//       503,
//       'eBay API temporarily disabled due to health check failures',
//       {
//         service: 'ebay',
//         reason: 'circuit_breaker_open',
//         disabledUntil: new Date(ebayHealthState.disabledUntil).toISOString(),
//       }
//     );
//   }
//
//   try {
//     // Simple normalization - just trim and collapse spaces
//     const normalizedCleanSearch = cleanSearch.trim().replace(/\s+/g, ' ');
//
//     if (!normalizedCleanSearch) {
//       throw new AppError('VALIDATION_ERROR', 400, 'cleanSearch cannot be empty');
//     }
//
//     // Periodic health check removed to prevent 429 burst errors
//     // Health checks now only run via explicit health endpoint calls
//
//     logger.debug(
//       {
//         service: 'ebay',
//         cleanSearchLength: normalizedCleanSearch.length,
//         oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
//         country,
//         page,
//         healthState: {
//           failures: ebayHealthState.failures,
//           disabled: ebayHealthState.disabled,
//         },
//       },
//       'ebay-service:search:start'
//     );
//
//     // Perform single eBay search
//     const result = await performEbaySearch({
//       cleanSearch: normalizedCleanSearch,
//       country,
//       page,
//       startTime,
//     });
//
//     logger.info(
//       {
//         itemCount: result.items.length,
//         status: result.status,
//       },
//       'ebay-service:search:completed'
//     );
//
//     return result;
//   } catch (error) {
//     const telemetry = createTelemetry(
//       { cleanSearch: cleanSearch, oemNumbers, country, page },
//       startTime
//     );
//
//     logger.error(
//       {
//         error: error.message,
//         code: error.code,
//         telemetry,
//       },
//       'ebay-service:search:error'
//     );
//
//     if (error instanceof AppError) {
//       throw error;
//     }
//
//     throw new AppError('UPSTREAM_ERROR', 502, `eBay search failed: ${error.message}`, {
//       service: 'ebay',
//       cleanSearch: cleanSearch?.substring(0, 50),
//       telemetry,
//     });
//   }
// }
//
// /**
//  * Perform eBay search using /ebay_search endpoint with q parameter
//  * @param {Object} params - Search parameters
//  * @param {number} [params.limit] - Optional limit override for lightweight requests
//  * @returns {Promise<Object>} Search result
//  */
//
// async function performEbaySearch(params) {
//   const { cleanSearch, country, page, startTime, limit } = params;
//
//   return enqueue(async () => {
//     // Build query params (keep as-is)
//     const queryParams = new URLSearchParams();
//     queryParams.set('q', cleanSearch);
//     queryParams.set('limit', String(limit ?? 50));
//     queryParams.set('page', page.toString());
//     queryParams.set('tld', 'com');
//     const url = `${ebay.searchPath}?${queryParams.toString()}`;
//
//     // Debug logging before request (MARKET_DEBUG=true)
//     if (config.features.marketDebug) {
//       const fullUrl = `${ebay.baseUrl}${url}`;
//       logger.info(
//         {
//           provider: 'ebay',
//           method: 'GET',
//           fullUrl: fullUrl,
//           'x-rapidapi-host': ebay.host,
//           apiKeyLast4: maskKey(ebay.apiKey),
//           params: { q: cleanSearch, limit: String(limit ?? 50), page: page.toString(), tld: 'com' },
//         },
//         '[DEBUG] Outbound eBay RapidAPI request'
//       );
//     }
//
//     // Sequence logging
//     global.__ebaySeq = (global.__ebaySeq ?? 0) + 1;
//     const fullUrl = `${ebay.baseUrl}${url}`;
//     logger.info({ provider: 'ebay', seq: global.__ebaySeq, url: fullUrl }, 'ebay:outbound:start');
//
//     // Make the HTTP request (unchanged headers/responseType/transformResponse)
//     const response = await httpClient.get(url, {
//       responseType: 'text',
//       headers: {
//         Accept: 'application/json',
//         'Accept-Language': 'en-US,en;q=0.9',
//         'Accept-Encoding': 'identity',
//         'User-Agent': 'curl/8.4.0',
//       },
//       transformResponse: [d => d],
//       transitional: { forcedJSONParsing: false },
//     });
//
//     // Enhanced diagnostic logging for response headers
//     if (config.features.marketDebug) {
//       logger.debug(
//         {
//           provider: 'ebay',
//           status: response.status,
//           headers: {
//             contentType: response.headers['content-type'],
//             contentEncoding: response.headers['content-encoding'],
//             contentLength: response.headers['content-length'],
//             ratelimitLimit:
//               response.headers['x-ratelimit-requests-limit'] ||
//               response.headers['x-ratelimit-limit'],
//             ratelimitRemaining:
//               response.headers['x-ratelimit-requests-remaining'] ||
//               response.headers['x-ratelimit-remaining'],
//           },
//           bodyPreview:
//             typeof response.data === 'string'
//               ? response.data.substring(0, 400) + '...'
//               : 'non-string-body',
//           bodyLength: response.data?.length || 0,
//         },
//         'ebay-service:debug:response'
//       );
//     }
//
//     // Parse response defensively
//     let raw;
//     try {
//       raw = JSON.parse(response.data || '{}');
//     } catch (parseError) {
//       if (config.features.marketDebug) {
//         logger.warn(
//           {
//             provider: 'ebay',
//             parseError: parseError.message,
//             bodyPreview: response.data ? response.data.substring(0, 800) + '...' : 'empty',
//           },
//           'ebay-service:debug:json-parse-failed'
//         );
//       }
//       raw = {};
//     }
//
//     // Debug logging for error responses (MARKET_DEBUG=true)
//     if (response.status >= 400) {
//       ebayHealthState.failures++; // Track failures for circuit breaker
//
//       if (config.features.marketDebug) {
//         let hint = 'Check API status and request parameters';
//         if (response.status === 401) {
//           hint = '401: Invalid API key or eBay endpoints not included in subscription';
//         } else if (response.status === 403) {
//           hint = '403: Wrong key, subscription issue, or host/header mismatch';
//         } else if (response.status === 429) {
//           hint = '429: Rate limit exceeded - wait and retry';
//         }
//
//         logger.error(
//           {
//             provider: 'ebay',
//             status: response.status,
//             hint: hint,
//           },
//           '[DEBUG] eBay RapidAPI error response'
//         );
//       }
//     } else {
//       ebayHealthState.failures = 0; // Reset failures on success
//     }
//
//     const items = extractItemsFromEbayResponse(raw);
//
//     // Simple console logging for visibility
//     console.log(`[EBAY] URL: ${ebay.baseUrl}${url}`);
//     console.log(`[EBAY] Status: ${response.status}, Items: ${items.length}`);
//     if (items.length > 0) {
//       const firstItem = items[0];
//       console.log(`[EBAY] First item: "${firstItem.title}" (${firstItem.itemId})`);
//     }
//
//     const telemetry = createTelemetry({ cleanSearch: cleanSearch, country, page }, startTime);
//
//     return {
//       status: response.status,
//       raw,
//       items,
//       telemetry,
//     };
//   });
// }
//
// /**
//  * Extract items from eBay API response using itemSummaries only
//  * @param {Object} data - Raw eBay API response
//  * @returns {Array} Extracted and normalized items
//  */
// function extractItemsFromEbayResponse(data) {
//   if (!data || !data.itemSummaries || !Array.isArray(data.itemSummaries)) {
//     if (config.features.marketDebug) {
//       const topLevelKeys = data && typeof data === 'object' ? Object.keys(data) : [];
//       logger.warn(
//         {
//           availableKeys: topLevelKeys,
//           hasItemSummaries: Boolean(data?.itemSummaries),
//           itemSummariesIsArray: Array.isArray(data?.itemSummaries),
//           itemSummariesLength: data?.itemSummaries?.length || 0,
//         },
//         'ebay-service:extract:no-itemSummaries'
//       );
//     }
//     return [];
//   }
//
//   const itemSummaries = data.itemSummaries;
//
//   // Debug logging for itemSummaries
//   if (config.features.marketDebug) {
//     logger.debug(
//       {
//         extractionPath: 'itemSummaries',
//         itemSummariesIsArray: Array.isArray(itemSummaries),
//         itemSummariesLength: itemSummaries.length,
//       },
//       'ebay-service:extract:itemSummaries-found'
//     );
//   }
//
//   // Map items using exact field structure from requirements
//   const normalizedItems = itemSummaries
//     .map(item => {
//       const normalized = {
//         title: item.title ?? 'No title',
//         link: item.itemWebUrl || item.itemHref || null,
//         imageUrl:
//           item.image?.imageUrl ||
//           item.thumbnailImages?.[0]?.imageUrl ||
//           item.additionalImages?.[0]?.imageUrl ||
//           null,
//         price: item.price?.value ? String(item.price.value) : null,
//         currency: item.price?.currency || null,
//         itemId: item.itemId || item.legacyItemId || null,
//         condition: item.condition || null,
//         seller: item.seller?.username || null,
//         source: 'ebay',
//         extractionPath: 'itemSummaries',
//       };
//
//       return normalized;
//     })
//     .filter(item => item.title && item.link); // Accept only if has both title and link
//
//   if (config.features.marketDebug) {
//     logger.debug(
//       {
//         extractionPath: 'itemSummaries',
//         rawItemCount: itemSummaries.length,
//         normalizedItemCount: normalizedItems.length,
//         sampleItem: normalizedItems[0] || null,
//       },
//       'ebay-service:extract:success'
//     );
//   }
//
//   return normalizedItems;
// }
//
// /**
//  * Get eBay product details by item ID
//  * @param {Object} params - Details parameters
//  * @param {string} params.itemId - eBay item ID
//  * @param {string} params.country - Country code (US, UK, CA, DE)
//  * @returns {Promise<Object>} Standardized service response
//  */
// async function details({ itemId, country }) {
//   // TODO Phase 5: Implement eBay details - ONLY if frontend usage confirmed
//   // Note: Mark as TODO until frontend usage audit complete
//   throw new AppError(
//     'NOT_IMPLEMENTED',
//     501,
//     'eBay details endpoint pending frontend usage confirmation',
//     {
//       service: 'ebay',
//       reason: 'pending_usage_confirmation',
//     }
//   );
// }
//
// /**
//  * eBay API health check with canary query
//  * @returns {Promise<Object>} Health check response
//  */
// async function health() {
//   const startTime = Date.now();
//
//   try {
//     // Use canary query to test actual search functionality (only if enabled)
//     const isHealthy = config.features.ebayHealthCheckEnabled ? await checkEbayHealth() : false; // Return false if health checks are disabled
//     const latencyMs = Date.now() - startTime;
//
//     return {
//       status: isHealthy ? 'healthy' : 'unhealthy',
//       latencyMs: latencyMs,
//       details: {
//         service: 'ebay',
//         baseURL: ebay.baseUrl,
//         host: ebay.host,
//         timestamp: new Date().toISOString(),
//         canaryQuery: 'iphone',
//         canaryResults: isHealthy ? 'success' : 'failed',
//         circuitBreaker: {
//           failures: ebayHealthState.failures,
//           disabled: ebayHealthState.disabled,
//           disabledUntil: ebayHealthState.disabled
//             ? new Date(ebayHealthState.disabledUntil).toISOString()
//             : null,
//         },
//       },
//     };
//   } catch (error) {
//     const latencyMs = Date.now() - startTime;
//
//     logger.error(
//       {
//         error: error.message,
//         latencyMs,
//       },
//       'ebay-service:health:error'
//     );
//
//     return {
//       status: 'unhealthy',
//       latencyMs: latencyMs,
//       error: error.message,
//       details: {
//         service: 'ebay',
//         baseURL: ebay.baseUrl,
//         host: ebay.host,
//         timestamp: new Date().toISOString(),
//         canaryQuery: 'iphone',
//         canaryResults: 'error',
//         circuitBreaker: {
//           failures: ebayHealthState.failures,
//           disabled: ebayHealthState.disabled,
//           disabledUntil: ebayHealthState.disabled
//             ? new Date(ebayHealthState.disabledUntil).toISOString()
//             : null,
//         },
//       },
//     };
//   }
// }
//
// export { search, details, health };

// =============================
// NEW IMPLEMENTATION WILL BE ADDED HERE
// Phase 4 will add Official eBay Buy/Browse API integration
// =============================

// Temporary stub exports to maintain compatibility during migration
import { AppError } from '../errors/AppError.js';

async function search() {
  throw new AppError(
    'SERVICE_UNAVAILABLE', 
    503, 
    'eBay service temporarily disabled during API migration', 
    { service: 'ebay', phase: 'migration_in_progress' }
  );
}

async function details() {
  throw new AppError(
    'SERVICE_UNAVAILABLE', 
    503, 
    'eBay service temporarily disabled during API migration', 
    { service: 'ebay', phase: 'migration_in_progress' }
  );
}

async function health() {
  return {
    status: 'migration_in_progress',
    message: 'eBay service temporarily disabled during API migration to Official eBay Buy/Browse API',
  };
}

export { search, details, health };
