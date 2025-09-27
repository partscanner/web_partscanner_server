/**
 * eBay Service - Updated with configurable paths and primary/fallback pattern
 * IO-only operations to eBay RapidAPI. Uses shared utils/http and utils/circuitBreaker, handles API responses, maps errors to AppError.
 * 
 * Responsibilities:
 * - Perform HTTP requests to eBay RapidAPI with configurable paths/params
 * - Handle primary search with fallback on failure/empty results
 * - Map eBay response format to standardized item structure
 * - Provide proper error handling and telemetry
 * - Support both /ebay_search (primary) and /search_more (fallback) endpoints
 * 
 * Layer: Services (IO execution only)
 * Dependencies: utils/http, utils/circuitBreaker, config/env
 * Used by: Managers (MarketplacesManager)
 * 
 * @module services/EbayService
 */

const { createHttpClient, withRetries, withLogging } = require('../utils/http');
const { withCircuitBreaker } = require('../utils/circuitBreaker');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { ebay, config, maskKey } = require('../config/env');

// One-time configuration logging on service initialization
if (config.features.marketDebug) {
  logger.info({
    provider: 'ebay',
    enabled: ebay.enabled,
    host: ebay.host,
    baseUrl: ebay.baseUrl,
    searchPath: ebay.searchPath,
    fallbackPath: ebay.fallbackPath,
    apiKeyLast4: maskKey(ebay.apiKey),
    timeoutMs: ebay.timeoutMs,
    retries: ebay.retries
  }, '[EBAY] Service initialized with configuration');
}

// Create HTTP client with circuit breaker
const baseClient = createHttpClient({
  timeoutMs: ebay.timeoutMs,
  baseURL: ebay.baseUrl,
  headers: {
    'x-rapidapi-key': ebay.apiKey,
    'x-rapidapi-host': ebay.host,
    'Accept': 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  }
});

const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: ebay.retries,
      baseDelayMs: 200, // Default base delay
      factor: 2
    }),
    {
      logHeaders: false,
      redactHeaders: ['x-rapidapi-key', 'authorization']
    }
  ),
  ebay.host // Circuit breaker keyed by hostname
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
    timestamp: new Date().toISOString()
  };
}

/**
 * Search eBay marketplace with primary/fallback pattern
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Validated search terms
 * @param {string[]} params.oemNumbers - Optional OEM numbers for context
 * @param {string} params.country - Country code (US, UK, CA, DE)
 * @param {number} params.page - Page number (1-5)
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ cleanSearch, oemNumbers, country = 'US', page = 1 }) {
  const startTime = Date.now();
  
  // Check if service is enabled
  if (!ebay.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay API is disabled', { 
      service: 'ebay',
      reason: 'disabled_by_config_or_missing_api_key'
    });
  }

  try {
    // Normalize cleanSearch to English-only ASCII
    const normalizedCleanSearch = cleanSearch
      .replace(/[^\x20-\x7E]/g, ' ') // Replace non-ASCII with spaces
      .replace(/\s+/g, ' ') // Collapse whitespace
      .trim();
    
    if (!normalizedCleanSearch) {
      throw new AppError('VALIDATION_ERROR', 400, 'cleanSearch cannot be empty after normalization');
    }

    logger.debug({
      service: 'ebay',
      cleanSearchLength: normalizedCleanSearch.length,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      country,
      page
    }, 'ebay-service:search:start');

    // Try primary search first
    const primaryResult = await performEbayPrimarySearch({
      cleanSearch: normalizedCleanSearch,
      country,
      page,
      startTime
    });

    // If primary search succeeds and has results, return it
    if (primaryResult.success && primaryResult.items.length > 0) {
      logger.info({
        primarySuccess: true,
        itemCount: primaryResult.items.length,
        fallbackUsed: false
      }, 'ebay-service:search:primary-success');
      
      return primaryResult.result;
    }

    // Primary failed or empty - try fallback
    logger.info({
      primarySuccess: primaryResult.success,
      primaryItemCount: primaryResult.items.length,
      fallbackAttempt: true,
      primaryError: primaryResult.error || null
    }, 'ebay-service:search:fallback-attempt');

    const fallbackResult = await performEbayFallbackSearch({
      cleanSearch: normalizedCleanSearch,
      country,
      page,
      startTime
    });

    return fallbackResult;

  } catch (error) {
    const telemetry = createTelemetry({ cleanSearch: cleanSearch, oemNumbers, country, page }, startTime);
    
    logger.error({
      error: error.message,
      code: error.code,
      telemetry
    }, 'ebay-service:search:error');

    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError('UPSTREAM_ERROR', 502, `eBay search failed: ${error.message}`, {
      service: 'ebay',
      cleanSearch: cleanSearch?.substring(0, 50),
      telemetry
    });
  }
}

/**
 * Perform primary eBay search using configurable endpoint
 * @param {Object} params - Search parameters
 * @returns {Promise<Object>} Search result with success flag
 */
