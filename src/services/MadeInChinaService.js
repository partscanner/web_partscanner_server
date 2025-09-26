/**
 * IO-only to Made-in-China RapidAPI. Receives { searchClean, oemNumbers?, country?, page? }. Uses shared http + circuitBreaker. No ranking/policy.
 * 
 * Responsibilities:
 * - Single purpose: perform IO to Made-in-China RapidAPI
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
 * @module services/MadeInChinaService
 */

const { createHttpClient, withRetries, withLogging } = require('../utils/http');
const { withCircuitBreaker } = require('../utils/circuitBreaker');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const madeinchinaConfig = require('../config/madeinchina.config');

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
  timeoutMs: madeinchinaConfig.timeoutMs,
  baseURL: madeinchinaConfig.baseURL,
  headers: {
    'x-rapidapi-key': madeinchinaConfig.apiKey,
    'x-rapidapi-host': madeinchinaConfig.host,
    'Accept': 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  }
});

// Wrap with retry logic and circuit breaker
const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: madeinchinaConfig.retries,
      baseDelayMs: madeinchinaConfig.baseDelayMs,
      factor: 2
    }),
    { 
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization'] 
    }
  ),
  madeinchinaConfig.host // Circuit breaker keyed by hostname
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
 * @param {string} params.searchClean - Clean search query (required)
 * @param {string[]} [params.oemNumbers] - OEM part numbers for context
 * @param {string} [params.country='US'] - Country code
 * @param {number} [params.page=1] - Page number (1-5 limit)
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ searchClean, oemNumbers, country = 'US', page = 1 }) {
  const startTime = Date.now();
  
  // Check if service is enabled
  if (!madeinchinaConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Made-in-China API is disabled', { 
      service: 'madeinchina',
      reason: 'MARKET_MADE_IN_CHINA_ENABLED=false'
    });
  }

  try {
    // Build query parameters for Made-in-China API
    const queryParams = new URLSearchParams({
      q: searchClean,
      page: String(page),
      country: country.toLowerCase(),
      sort: 'relevance',
      category: 'auto'
    });

    const url = `/search?${queryParams.toString()}`;
    
    // Debug logging for Made-in-China API diagnosis (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const normalizedQuery = searchClean.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
      logger.info({
        service: 'madeinchina',
        debugMode: true,
        env: {
          hasApiKey: Boolean(madeinchinaConfig.apiKey),
          keyMask: madeinchinaConfig.apiKey ? `***${madeinchinaConfig.apiKey.slice(-4)}` : 'MISSING',
          baseURL: madeinchinaConfig.baseURL,
          host: madeinchinaConfig.host
        },
        upstream: {
          method: 'GET',
          fullUrl: `${madeinchinaConfig.baseURL}${url}`,
          path: url,
          headers: {
            'x-rapidapi-key': '***MASKED***',
            'x-rapidapi-host': madeinchinaConfig.host
          }
        },
        params: {
          q: normalizedQuery,
          page: String(page),
          country: country.toLowerCase(),
          sort: 'relevance',
          category: 'auto'
        },
        queryNormalization: {
          originalLength: searchClean.length,
          normalizedLength: normalizedQuery.length,
          hasNonAscii: searchClean !== normalizedQuery
        }
      }, 'madeinchina-service:debug:upstream-request');
    }
    
    logger.debug({
      searchCleanLength: searchClean.length,
      country,
      page,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0
    }, 'madeinchina-service:search:start');

    // Make API request
    const response = await httpClient.get(url);
    const rawData = await parseResponse(response);
    
    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
      logger.info({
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
          dataType: Array.isArray(rawData?.data) ? `data[${rawData.data.length}]` : 
                   Array.isArray(rawData?.results) ? `results[${rawData.results.length}]` :
                   Array.isArray(rawData?.items) ? `items[${rawData.items.length}]` :
                   Array.isArray(rawData?.products) ? `products[${rawData.products.length}]` : 'unknown'
        }
      }, 'madeinchina-service:debug:response');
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
    if (process.env.MARKET_DEBUG === 'true') {
      logger.info({
        service: 'madeinchina',
        debugMode: true,
        extraction: {
          path: extractionPath,
          itemCount: items.length,
          firstItemTitle: items[0]?.title || items[0]?.product_title || items[0]?.name || 'no_title_field',
          sampleFields: items[0] ? Object.keys(items[0]).slice(0, 5) : [],
          firstItemUrl: items[0]?.product_url || items[0]?.detail_url || items[0]?.link || items[0]?.url || 'no_url_field'
        }
      }, 'madeinchina-service:debug:extraction');
    }

    // Apply deduplication
    const { items: dedupedItems, duplicatesRemoved } = deduplicateItems(items);

    // Debug logging for deduplication (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      logger.info({
        service: 'madeinchina',
        debugMode: true,
        deduplication: {
          originalCount: items.length,
          finalCount: dedupedItems.length,
          duplicatesRemoved: duplicatesRemoved,
          firstTwoUrls: dedupedItems.slice(0, 2).map(item => 
            item.product_url || item.detail_url || item.link || item.url || 'no_url'
          )
        }
      }, 'madeinchina-service:debug:deduplication');
    }

    // Fallback query if no results and page=1
    let fallbackUsed = false;
    let finalItems = dedupedItems;
    let finalDuplicatesRemoved = duplicatesRemoved;
    
    if (dedupedItems.length === 0 && page === 1) {
      const fallbackQuery = createFallbackQuery(searchClean);
      
      if (fallbackQuery !== searchClean) {
        // Debug logging for fallback attempt (MARKET_DEBUG=true)
        if (process.env.MARKET_DEBUG === 'true') {
          logger.info({
            service: 'madeinchina',
            debugMode: true,
            fallback: {
              originalQuery: searchClean.replace(/[^\x20-\x7E]/g, '?'),
              fallbackQuery: fallbackQuery.replace(/[^\x20-\x7E]/g, '?'),
              reason: 'zero_results_page1'
            }
          }, 'madeinchina-service:debug:fallback-attempt');
        }
        
        try {
          // Build fallback query parameters
          const fallbackParams = new URLSearchParams({
            q: fallbackQuery,
            page: String(page),
            country: country.toLowerCase(),
            sort: 'relevance',
            category: 'auto'
          });
          
          const fallbackUrl = `/search?${fallbackParams.toString()}`;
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
          const { items: fallbackDedupedItems, duplicatesRemoved: fallbackDuplicatesRemoved } = deduplicateItems(fallbackItems);
          
          if (fallbackDedupedItems.length > 0) {
            finalItems = fallbackDedupedItems;
            finalDuplicatesRemoved = fallbackDuplicatesRemoved;
            fallbackUsed = true;
          }
          
          // Debug logging for fallback results (MARKET_DEBUG=true)
          if (process.env.MARKET_DEBUG === 'true') {
            logger.info({
              service: 'madeinchina',
              debugMode: true,
              fallback: {
                success: fallbackDedupedItems.length > 0,
                itemCount: fallbackDedupedItems.length,
                duplicatesRemoved: fallbackDuplicatesRemoved
              }
            }, 'madeinchina-service:debug:fallback-result');
          }
          
        } catch (fallbackError) {
          // Log fallback failure but continue with original results
          logger.warn({
            service: 'madeinchina',
            fallbackError: fallbackError.message
          }, 'madeinchina-service:fallback-failed');
        }
      }
    }

    const telemetry = createTelemetry({ searchClean, oemNumbers, country, page }, startTime);
    
    // Debug logging for final results (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      logger.info({
        service: 'madeinchina',
        debugMode: true,
        finalResults: {
          itemCount: finalItems.length,
          fallbackUsed: fallbackUsed,
          duplicatesRemoved: finalDuplicatesRemoved,
          firstTwoUrls: finalItems.slice(0, 2).map(item => 
            item.product_url || item.detail_url || item.link || item.url || 'no_url'
          )
        }
      }, 'madeinchina-service:debug:final-results');
    }
    
    logger.info({
      status: response.status,
      itemsFound: finalItems.length,
      duplicatesRemoved: finalDuplicatesRemoved,
      fallbackUsed: fallbackUsed,
      ...telemetry
    }, 'madeinchina-service:search:success');

    return {
      status: response.status,
      raw: rawData,
      items: finalItems,
      telemetry: {
        ...telemetry,
        duplicatesRemoved: finalDuplicatesRemoved,
        fallbackUsed: fallbackUsed
      }
    };

  } catch (error) {
    const telemetry = createTelemetry({ searchClean, oemNumbers, country, page }, startTime);
    
    logger.error({
      error: error.message,
      code: error.code,
      ...telemetry
    }, 'madeinchina-service:search:error');

    // Map different error types to AppError
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'Made-in-China API circuit breaker is open', {
        service: 'madeinchina',
        reason: 'circuit_breaker_open'
      });
    }
    
    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'Made-in-China API request timeout', {
        service: 'madeinchina',
        reason: 'timeout'
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'Invalid request to Made-in-China API', {
        service: 'madeinchina',
        status: error.status,
        reason: 'client_error'
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'Made-in-China API server error', {
        service: 'madeinchina',
        status: error.status,
        reason: 'server_error'
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'Made-in-China API request failed', {
      service: 'madeinchina',
      reason: 'network_error',
      message: error.message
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
  
  throw new AppError('SERVICE_UNAVAILABLE', 503, 'Made-in-China details endpoint not yet implemented', {
    service: 'madeinchina',
    endpoint: 'details',
    reason: 'not_implemented'
  });
}

/**
 * Health check Made-in-China API connectivity
 * @returns {Promise<{status: string, latency: number}>}
 */
async function health() {
  const startTime = Date.now();
  
  if (!madeinchinaConfig.enabled) {
    return {
      status: 'disabled',
      latency: 0,
      message: 'Made-in-China API is disabled via configuration'
    };
  }

  try {
    // Make minimal test request
    const response = await httpClient.get('/search?q=test&page=1&country=us');
    const latency = Date.now() - startTime;
    
    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';
    
    logger.info({
      status,
      latency,
      httpStatus: response.status
    }, 'madeinchina-service:health:check');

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
    }, 'madeinchina-service:health:error');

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
