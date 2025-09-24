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
    // Create dedup key based on available fields
    const url = item.link || item.product_url || item.url;
    const productId = item.asin || item.product_id || item.id;
    const title = item.title || item.product_title || item.name || '';
    const price = item.price || item.product_price || item.current_price;
    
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
    
    // Debug logging for Amazon API diagnosis (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const normalizedQuery = searchClean.replace(/[^\x20-\x7E]/g, '?').trim(); // ASCII only, sanitized
      logger.info({
        service: 'amazon',
        debugMode: true,
        env: {
          hasApiKey: Boolean(amazonConfig.apiKey),
          keyMask: amazonConfig.apiKey ? `***${amazonConfig.apiKey.slice(-4)}` : 'MISSING',
          baseURL: amazonConfig.baseURL,
          host: amazonConfig.host
        },
        upstream: {
          method: 'GET',
          fullUrl: `${amazonConfig.baseURL}${url}`,
          path: url,
          headers: {
            'x-rapidapi-key': '***MASKED***',
            'x-rapidapi-host': amazonConfig.host
          }
        },
        params: {
          query: normalizedQuery,
          page: String(page),
          country: country,
          sort_by: 'RELEVANCE',
          product_condition: 'ALL'
        },
        queryNormalization: {
          originalLength: searchClean.length,
          normalizedLength: normalizedQuery.length,
          hasNonAscii: searchClean !== normalizedQuery
        }
      }, 'amazon-service:debug:upstream-request');
    }
    
    logger.debug({
      searchCleanLength: searchClean.length,
      country,
      page,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0
    }, 'amazon-service:search:start');

    // Make API request
    const response = await httpClient.get(url);
    const rawData = await parseResponse(response);
    
    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];
      logger.info({
        service: 'amazon',
        debugMode: true,
        response: {
          status: response.status,
          isArray: Array.isArray(rawData),
          topLevelKeys: responseKeys,
          hasData: Boolean(rawData && rawData.data),
          hasProducts: Boolean(rawData && rawData.products), 
          hasResults: Boolean(rawData && rawData.results),
          dataType: Array.isArray(rawData?.data) ? `data[${rawData.data.length}]` : 
                   Array.isArray(rawData?.products) ? `products[${rawData.products.length}]` :
                   Array.isArray(rawData?.results) ? `results[${rawData.results.length}]` : 'unknown'
        }
      }, 'amazon-service:debug:response');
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
    } else if (rawData && Array.isArray(rawData.products)) {
      items = rawData.products;
      extractionPath = 'products';
    } else if (rawData && Array.isArray(rawData.results)) {
      items = rawData.results;
      extractionPath = 'results';
    }

    // Debug logging for extraction results (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      logger.info({
        service: 'amazon',
        debugMode: true,
        extraction: {
          path: extractionPath,
          itemCount: items.length,
          firstItemTitle: items[0]?.title || items[0]?.product_title || items[0]?.name || 'no_title_field',
          sampleFields: items[0] ? Object.keys(items[0]).slice(0, 5) : []
        }
      }, 'amazon-service:debug:extraction');
    }

    // Apply deduplication
    const { items: dedupedItems, duplicatesRemoved } = deduplicateItems(items);

    // Debug logging for deduplication (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      logger.info({
        service: 'amazon',
        debugMode: true,
        deduplication: {
          originalCount: items.length,
          finalCount: dedupedItems.length,
          duplicatesRemoved: duplicatesRemoved
        }
      }, 'amazon-service:debug:deduplication');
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
            service: 'amazon',
            debugMode: true,
            fallback: {
              originalQuery: searchClean.replace(/[^\x20-\x7E]/g, '?'),
              fallbackQuery: fallbackQuery.replace(/[^\x20-\x7E]/g, '?'),
              reason: 'zero_results_page1'
            }
          }, 'amazon-service:debug:fallback-attempt');
        }
        
        try {
          // Build fallback query parameters
          const fallbackParams = new URLSearchParams({
            query: fallbackQuery,
            page: String(page),
            country: country,
            sort_by: 'RELEVANCE',
            product_condition: 'ALL'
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
          } else if (fallbackRawData && Array.isArray(fallbackRawData.products)) {
            fallbackItems = fallbackRawData.products;
          } else if (fallbackRawData && Array.isArray(fallbackRawData.results)) {
            fallbackItems = fallbackRawData.results;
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
              service: 'amazon',
              debugMode: true,
              fallback: {
                success: fallbackDedupedItems.length > 0,
                itemCount: fallbackDedupedItems.length,
                duplicatesRemoved: fallbackDuplicatesRemoved
              }
            }, 'amazon-service:debug:fallback-result');
          }
          
        } catch (fallbackError) {
          // Log fallback failure but continue with original results
          logger.warn({
            service: 'amazon',
            fallbackError: fallbackError.message
          }, 'amazon-service:fallback-failed');
        }
      }
    }

    const telemetry = createTelemetry({ searchClean, oemNumbers, country, page }, startTime);
    
    logger.info({
      status: response.status,
      itemsFound: finalItems.length,
      duplicatesRemoved: finalDuplicatesRemoved,
      fallbackUsed: fallbackUsed,
      ...telemetry
    }, 'amazon-service:search:success');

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