async function performEbayPrimarySearch(params) {
  const { cleanSearch, country, page, startTime } = params;
  
  try {
    // Build primary search query parameters using configurable names
    const queryParams = new URLSearchParams();
    queryParams.set(ebay.searchQueryParam, cleanSearch);
    queryParams.set(ebay.searchLimitParam, '50');

    const url = `${ebay.searchPath}?${queryParams.toString()}`;

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${ebay.baseUrl}${url}`;
      logger.info({
        provider: 'ebay',
        searchType: 'primary',
        method: 'GET',
        fullUrl: fullUrl,
        'x-rapidapi-host': ebay.host,
        apiKeyLast4: maskKey(ebay.apiKey),
        params: { [ebay.searchQueryParam]: cleanSearch, [ebay.searchLimitParam]: '50' }
      }, '[DEBUG] Outbound RapidAPI request');
    }

    // Make HTTP request using shared HTTP client + circuit breaker
    const response = await httpClient.get(url);
    
    // Parse response and extract items array with fallback field mapping
    const raw = response.data || response;
    
    // Debug logging for error responses (MARKET_DEBUG=true)
    if (response.status >= 400 && config.features.marketDebug) {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      
      let hint = "Check API status and request parameters";
      if (response.status === 403) {
        hint = "403 often indicates: wrong key, key tied to different RapidAPI app, missing subscription to this API/plan, or host/header mismatch.";
      } else if (response.status === 404) {
        hint = "Wrong path — check EBAY_SEARCH_PATH env";
      }
      
      logger.error({
        provider: 'ebay',
        searchType: 'primary',
        status: response.status,
        responseTopLevelKeys: responseKeys,
        hint: hint
      }, '[DEBUG] RapidAPI error response');
    }
    
    const items = extractItemsFromEbayResponse(raw);
    
    // Add URL and raw count logging for primary search
    console.log(`[EBAY-PRIMARY] URL: ${ebay.baseUrl}${url}`);
    console.log(`[EBAY-PRIMARY] Raw count: ${items.length}`);
    if (items.length > 0) {
      const firstItem = items[0];
      const title = firstItem.title || 'No title';
      const itemId = firstItem.itemId || firstItem.id || 'No ID';
      console.log(`[EBAY-PRIMARY] First item: "${title}" (ID: ${itemId})`);
    }
    
    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      logger.info({
        service: 'ebay',
        searchType: 'primary',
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
                   Array.isArray(raw?.items) ? `items[${raw.items.length}]` : 'unknown',
          extractedItems: items.length
        }
      }, 'ebay-service:debug:primary-response');
    }

    const telemetry = createTelemetry({ cleanSearch: cleanSearch, country, page }, startTime);
    
    return {
      success: response.status >= 200 && response.status < 400,
      items,
      result: {
        status: response.status,
        raw,
        items,
        telemetry: { ...telemetry, searchType: 'primary' }
      },
      error: response.status >= 400 ? `HTTP ${response.status}` : null
    };

  } catch (error) {
    logger.warn({
      searchType: 'primary',
      error: error.message,
      cleanSearch: cleanSearch?.substring(0, 50)
    }, 'ebay-service:primary-search:error');
    
    return {
      success: false,
      items: [],
      result: null,
      error: error.message
    };
  }
}

/**
 * Perform fallback eBay search using alternative endpoint
 * @param {Object} params - Search parameters
 * @returns {Promise<Object>} Search result
 */
async function performEbayFallbackSearch(params) {
  const { cleanSearch, country, page, startTime } = params;
  
  try {
    // Build fallback search query parameters using configurable names
    const queryParams = new URLSearchParams();
    queryParams.set(ebay.fallbackQueryParam, cleanSearch);
    queryParams.set(ebay.fallbackTldParam, ebay.fallbackTldDefault);

    const url = `${ebay.fallbackPath}?${queryParams.toString()}`;

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${ebay.baseUrl}${url}`;
      logger.info({
        provider: 'ebay',
        searchType: 'fallback',
        method: 'GET',
        fullUrl: fullUrl,
        'x-rapidapi-host': ebay.host,
        apiKeyLast4: maskKey(ebay.apiKey),
        params: { [ebay.fallbackQueryParam]: cleanSearch, [ebay.fallbackTldParam]: ebay.fallbackTldDefault }
      }, '[DEBUG] Outbound RapidAPI request');
    }

    // Make HTTP request using shared HTTP client + circuit breaker
    const response = await httpClient.get(url);
    
    // Parse response and extract items array with fallback field mapping
    const raw = response.data || response;
    
    // Debug logging for error responses (MARKET_DEBUG=true)
    if (response.status >= 400 && config.features.marketDebug) {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      
      let hint = "Check API status and request parameters";
      if (response.status === 403) {
        hint = "403 often indicates: wrong key, key tied to different RapidAPI app, missing subscription to this API/plan, or host/header mismatch.";
      } else if (response.status === 404) {
        hint = "Wrong path — check EBAY_FALLBACK_PATH env";
      }
      
      logger.error({
        provider: 'ebay',
        searchType: 'fallback',
        status: response.status,
        responseTopLevelKeys: responseKeys,
        hint: hint
      }, '[DEBUG] RapidAPI error response');
    }
    
    const items = extractItemsFromEbayResponse(raw);
    
    // Add URL and raw count logging for fallback search
    console.log(`[EBAY-FALLBACK] URL: ${ebay.baseUrl}${url}`);
    console.log(`[EBAY-FALLBACK] Raw count: ${items.length}`);
    if (items.length > 0) {
      const firstItem = items[0];
      const title = firstItem.title || 'No title';
      const itemId = firstItem.itemId || firstItem.id || 'No ID';
      console.log(`[EBAY-FALLBACK] First item: "${title}" (ID: ${itemId})`);
    }
    
    // Debug logging for response analysis (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const responseKeys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
      logger.info({
        service: 'ebay',
        searchType: 'fallback',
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
                   Array.isArray(raw?.items) ? `items[${raw.items.length}]` : 'unknown',
          extractedItems: items.length
        }
      }, 'ebay-service:debug:fallback-response');
    }

    const telemetry = createTelemetry({ cleanSearch: cleanSearch, country, page }, startTime);
    
    logger.info({
      searchType: 'fallback',
      itemCount: items.length,
      status: response.status
    }, 'ebay-service:search:fallback-complete');

    return {
      status: response.status,
      raw,
      items,
      telemetry: { ...telemetry, searchType: 'fallback' }
    };

  } catch (error) {
    const telemetry = createTelemetry({ cleanSearch: cleanSearch, country, page }, startTime);
    
    logger.error({
      searchType: 'fallback',
      error: error.message,
      telemetry
    }, 'ebay-service:fallback-search:error');

    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError('UPSTREAM_ERROR', 502, `eBay fallback search failed: ${error.message}`, {
      service: 'ebay',
      cleanSearch: cleanSearch?.substring(0, 50),
      telemetry
    });
  }
}

