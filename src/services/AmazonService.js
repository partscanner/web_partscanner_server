// =============================
// ORIGINAL SERVICE CODE (Commented - Backup)
// Phase 1: Amazon RapidAPI → Rainforest API Migration
// This code is preserved for rollback capability
// DO NOT DELETE - Uncomment to restore original functionality
// =============================

// /**
//  * IO-only to Amazon RapidAPI. Receives { cleanSearch, oemNumbers?, country?, page? }. Uses shared http + circuitBreaker. No ranking/policy.
//  *
//  * Responsibilities:
//  * - Single purpose: perform IO to Amazon RapidAPI
//  * - Accept prepared payloads from Controllers
//  * - Use shared utils/http.js and utils/circuitBreaker.js
//  * - Implement timeouts, retries with backoff, expose typed errors
//  * - NO prompt building, NO business rules, NO response ranking
//  *
//  * Input: { cleanSearch, oemNumbers?, country?, page? }
//  * Output: Raw/minimally normalized RapidAPI response + telemetry metadata
//  *
//  * Layer: Services (IO execution only)
//  * Dependencies: utils/http, utils/circuitBreaker, config
//  *
//  * @module services/AmazonService
//  */
//
// import { createHttpClient, withRetries, withLogging } from '../utils/http.js';
// import { withCircuitBreaker } from '../utils/circuitBreaker.js';
// import { AppError } from '../errors/AppError.js';
// import { logger } from '../utils/logger.js';
// import { config, maskKey } from '../config/env.js';
//
// const amazon = config.amazon;
//
// // One-time configuration logging on service initialization
// if (config.features.marketDebug) {
//   logger.info(
//     {
//       provider: 'amazon',
//       enabled: amazon.enabled,
//       host: amazon.host,
//       baseUrl: amazon.baseUrl,
//       apiKeyLast4: maskKey(amazon.apiKey),
//       timeoutMs: amazon.timeoutMs,
//       retries: amazon.retries,
//     },
//     '[AMAZON] Service initialized with configuration'
//   );
// }
//
// /**
//  * Deduplicate items by URL, product ID, or title+price combination
//  * @param {Array} items - Array of items to deduplicate
//  * @returns {Object} { items: Array, duplicatesRemoved: number }
//  */
// function deduplicateItems(items) {
//   if (!Array.isArray(items) || items.length === 0) {
//     return { items, duplicatesRemoved: 0 };
//   }
//
//   const seen = new Set();
//   const dedupedItems = [];
//   let duplicatesRemoved = 0;
//
//   for (const item of items) {
//     // Create dedup key based on available fields
//     const url = item.link || item.product_url || item.url;
//     const productId = item.asin || item.product_id || item.id;
//     const title = item.title || item.product_title || item.name || '';
//     const price = item.price || item.product_price || item.current_price;
//
//     // Build dedup key (prioritize URL > productId > title+price)
//     let dedupKey = null;
//     if (url) {
//       dedupKey = `url:${url}`;
//     } else if (productId) {
//       dedupKey = `id:${productId}`;
//     } else if (title && price) {
//       dedupKey = `title-price:${title.toLowerCase().trim()}:${JSON.stringify(price)}`;
//     } else if (title) {
//       dedupKey = `title:${title.toLowerCase().trim()}`;
//     } else {
//       // No usable dedup key, keep item
//       dedupedItems.push(item);
//       continue;
//     }
//
//     if (!seen.has(dedupKey)) {
//       seen.add(dedupKey);
//       dedupedItems.push(item);
//     } else {
//       duplicatesRemoved++;
//     }
//   }
//
//   return { items: dedupedItems, duplicatesRemoved };
// }
//
// // Create configured HTTP client for Amazon API
// const baseClient = createHttpClient({
//   timeoutMs: amazon.timeoutMs,
//   baseURL: amazon.baseUrl,
//   headers: {
//     'x-rapidapi-key': amazon.apiKey,
//     'x-rapidapi-host': amazon.host,
//     Accept: 'application/json',
//     'Accept-Language': 'en-US,en;q=0.9',
//   },
// });
//
// // Wrap with retry logic and circuit breaker
// const httpClient = withCircuitBreaker(
//   withLogging(
//     withRetries(baseClient, {
//       retries: amazon.retries,
//       baseDelayMs: 200, // Default base delay
//       factor: 2,
//     }),
//     {
//       logHeaders: false,
//       redactHeaders: ['x-rapidapi-key', 'authorization'],
//     }
//   ),
//   amazon.host // Circuit breaker keyed by hostname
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
// /**
//  * Parse Amazon API response
//  * @param {Response} response - Fetch response object
//  * @returns {Promise<Object>} Parsed response data
//  */
// async function parseResponse(response) {
//   const contentType = response.headers.get('content-type') || '';
//
//   if (contentType.includes('application/json')) {
//     return await response.json();
//   }
//
//   // Fallback to text if not JSON
//   const text = await response.text();
//   try {
//     return JSON.parse(text);
//   } catch {
//     return { error: 'Invalid response format', raw: text };
//   }
// }
//
// /**
//  * Create fallback query by removing OEM-specific terms and keeping vehicle + part
//  * @param {string} originalQuery - Original search query
//  * @returns {string} Simplified fallback query
//  */
// function createFallbackQuery(originalQuery) {
//   const query = originalQuery.toLowerCase();
//
//   // Remove OEM-specific terms
//   const cleanedQuery = query
//     .replace(/\b(oem|genuine|original|part|parts|number|#)\b/g, '')
//     .replace(/\b[a-z0-9\-]{5,20}\b/g, '') // Remove potential OEM numbers
//     .replace(/\s+/g, ' ')
//     .trim();
//
//   // If query becomes too short, return original
//   if (cleanedQuery.length < 5) {
//     return originalQuery;
//   }
//
//   return cleanedQuery;
// }
//
// /**
//  * Search Amazon marketplace via RapidAPI
//  * @param {Object} params - Search parameters
//  * @param {string} params.cleanSearch - Clean search query (required)
//  * @param {string[]} [params.oemNumbers] - OEM part numbers for context
//  * @param {string} [params.country='US'] - Country code
//  * @param {number} [params.page=1] - Page number (1-5 limit)
//  * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
//  */
// async function search({ cleanSearch, oemNumbers, country = 'US', page = 1, correlationId }) {
//   const startTime = Date.now();
//
//   // Log incoming cleanSearch with correlationId
//   if (correlationId) {
//     console.log(`[AMAZON][${correlationId}] IN cleanSearch="${cleanSearch}"`);
//   }
//
//   // Check if service is enabled
//   if (!config.amazon.enabled) {
//     throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon API is disabled', {
//       service: 'amazon',
//       reason: 'MARKET_AMAZON_ENABLED=false or missing API key',
//     });
//   }
//
//   try {
//     // Normalize cleanSearch to English-only ASCII
//     const normalizedCleanSearch = cleanSearch
//       .replace(/[^\x20-\x7E]/g, ' ') // Replace non-ASCII with spaces
//       .replace(/\s+/g, ' ') // Collapse whitespace
//       .trim();
//
//     if (!normalizedCleanSearch) {
//       throw new AppError(
//         'VALIDATION_ERROR',
//         400,
//         'cleanSearch cannot be empty after normalization'
//       );
//     }
//
//     // Build query parameters using configurable names
//     const queryParams = new URLSearchParams();
//     queryParams.set(amazon.queryParam, normalizedCleanSearch);
//     queryParams.set(amazon.pageParam, String(page));
//     queryParams.set(amazon.countryParam, country);
//     queryParams.set(amazon.sortParam, amazon.sortDefault);
//     queryParams.set(amazon.conditionParam, amazon.conditionDefault);
//
//     const url = `${amazon.searchPath}?${queryParams.toString()}`;
//
//     // Debug logging for Amazon API diagnosis (MARKET_DEBUG=true)
//     if (config.features.marketDebug) {
//       const normalizedQuery = cleanSearch.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
//       logger.info(
//         {
//           service: 'amazon',
//           debugMode: true,
//           env: {
//             hasApiKey: Boolean(config.amazon.apiKey),
//             keyMask: config.amazon.apiKey ? `***${config.amazon.apiKey.slice(-4)}` : 'MISSING',
//             baseURL: config.amazon.baseUrl,
//             host: config.amazon.host,
//           },
//           upstream: {
//             method: 'GET',
//             fullUrl: `${config.amazon.baseUrl}${url}`,
//             path: url,
//             headers: {
//               'x-rapidapi-key': '***MASKED***',
//               'x-rapidapi-host': config.amazon.host,
//             },
//           },
//           params: {
//             query: normalizedQuery,
//             page: String(page),
//             country: country,
//             sort_by: 'RELEVANCE',
//             product_condition: 'ALL',
//           },
//           queryNormalization: {
//             originalLength: cleanSearch.length,
//             normalizedLength: normalizedQuery.length,
//             hasNonAscii: cleanSearch !== normalizedQuery,
//           },
//         },
//         'amazon-service:debug:upstream-request'
//       );
//     }
//
//     logger.debug(
//       {
//         cleanSearchLength: cleanSearch.length,
//         country,
//         page,
//         oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
//       },
//       'amazon-service:search:start'
//     );
//
//     // Debug logging before request (MARKET_DEBUG=true)
//     if (config.features.marketDebug) {
//       const fullUrl = `${amazon.baseUrl}${url}`;
//       logger.info(
//         {
//           provider: 'amazon',
//           method: 'GET',
//           fullUrl: fullUrl,
//           'x-rapidapi-host': amazon.host,
//           apiKeyLast4: maskKey(amazon.apiKey),
//         },
//         '[DEBUG] Outbound RapidAPI request'
//       );
//     }
//
//     // Make API request with proper headers
//     const response = await httpClient.get(url, {
//       headers: {
//         'x-rapidapi-key': amazon.apiKey,
//         'x-rapidapi-host': amazon.host,
//       },
//     });
//     const rawData = await parseResponse(response);
//
//     // Debug logging for error responses (MARKET_DEBUG=true)
//     if (response.status >= 400 && config.features.marketDebug) {
//       const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
//
//       let hint = 'Check API status and request parameters';
//       if (response.status === 403) {
//         hint =
//           '403 often indicates: wrong key, key tied to different RapidAPI app, missing subscription to this API/plan, or host/header mismatch.';
//       } else if (response.status === 404) {
//         hint = 'Wrong path — check AMAZON_SEARCH_PATH env';
//       }
//
//       logger.error(
//         {
//           provider: 'amazon',
//           status: response.status,
//           responseTopLevelKeys: responseKeys,
//           hint: hint,
//         },
//         '[DEBUG] RapidAPI error response'
//       );
//     }
//
//     // Legacy 403 debugging (keep for backward compatibility)
//     if (response.status === 403) {
//       console.log(`[AMAZON] 403 Forbidden - RapidAPI subscription issue`);
//       console.log(`[AMAZON] Host: ${amazon.host}`);
//       console.log(`[AMAZON] BaseURL: ${amazon.baseUrl}`);
//       console.log(`[AMAZON] API Key Last 4: ${maskKey(amazon.apiKey)}`);
//       console.log(
//         `[AMAZON] Hint: RapidAPI 403 – likely wrong app/key or not subscribed to this product/plan`
//       );
//     }
//
//     // Debug logging for response analysis (MARKET_DEBUG=true)
//     if (config.features.marketDebug) {
//       const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
//       logger.info(
//         {
//           service: 'amazon',
//           debugMode: true,
//           response: {
//             status: response.status,
//             isArray: Array.isArray(rawData),
//             topLevelKeys: responseKeys,
//             hasData: Boolean(rawData && rawData.data),
//             hasProducts: Boolean(rawData && rawData.products),
//             hasResults: Boolean(rawData && rawData.results),
//             dataType: Array.isArray(rawData?.data)
//               ? `data[${rawData.data.length}]`
//               : Array.isArray(rawData?.products)
//                 ? `products[${rawData.products.length}]`
//                 : Array.isArray(rawData?.results)
//                   ? `results[${rawData.results.length}]`
//                   : 'unknown',
//           },
//         },
//         'amazon-service:debug:response'
//       );
//     }
//
//     // Extract items array from response (Amazon Real-Time Data API format)
//     let items = [];
//     let extractionPath = 'none';
//     if (Array.isArray(rawData)) {
//       items = rawData;
//       extractionPath = 'root_array';
//     } else if (rawData && rawData.data && Array.isArray(rawData.data.products)) {
//       items = rawData.data.products;
//       extractionPath = 'data.products';
//     } else if (rawData && Array.isArray(rawData.products)) {
//       items = rawData.products;
//       extractionPath = 'products';
//     } else if (rawData && Array.isArray(rawData.data)) {
//       items = rawData.data;
//       extractionPath = 'data';
//     } else if (rawData && Array.isArray(rawData.results)) {
//       items = rawData.results;
//       extractionPath = 'results';
//     }
//
//     // Add URL and raw count logging
//     console.log(`[AMAZON] URL: ${amazon.baseUrl}${url}`);
//     console.log(`[AMAZON] Raw count: ${items.length} (path: ${extractionPath})`);
//     if (items.length > 0) {
//       const firstItem = items[0];
//       const title = firstItem.product_title || firstItem.title || 'No title';
//       const asin = firstItem.asin || firstItem.id || 'No ASIN';
//       console.log(`[AMAZON] First item: "${title}" (ASIN: ${asin})`);
//     }
//
//     // Debug logging for extraction results (MARKET_DEBUG=true)
//     if (config.features.marketDebug) {
//       logger.info(
//         {
//           service: 'amazon',
//           debugMode: true,
//           extraction: {
//             path: extractionPath,
//             itemCount: items.length,
//             firstItemTitle:
//               items[0]?.title || items[0]?.product_title || items[0]?.name || 'no_title_field',
//             sampleFields: items[0] ? Object.keys(items[0]).slice(0, 5) : [],
//           },
//         },
//         'amazon-service:debug:extraction'
//       );
//     }
//
//     // Apply deduplication
//     const { items: dedupedItems, duplicatesRemoved } = deduplicateItems(items);
//
//     // Debug logging for deduplication (MARKET_DEBUG=true)
//     if (config.features.marketDebug) {
//       logger.info(
//         {
//           service: 'amazon',
//           debugMode: true,
//           deduplication: {
//             originalCount: items.length,
//             finalCount: dedupedItems.length,
//             duplicatesRemoved: duplicatesRemoved,
//           },
//         },
//         'amazon-service:debug:deduplication'
//       );
//     }
//
//     // Fallback query if no results and page=1
//     let fallbackUsed = false;
//     let finalItems = dedupedItems;
//     let finalDuplicatesRemoved = duplicatesRemoved;
//
//     if (dedupedItems.length === 0 && page === 1) {
//       const fallbackQuery = createFallbackQuery(cleanSearch);
//
//       if (fallbackQuery !== cleanSearch) {
//         // Debug logging for fallback attempt (MARKET_DEBUG=true)
//         if (config.features.marketDebug) {
//           logger.info(
//             {
//               service: 'amazon',
//               debugMode: true,
//               fallback: {
//                 originalQuery: cleanSearch.replace(/[^\x20-\x7E]/g, '?'),
//                 fallbackQuery: fallbackQuery.replace(/[^\x20-\x7E]/g, '?'),
//                 reason: 'zero_results_page1',
//               },
//             },
//             'amazon-service:debug:fallback-attempt'
//           );
//         }
//
//         try {
//           // Build fallback query parameters
//           const fallbackParams = new URLSearchParams({
//             query: fallbackQuery,
//             page: String(page),
//             country: country,
//             sort_by: 'RELEVANCE',
//             product_condition: 'ALL',
//           });
//
//           const fallbackUrl = `/search?${fallbackParams.toString()}`;
//           const fallbackResponse = await httpClient.get(fallbackUrl);
//           const fallbackRawData = await parseResponse(fallbackResponse);
//
//           // Extract items from fallback response
//           let fallbackItems = [];
//           if (Array.isArray(fallbackRawData)) {
//             fallbackItems = fallbackRawData;
//           } else if (fallbackRawData && Array.isArray(fallbackRawData.data)) {
//             fallbackItems = fallbackRawData.data;
//           } else if (fallbackRawData && Array.isArray(fallbackRawData.products)) {
//             fallbackItems = fallbackRawData.products;
//           } else if (fallbackRawData && Array.isArray(fallbackRawData.results)) {
//             fallbackItems = fallbackRawData.results;
//           }
//
//           // Deduplicate fallback results
//           const { items: fallbackDedupedItems, duplicatesRemoved: fallbackDuplicatesRemoved } =
//             deduplicateItems(fallbackItems);
//
//           if (fallbackDedupedItems.length > 0) {
//             finalItems = fallbackDedupedItems;
//             finalDuplicatesRemoved = fallbackDuplicatesRemoved;
//             fallbackUsed = true;
//           }
//
//           // Debug logging for fallback results (MARKET_DEBUG=true)
//           if (config.features.marketDebug) {
//             logger.info(
//               {
//                 service: 'amazon',
//                 debugMode: true,
//                 fallback: {
//                   success: fallbackDedupedItems.length > 0,
//                   itemCount: fallbackDedupedItems.length,
//                   duplicatesRemoved: fallbackDuplicatesRemoved,
//                 },
//               },
//               'amazon-service:debug:fallback-result'
//             );
//           }
//         } catch (fallbackError) {
//           // Log fallback failure but continue with original results
//           logger.warn(
//             {
//               service: 'amazon',
//               fallbackError: fallbackError.message,
//             },
//             'amazon-service:fallback-failed'
//           );
//         }
//       }
//     }
//
//     const telemetry = createTelemetry({ cleanSearch, oemNumbers, country, page }, startTime);
//
//     logger.info(
//       {
//         status: response.status,
//         itemsFound: finalItems.length,
//         duplicatesRemoved: finalDuplicatesRemoved,
//         fallbackUsed: fallbackUsed,
//         ...telemetry,
//       },
//       'amazon-service:search:success'
//     );
//
//     return {
//       status: response.status,
//       raw: rawData,
//       items: finalItems,
//       telemetry: {
//         ...telemetry,
//         duplicatesRemoved: finalDuplicatesRemoved,
//         fallbackUsed: fallbackUsed,
//       },
//     };
//   } catch (error) {
//     const telemetry = createTelemetry({ cleanSearch, oemNumbers, country, page }, startTime);
//
//     logger.error(
//       {
//         error: error.message,
//         code: error.code,
//         ...telemetry,
//       },
//       'amazon-service:search:error'
//     );
//
//     // Map different error types to AppError
//     if (error.code === 'CIRCUIT_BREAKER_OPEN') {
//       throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon API circuit breaker is open', {
//         service: 'amazon',
//         reason: 'circuit_breaker_open',
//       });
//     }
//
//     if (error.message.includes('timeout')) {
//       throw new AppError('UPSTREAM_ERROR', 503, 'Amazon API request timeout', {
//         service: 'amazon',
//         reason: 'timeout',
//       });
//     }
//
//     if (error.status >= 400 && error.status < 500) {
//       throw new AppError('BAD_REQUEST', 400, 'Invalid request to Amazon API', {
//         service: 'amazon',
//         status: error.status,
//         reason: 'client_error',
//       });
//     }
//
//     if (error.status >= 500) {
//       throw new AppError('UPSTREAM_ERROR', 500, 'Amazon API server error', {
//         service: 'amazon',
//         status: error.status,
//         reason: 'server_error',
//       });
//     }
//
//     // Generic network/unknown errors
//     throw new AppError('UPSTREAM_ERROR', 503, 'Amazon API request failed', {
//       service: 'amazon',
//       reason: 'network_error',
//       message: error.message,
//     });
//   }
// }
//
// /**
//  * Get Amazon product details via RapidAPI
//  * @param {Object} params - Detail parameters
//  * @param {string} params.asin - Amazon product identifier (required)
//  * @param {string} [params.country='US'] - Country code
//  * @returns {Promise<{status: number, raw: Object, item: Object, telemetry: Object}>}
//  */
// async function details({ asin, country = 'US' }) {
//   // TODO: Confirm if details endpoint is actively used before implementing
//   // Implementation would be similar to search() but for /product-details endpoint
//
//   logger.warn({ asin, country }, 'amazon-service:details:not-implemented');
//
//   throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon details endpoint not yet implemented', {
//     service: 'amazon',
//     endpoint: 'details',
//     reason: 'not_implemented',
//   });
// }
//
// /**
//  * Health check Amazon API connectivity
//  * @returns {Promise<{status: string, latency: number}>}
//  */
// async function health() {
//   const startTime = Date.now();
//
//   if (!config.amazon.enabled) {
//     return {
//       status: 'disabled',
//       latency: 0,
//       message: 'Amazon API is disabled via configuration',
//     };
//   }
//
//   try {
//     // Make minimal test request using configurable parameters
//     const testParams = new URLSearchParams();
//     testParams.set(amazon.queryParam, 'test');
//     testParams.set(amazon.pageParam, '1');
//     testParams.set(amazon.countryParam, 'US');
//
//     const response = await httpClient.get(`${amazon.searchPath}?${testParams.toString()}`);
//     const latency = Date.now() - startTime;
//
//     const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';
//
//     logger.info(
//       {
//         status,
//         latency,
//         httpStatus: response.status,
//       },
//       'amazon-service:health:check'
//     );
//
//     return {
//       status,
//       latency,
//       httpStatus: response.status,
//     };
//   } catch (error) {
//     const latency = Date.now() - startTime;
//
//     logger.error(
//       {
//         error: error.message,
//         latency,
//       },
//       'amazon-service:health:error'
//     );
//
//     return {
//       status: 'error',
//       latency,
//       error: error.message,
//     };
//   }
// }
//
// export { search, details, health };

// =============================
// NEW IMPLEMENTATION WILL BE ADDED HERE
// Phase 3 will add Rainforest API integration
// =============================

// Temporary stub exports to maintain compatibility during migration
import { AppError } from '../errors/AppError.js';

async function search() {
  throw new AppError(
    'SERVICE_UNAVAILABLE', 
    503, 
    'Amazon service temporarily disabled during API migration', 
    { service: 'amazon', phase: 'migration_in_progress' }
  );
}

async function details() {
  throw new AppError(
    'SERVICE_UNAVAILABLE', 
    503, 
    'Amazon service temporarily disabled during API migration', 
    { service: 'amazon', phase: 'migration_in_progress' }
  );
}

async function health() {
  return {
    status: 'migration_in_progress',
    message: 'Amazon service temporarily disabled during API migration to Rainforest API',
  };
}

export { search, details, health };