/**
 * Extract items array from eBay API response with multiple fallback strategies
 * @param {Object} data - Raw eBay API response
 * @returns {Array} Extracted and normalized items
 */
function extractItemsFromEbayResponse(data) {
  let items = [];
  let extractionPath = 'none';

  // Try multiple response structure patterns (eBay Real-Time Data API)
  if (Array.isArray(data)) {
    items = data;
    extractionPath = 'root_array';
  } else if (data && Array.isArray(data.itemSummaries)) {
    items = data.itemSummaries;
    extractionPath = 'itemSummaries';
  } else if (data && Array.isArray(data.items)) {
    items = data.items;
    extractionPath = 'items_array';
  } else if (data && Array.isArray(data.data)) {
    items = data.data;
    extractionPath = 'data_array';
  } else if (data && Array.isArray(data.results)) {
    items = data.results;
    extractionPath = 'results_array';  
  } else if (data && Array.isArray(data.products)) {
    items = data.products;
    extractionPath = 'products_array';
  } else {
    logger.warn({
      availableKeys: data && typeof data === 'object' ? Object.keys(data) : [],
      dataType: typeof data
    }, 'ebay-service:extract:no-items-array-found');
  }

  // Normalize items to standard format
  const normalizedItems = items.map(item => ({
    title: item.title || item.name || 'No title',
    price: item.price || item.current_price || item.sale_price || null,
    link: item.link || item.url || item.item_url || null,
    imageUrl: item.image || item.image_url || item.thumbnail || null,
    source: 'ebay',
    extractionPath
  }));

  return normalizedItems;
}

/**
 * Get eBay product details by item ID
 * @param {Object} params - Details parameters
 * @param {string} params.itemId - eBay item ID
 * @param {string} params.country - Country code (US, UK, CA, DE)
 * @returns {Promise<Object>} Standardized service response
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
        baseURL: ebay.baseUrl,
        host: ebay.host,
        timestamp: new Date().toISOString()
      }
    };

  } catch (error) {
    const latencyMs = Date.now() - startTime;
    
    logger.error({
      error: error.message,
      latencyMs
    }, 'ebay-service:health:error');

    return {
      status: 'unhealthy',
      latencyMs: latencyMs,
      error: error.message,
      details: {
        service: 'ebay',
        baseURL: ebay.baseUrl,
        host: ebay.host,
        timestamp: new Date().toISOString()
      }
    };
  }
}

module.exports = {
  search,
  details,
  health
};
