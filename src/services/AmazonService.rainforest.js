// =============================
// NEW SERVICE FILE (Rainforest API)
// Created for API migration - Phase 2
// Implemented for production - Phase 3
// Target: Amazon Rainforest API (more reliable than RapidAPI)
// =============================

/**
 * Amazon Service - Rainforest API Integration
 * 
 * Responsibilities:
 * - Perform IO to Amazon Rainforest API
 * - Accept prepared cleanSearch from Controllers/Managers
 * - Return standardized response format matching legacy service contract
 * - Handle localization for Israel (ILS currency, Hebrew support)
 * - Translate product titles to Hebrew
 * 
 * Architecture: Services (IO execution only)
 * Dependencies: utils/http, config/env, GoogleTranslatorService
 * Used by: MarketplacesManager
 * 
 * @module services/AmazonService.rainforest
 */

import https from 'https';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { config, maskKey } from '../config/env.js';
import { convertUSDtoILS } from '../utils/currency.js';
import { translateToHebrew } from '../utils/translation.js';
import { normalizeAmazonProduct } from '../utils/normalizeProduct.js';
import { createTelemetry } from '../utils/telemetry.js';
import { convertCurrency } from '../utils/currency.js';
import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
import { normalizeCondition } from '../utils/price.js';

// Unified timeout configuration: prioritize specific RAINFOREST_TIMEOUT_MS,
// fallback to AMZ_ENRICH_TIMEOUT_MS (for enrichment), then default
const unifiedTimeoutMs = 
  Number(process.env.RAINFOREST_TIMEOUT_MS) || 
  Number(process.env.AMZ_ENRICH_TIMEOUT_MS) || 
  10000; // 10 seconds default (handles slow product detail calls ~5-6s)

// Rainforest API configuration from environment
const rainforestConfig = {
  enabled: config.amazon.enabled, // Use same enable flag as Amazon
  apiKey: process.env.RAINFOREST_API_KEY || '',
  host: process.env.AMAZON_RAPIDAPI_HOST || 'api.rainforestapi.com',  // Configurable host
  baseUrl: process.env.AMAZON_RAPIDAPI_BASE_URL || 'https://api.rainforestapi.com',  // Configurable base URL
  searchPath: process.env.AMAZON_SEARCH_PATH || '/request',  // Configurable search path
  amazonDomain: process.env.AMAZON_DOMAIN || 'amazon.com',
  language: process.env.AMAZON_LANGUAGE || 'en_US',
  deliveryCountry: process.env.AMAZON_DELIVERY_COUNTRY || 'IL',
  currency: process.env.CURRENCY || 'ILS',
  timeoutMs: unifiedTimeoutMs,
  retries: Number(process.env.RAINFOREST_RETRIES) || 2,
  // Phase 6B: Shipping filter
  filterShipIsrael: process.env.FILTER_SHIP_ISRAEL === 'true',
  // Diagnostic: Full raw product inspection (temporary)
  debugShippingAnalysis: process.env.DEBUG_SHIPPING_ANALYSIS === 'true',
  // Rainforest localization parameters
  customerLocation: process.env.RAINFOREST_CUSTOMER_LOCATION || null,  // Always-on Israel localization (e.g., 'il')
  associateId: process.env.RAINFOREST_ASSOCIATE_ID || null,  // Optional Amazon Associates affiliate tag
  // NOTE: customer_zipcode deprecated for Search requests (conflicts with customer_location)
  // Use customer_location instead for country-level localization
};

// Phase 6C: Detect API type (direct Rainforest API vs RapidAPI proxy)
const isDirectAPI = !rainforestConfig.host.includes('rapidapi.com');

/**
 * Retry helper with exponential backoff and jitter
 * Retries on: ECONNABORTED, ETIMEDOUT, 429, 5xx
 * 
 * @param {Function} fn - Async function to retry
 * @param {number} maxAttempts - Maximum number of attempts (default: 2)
 * @param {Object} context - Context for logging (asin, correlationId, etc.)
 * @returns {Promise} Result of successful attempt
 */
async function retryWithBackoff(fn, maxAttempts = 2, context = {}) {
  let lastError;
  
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      
      // Check if error is retryable
      const isTimeout = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
      const isRateLimited = error.response?.status === 429;
      const isServerError = error.response?.status >= 500;
      const isRetryable = isTimeout || isRateLimited || isServerError;
      
      // Log the error
      logger.warn(
        {
          ...context,
          attempt,
          maxAttempts,
          errorName: error.name,
          errorCode: error.code,
          status: error.response?.status,
          isRetryable,
        },
        'rainforest:retry:attempt-failed'
      );
      
      // If not retryable or last attempt, throw
      if (!isRetryable || attempt === maxAttempts) {
        throw error;
      }
      
      // Calculate backoff: attempt * 300ms + jitter(0-200ms)
      const backoffMs = attempt * 300 + Math.random() * 200;
      
      logger.debug(
        { ...context, attempt, backoffMs },
        'rainforest:retry:backing-off'
      );
      
      await new Promise(resolve => setTimeout(resolve, backoffMs));
    }
  }
  
  throw lastError;
}

// One-time startup logging (always show when enabled)
if (rainforestConfig.enabled && rainforestConfig.apiKey) {
  const maskedKey = maskKey(rainforestConfig.apiKey);
  const apiMode = isDirectAPI ? 'Direct API' : 'RapidAPI Proxy';
  console.log(
    `[AMAZON-RAINFOREST] Ready – Mode: ${apiMode} | Host: ${rainforestConfig.host} (timeout: ${rainforestConfig.timeoutMs}ms)`
  );
  console.log(
    `[AMAZON-RAINFOREST] API key: ${maskedKey}`
  );
  console.log(
    `[AMAZON-RAINFOREST] Phase 6B – Israel shipping filter: ${rainforestConfig.filterShipIsrael ? 'ENABLED' : 'DISABLED'}`
  );
  
  // Localization status
  if (rainforestConfig.customerLocation) {
    console.log(
      `[AMAZON-RAINFOREST] 📍 Customer location: ${rainforestConfig.customerLocation} (always-on Israel localization)`
    );
  } else {
    console.log(
      `[AMAZON-RAINFOREST] 📍 Customer location: NOT SET (no RAINFOREST_CUSTOMER_LOCATION defined)`
    );
  }
  
  // Associate ID status
  if (rainforestConfig.associateId) {
    console.log(
      `[AMAZON-RAINFOREST] 🔗 Associate ID: configured (Amazon Associates affiliate tracking enabled)`
    );
  }
  
  if (rainforestConfig.debugShippingAnalysis) {
    console.log('-------------------------------- +++++++++++++++++++++++++++++++++++');
    console.log(
      `[AMAZON-RAINFOREST] 🔍 DIAGNOSTIC MODE – Full raw product inspection ENABLED (DEBUG_SHIPPING_ANALYSIS=true)`
    );
    console.log('-------------------------------- +++++++++++++++++++++++++++++++++++');
  }
}

// Detailed configuration logging (debug mode only)
if (config.features.marketDebug) {
  logger.info(
    {
      provider: 'amazon-rainforest',
      enabled: rainforestConfig.enabled,
      host: rainforestConfig.host,
      baseUrl: rainforestConfig.baseUrl,
      apiKeyLast4: maskKey(rainforestConfig.apiKey),
      amazonDomain: rainforestConfig.amazonDomain,
      language: rainforestConfig.language,
      deliveryCountry: rainforestConfig.deliveryCountry,
      currency: rainforestConfig.currency,
      timeoutMs: rainforestConfig.timeoutMs,
      retries: rainforestConfig.retries,
    },
    '[AMAZON-RAINFOREST] Service initialized with configuration'
  );
}

// Phase 6: Currency conversion and translation moved to utility modules
// - convertUSDtoILS from '../utils/currency.js'
// - translateToHebrew from '../utils/translation.js'

/**
 * Phase 6B: Detect if product ships to Israel based on Rainforest API delivery fields
 * Analyzes delivery tagline, text, and availability for Israel shipping indicators
 * Phase 7: Translate delivery texts to Hebrew and convert embedded prices to ILS
 * 
 * @param {Object} item - Raw Rainforest product with delivery/availability data
 * @returns {Promise<Object>} Shipping detection result with Hebrew texts and ILS prices
 */
async function detectIsraelShipping(item) {
  // Default result structure
  const result = {
    shipsToIsrael: false,
    shippingStatus: 'Unknown or not available',
    deliveryPhrase: null,
  };

  if (!item || typeof item !== 'object') {
    return result;
  }

  // Extract delivery and availability text fields
  const deliveryTagline = item.delivery?.tagline || '';
  const deliveryText = item.delivery?.text || '';
  const availabilityRaw = item.availability?.raw || '';
  const availabilityType = item.availability?.type || '';
  
  // Combine all relevant text for analysis
  const combinedText = [
    deliveryTagline,
    deliveryText,
    availabilityRaw,
    availabilityType,
  ].join(' ').toLowerCase();

  // Store the most relevant delivery phrase for display
  result.deliveryPhrase = deliveryTagline || deliveryText || availabilityRaw || null;

  // Detection logic: case-insensitive match for "israel"
  if (combinedText.includes('israel')) {
    result.shipsToIsrael = true;
    result.shippingStatus = 'Ships to Israel';
    
    logger.debug(
      {
        service: 'amazon-rainforest',
        asin: item.asin,
        detected: 'israel_shipping_confirmed',
        phrase: result.deliveryPhrase?.substring(0, 100),
      },
      'shipping:israel:detected'
    );
  } else if (deliveryTagline || deliveryText) {
    // Has delivery info but doesn't mention Israel
    result.shippingStatus = 'Delivery available (Israel not mentioned)';
    
    logger.debug(
      {
        service: 'amazon-rainforest',
        asin: item.asin,
        detected: 'delivery_info_present_no_israel',
        phrase: result.deliveryPhrase?.substring(0, 100),
      },
      'shipping:no-israel-mention'
    );
  }

  // Phase 7: Convert embedded prices to ILS (before translation)
  if (result.deliveryPhrase) {
    try {
      result.deliveryPhrase = replaceMonetaryAmountWithILS(
        result.deliveryPhrase,
        convertCurrency
      );
    } catch (error) {
      logger.warn(
        {
          error: error.message,
          field: 'deliveryPhrase',
        },
        'amazon:delivery:price-conversion:failed'
      );
    }
  }

  // Phase 7: Translate delivery texts to Hebrew
  if (result.deliveryPhrase) {
    try {
      result.deliveryPhrase = await translateToHebrew(result.deliveryPhrase);
    } catch (error) {
      logger.warn(
        {
          error: error.message,
          field: 'deliveryPhrase',
        },
        'amazon:delivery:translation:failed'
      );
    }
  }

  if (result.shippingStatus) {
    try {
      result.shippingStatus = await translateToHebrew(result.shippingStatus);
    } catch (error) {
      logger.warn(
        {
          error: error.message,
          field: 'shippingStatus',
        },
        'amazon:shipping:translation:failed'
      );
    }
  }

  return result;
}

/**
 * Normalize and translate Rainforest product item
 * Phase 6: Uses utility modules for normalization and translation
 * Phase 6B: Adds shipping-to-Israel detection
 * 
 * @param {Object} item - Raw Rainforest product
 * @returns {Promise<Object>} Normalized product with Hebrew translation and shipping info
 */
async function normalizeRainforestItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Translate title to Hebrew first (utility handles fallback)
    const title = item.title || '';
    const titleHebrew = title ? await translateToHebrew(title) : '';

    // Phase 6B: Detect shipping to Israel
    // Phase 7: Now async for Hebrew translation and ILS conversion
    const shippingInfo = await detectIsraelShipping(item);

    // Extract condition from various possible API locations
    const rawCondition = 
      item.condition || 
      item.buybox_winner?.condition || 
      item.offers?.[0]?.condition || 
      null;
    const condition = normalizeCondition(rawCondition);

    // Use normalizeProduct utility for standardization
    const normalizedProduct = normalizeAmazonProduct(item, {
      titleHebrew,
      deliveryCountry: rainforestConfig.deliveryCountry,
      condition,
    });

    // Add shipping detection fields (Phase 6B)
    if (normalizedProduct) {
      normalizedProduct.shipsToIsrael = shippingInfo.shipsToIsrael;
      normalizedProduct.shippingStatus = shippingInfo.shippingStatus;
      normalizedProduct.deliveryPhrase = shippingInfo.deliveryPhrase;
      
      // Merge shipping metadata with existing metadata (ASIN, etc.)
      normalizedProduct.metadata = {
        ...normalizedProduct.metadata,
        shipsToIsrael: shippingInfo.shipsToIsrael,
      };
    }

    return normalizedProduct;
  } catch (error) {
    logger.warn(
      {
        service: 'amazon-rainforest',
        error: error.message,
        asin: item?.asin,
      },
      'rainforest:normalize-item:error'
    );
    return null;
  }
}

/**
 * Make a native HTTPS request to Rainforest API
 * Supports both direct API and RapidAPI proxy modes
 * 
 * Phase 6C: Auto-detects API type and uses appropriate authentication:
 * - Direct API: api_key query parameter
 * - RapidAPI Proxy: X-RapidAPI-Key and X-RapidAPI-Host headers
 * 
 * @param {string} path - Request path with query parameters
 * @returns {Promise<{status: number, data: any}>}
 */
function makeRainforestRequest(path) {
  return new Promise((resolve, reject) => {
    // Phase 6C: Prepare authentication based on API type
    let finalPath = path;
    const headers = {
      'User-Agent': isDirectAPI ? 'RainforestDirect/1.0' : 'RainforestProxy/1.0',
      'Accept': 'application/json',
    };
    
    if (isDirectAPI) {
      // Direct API: Add api_key as query parameter
      const separator = path.includes('?') ? '&' : '?';
      finalPath = `${path}${separator}api_key=${rainforestConfig.apiKey}`;
    } else {
      // RapidAPI Proxy: Add RapidAPI headers
      headers['X-RapidAPI-Key'] = rainforestConfig.apiKey;
      headers['X-RapidAPI-Host'] = rainforestConfig.host;
    }
    
    const options = {
      hostname: rainforestConfig.host,
      path: finalPath,
      method: 'GET',
      headers: headers,
      timeout: rainforestConfig.timeoutMs,
    };

    const req = https.request(options, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const parsedData = JSON.parse(data);
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: parsedData,
          });
        } catch (parseError) {
          logger.error(
            {
              service: 'amazon-rainforest',
              error: parseError.message,
              rawBodyLength: data.length,
              rawBodyPreview: data.substring(0, 200),
            },
            'rainforest:parse-error'
          );
          reject(new Error(`Rainforest API invalid JSON: ${parseError.message}`));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Request timeout after ${rainforestConfig.timeoutMs}ms`));
    });

    req.on('error', (error) => {
      reject(error);
    });

    req.end();
  });
}

// Phase 6: Telemetry creation moved to utility module
// Uses createTelemetry from '../utils/telemetry.js'
// Helper wrapper to maintain backward compatibility
function createServiceTelemetry(params, startTime) {
  return createTelemetry('rainforest_api', 3, startTime, {
    cleanSearchLength: params.cleanSearch?.length || 0,
    country: params.country,
    page: params.page,
    customerLocation: rainforestConfig.customerLocation || null,
    usedLocation: Boolean(rainforestConfig.customerLocation),
    hasAssociateId: Boolean(rainforestConfig.associateId),
  });
}

/**
 * Search Amazon marketplace via Rainforest API
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Clean search query (required)
 * @param {string} [params.country='US'] - Country code
 * @param {number} [params.page=1] - Page number
 * @param {string} [params.correlationId] - Request correlation ID
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ cleanSearch, country = 'US', page = 1, correlationId }) {
  const startTime = Date.now();

  // Log incoming cleanSearch with correlationId
  if (correlationId) {
    console.log(`[AMAZON-RAINFOREST][${correlationId}] IN cleanSearch="${cleanSearch}"`);
  }

  // Check if service is enabled
  if (!rainforestConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon Rainforest API is disabled', {
      service: 'amazon-rainforest',
      reason: 'MARKET_AMAZON_ENABLED=false or missing API key',
    });
  }

  // Check if API key is configured
  if (!rainforestConfig.apiKey) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Rainforest API key not configured', {
      service: 'amazon-rainforest',
      reason: 'RAINFOREST_API_KEY environment variable not set',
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

    // Build query parameters for Rainforest API (correct v2 parameters)
    const queryParams = new URLSearchParams();
    queryParams.set('type', 'search');  // Required: request type
    queryParams.set('amazon_domain', rainforestConfig.amazonDomain);  // e.g., amazon.com
    queryParams.set('search_term', normalizedCleanSearch);  // Correct parameter name
    queryParams.set('page', String(page));  // Page number
    
    // NOTE: We intentionally do NOT send 'customer_zipcode' anymore for Search,
    // because Rainforest treats it as mutually exclusive with customer_location.
    // We always prefer customer_location for our Israel-targeting use case.

    // Always-on customer_location (if configured)
    if (rainforestConfig.customerLocation) {
      queryParams.set('customer_location', rainforestConfig.customerLocation);
      logger.debug(
        {
          service: 'amazon-rainforest',
          customerLocation: rainforestConfig.customerLocation,
        },
        'rainforest:customer_location:enabled'
      );
    }

    // Optional associate_id for Amazon Associates affiliate tracking
    if (rainforestConfig.associateId) {
      queryParams.set('associate_id', rainforestConfig.associateId);
      logger.debug(
        {
          service: 'amazon-rainforest',
          associateIdPresent: true,  // Don't log the actual ID
        },
        'rainforest:associate_id:enabled'
      );
    }

    const url = `/request?${queryParams.toString()}`;  // Correct endpoint

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${rainforestConfig.baseUrl}${url}`;
      logger.info(
        {
          provider: 'amazon-rainforest',
          apiMode: isDirectAPI ? 'Direct API' : 'RapidAPI Proxy',
          method: 'GET',
          fullUrl: fullUrl,
          host: rainforestConfig.host,
          apiKeyLast4: maskKey(rainforestConfig.apiKey),
          authMethod: isDirectAPI ? 'query_param' : 'headers',
          params: {
            query: normalizedCleanSearch,
            amazon_domain: rainforestConfig.amazonDomain,
            language: rainforestConfig.language,
            page: String(page),
            country: rainforestConfig.deliveryCountry,
          },
        },
        '[DEBUG] Outbound Rainforest API request'
      );
    }

    logger.debug(
      {
        service: 'amazon-rainforest',
        cleanSearchLength: cleanSearch.length,
        country: rainforestConfig.deliveryCountry,
        page,
      },
      'rainforest:search:start'
    );

    // Make API request using native HTTPS (avoids RapidAPI gateway transformation issues)
    const response = await makeRainforestRequest(url);
    const rawData = response.data;

    // Enhanced error logging for all error responses
    if (response.status >= 400) {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];

      let hint = 'Check API status and request parameters';
      if (response.status === 403) {
        hint =
          '403 often indicates: wrong key, key tied to different RapidAPI app, missing subscription to this API/plan, or host/header mismatch.';
      } else if (response.status === 404) {
        hint = 'Wrong path — check Rainforest API endpoint';
      } else if (response.status === 502) {
        hint = '502 Bad Gateway: RapidAPI proxy issue or timeout. Check subscription limits and API status.';
      }

      // Always log error responses to console for debugging
      console.error('Rainforest error:', response.status, rawData);

      logger.error(
        {
          provider: 'amazon-rainforest',
          status: response.status,
          responseData: rawData,
          responseTopLevelKeys: responseKeys,
          hint: hint,
        },
        '[ERROR] Rainforest API error response'
      );

      throw new AppError(
        'UPSTREAM_ERROR',
        response.status >= 500 ? 502 : 400,
        `Rainforest API returned error: ${response.status}`,
        {
          service: 'amazon-rainforest',
          status: response.status,
          reason: response.status >= 500 ? 'server_error' : 'client_error',
          responseData: rawData,
        }
      );
    }

    // Extract items from response
    let rawItems = [];
    if (rawData && Array.isArray(rawData.search_results)) {
      rawItems = rawData.search_results;
    } else if (Array.isArray(rawData)) {
      rawItems = rawData;
    }

    console.log(`[AMAZON-RAINFOREST] URL: ${rainforestConfig.baseUrl}${url}`);
    console.log(`[AMAZON-RAINFOREST] Raw count: ${rawItems.length}`);
    if (rawItems.length > 0) {
      const firstItem = rawItems[0];
      const title = firstItem.title || 'No title';
      const asin = firstItem.asin || 'No ASIN';
      console.log(`[AMAZON-RAINFOREST] First item: "${title}" (ASIN: ${asin})`);
    }

    // 🔍 DIAGNOSTIC MODE: Full raw product inspection (temporary feature for shipping analysis)
    if (rainforestConfig.debugShippingAnalysis && rawItems.length > 0) {
      console.log('\n' + '='.repeat(80));
      console.log('🔍 [DEBUG][SHIPPING ANALYSIS] Raw Rainforest API Products (Before Normalization)');
      console.log('='.repeat(80));
      
      // Limit to first 5 items to reduce noise
      const itemsToInspect = rawItems.slice(0, Math.min(5, rawItems.length));
      
      itemsToInspect.forEach((item, index) => {
        console.log(`\n${'─'.repeat(80)}`);
        console.log(`📦 Raw Product #${index + 1} of ${rawItems.length}`);
        console.log(`   Title: ${item.title || 'N/A'}`);
        console.log(`   ASIN: ${item.asin || 'N/A'}`);
        console.log(`${'─'.repeat(80)}`);
        console.log(JSON.stringify(item, null, 2));
        console.log(`${'─'.repeat(80)}\n`);
      });
      
      if (rawItems.length > 5) {
        console.log(`\n⚠️  Showing first 5 of ${rawItems.length} products. Set limit in code to see more.\n`);
      }
      
      console.log('='.repeat(80));
      console.log('🔍 [DEBUG][SHIPPING ANALYSIS] End of raw product inspection');
      console.log('='.repeat(80) + '\n');
    }

    // Normalize items with Hebrew translation (parallel processing)
    const normalizedItemsPromises = rawItems.map(item => normalizeRainforestItem(item));
    const normalizedItems = await Promise.all(normalizedItemsPromises);

    // Filter out null items
    let items = normalizedItems.filter(item => item !== null);

    // Debug logging for extraction
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'amazon-rainforest',
          debugMode: true,
          extraction: {
            rawItemCount: rawItems.length,
            normalizedItemCount: items.length,
            firstItemTitle: items[0]?.title || 'no_items',
            firstItemTitleHebrew: items[0]?.titleHebrew || 'no_translation',
          },
        },
        'rainforest:debug:extraction'
      );
    }

    // Phase 6B: Optional filtering by Israel shipping
    let shippingStats = {
      totalItems: items.length,
      shipsToIsrael: items.filter(item => item.shipsToIsrael === true).length,
      noShippingInfo: items.filter(item => item.shipsToIsrael === false).length,
    };

    if (rainforestConfig.filterShipIsrael) {
      const itemsBeforeFilter = items.length;
      items = items.filter(item => item.shipsToIsrael === true);
      
      console.log(
        `[AMAZON-RAINFOREST] Shipping filter: ${itemsBeforeFilter} items → ${items.length} ship to Israel (${itemsBeforeFilter - items.length} filtered)`
      );

      logger.info(
        {
          service: 'amazon-rainforest',
          filterEnabled: true,
          itemsBeforeFilter,
          itemsAfterFilter: items.length,
          itemsFiltered: itemsBeforeFilter - items.length,
        },
        'shipping:filter:applied'
      );
    } else {
      // Log shipping stats even when filter is disabled
      console.log(
        `[AMAZON-RAINFOREST] Shipping stats: ${shippingStats.totalItems} items (${shippingStats.shipsToIsrael} ship to Israel, ${shippingStats.noShippingInfo} unknown)`
      );

      logger.debug(
        {
          service: 'amazon-rainforest',
          filterEnabled: false,
          ...shippingStats,
        },
        'shipping:stats:no-filter'
      );
    }

    const telemetry = createServiceTelemetry({ cleanSearch, country, page }, startTime);

    logger.info(
      {
        service: 'amazon-rainforest',
        status: response.status,
        itemsFound: items.length,
        ...telemetry,
      },
      'rainforest:search:success'
    );

    // Console log for successful requests (easier debugging)
    const latencyMs = Date.now() - startTime;
    console.log(
      `[AMAZON-RAINFOREST] Request succeeded (items: ${items.length}, latency: ${latencyMs}ms)`
    );

    return {
      status: response.status,
      raw: rawData,
      items: items,
      telemetry: telemetry,
    };
  } catch (error) {
    const telemetry = createServiceTelemetry({ cleanSearch, country, page }, startTime);

    // Enhanced error logging with response details
    console.error('Rainforest error:', error.response?.status, error.response?.data || error.message);

    logger.error(
      {
        service: 'amazon-rainforest',
        error: error.message,
        code: error.code,
        responseStatus: error.response?.status,
        responseData: error.response?.data,
        ...telemetry,
      },
      'rainforest:search:error'
    );

    // Map different error types to AppError
    if (error instanceof AppError) {
      throw error;
    }

    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'Rainforest API circuit breaker is open', {
        service: 'amazon-rainforest',
        reason: 'circuit_breaker_open',
      });
    }

    if (error.message.includes('timeout') || error.name === 'AbortError') {
      throw new AppError('UPSTREAM_ERROR', 503, 'Rainforest API request timeout', {
        service: 'amazon-rainforest',
        reason: 'timeout',
        timeoutMs: rainforestConfig.timeoutMs,
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'Rainforest API request failed', {
      service: 'amazon-rainforest',
      reason: 'network_error',
      message: error.message,
      responseStatus: error.response?.status,
    });
  }
}

/**
 * Get Amazon product details via Rainforest API
 * @param {Object} params - Detail parameters
 * @param {string} params.asin - Amazon product identifier (required)
 * @param {string} [params.amazonDomain] - Amazon domain (default from config)
 * @param {number} [params.timeoutMs] - Request timeout in ms (uses unified config if not provided)
 * @returns {Promise<Object>} Product details with buybox_winner and offers
 */
async function details({ asin, amazonDomain, timeoutMs }) {
  const startTime = Date.now();

  // Validate required parameters
  if (!asin || typeof asin !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'ASIN is required and must be a string');
  }

  // Check if service is enabled
  if (!rainforestConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon Rainforest API is disabled', {
      service: 'amazon-rainforest',
      reason: 'MARKET_AMAZON_ENABLED=false or missing API key',
    });
  }

  if (!rainforestConfig.apiKey) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Rainforest API key not configured', {
      service: 'amazon-rainforest',
      reason: 'RAINFOREST_API_KEY environment variable not set',
    });
  }

  // Use provided timeout or fallback to unified config
  const effectiveTimeout = timeoutMs || rainforestConfig.timeoutMs;

  try {
    // Build query parameters for Rainforest API product request
    const queryParams = new URLSearchParams();
    queryParams.set('type', 'product');  // Required: request type
    queryParams.set('asin', asin);  // Required: ASIN
    queryParams.set('amazon_domain', amazonDomain || rainforestConfig.amazonDomain);

    // Optional: customer location for localized results
    if (rainforestConfig.customerLocation) {
      queryParams.set('customer_location', rainforestConfig.customerLocation);
    }

    const url = `/request?${queryParams.toString()}`;

    logger.debug(
      {
        service: 'amazon-rainforest',
        asin,
        amazonDomain: amazonDomain || rainforestConfig.amazonDomain,
        timeoutMs: effectiveTimeout,
      },
      'rainforest:product:start'
    );

    // Wrap the API call with retry logic
    const response = await retryWithBackoff(
      async (attempt) => {
        // Make API request with timeout
        const requestPromise = makeRainforestRequest(url);
        
        // Apply timeout
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => {
            const error = new Error(`Product request timeout after ${effectiveTimeout}ms`);
            error.code = 'ETIMEDOUT';
            reject(error);
          }, effectiveTimeout)
        );
        
        return await Promise.race([requestPromise, timeoutPromise]);
      },
      rainforestConfig.retries,
      { service: 'amazon-rainforest', asin }
    );

    const latency = Date.now() - startTime;

    if (response.status >= 400) {
      throw new AppError(
        'UPSTREAM_ERROR',
        response.status >= 500 ? 502 : 400,
        `Rainforest API product request failed: ${response.status}`,
        {
          service: 'amazon-rainforest',
          asin,
          status: response.status,
          latencyMs: latency,
        }
      );
    }

    const productData = response.data?.product;
    if (!productData) {
      throw new AppError(
        'UPSTREAM_ERROR',
        502,
        'Rainforest API returned invalid product structure',
        {
          service: 'amazon-rainforest',
          asin,
          hasData: !!response.data,
          hasProduct: false,
        }
      );
    }

    logger.info(
      {
        service: 'amazon-rainforest',
        asin,
        hasBuybox: !!productData.buybox_winner,
        offersCount: productData.offers?.length || 0,
        latencyMs: latency,
      },
      'rainforest:product:success'
    );

    return productData;

  } catch (error) {
    const latency = Date.now() - startTime;
    
    // Extract API timing if available
    const apiTimeTaken = error.response?.data?.request_metadata?.total_time_taken;

    logger.warn(
      {
        service: 'amazon-rainforest',
        asin,
        error: error.message,
        errorName: error.name,
        errorCode: error.code,
        status: error.response?.status,
        latencyMs: latency,
        apiTimeTaken: apiTimeTaken || undefined,
      },
      'rainforest:product:error'
    );

    // Re-throw AppErrors as-is
    if (error.code && error.statusCode) {
      throw error;
    }

    // Wrap other errors
    throw new AppError(
      'UPSTREAM_ERROR',
      502,
      `Rainforest product request failed: ${error.message}`,
      {
        service: 'amazon-rainforest',
        asin,
        originalError: error.message,
        errorCode: error.code,
      }
    );
  }
}

/**
 * Health check Rainforest API connectivity
 * @returns {Promise<{status: string, latency: number}>}
 */
async function health() {
  const startTime = Date.now();

  if (!rainforestConfig.enabled) {
    return {
      status: 'disabled',
      latency: 0,
      message: 'Amazon Rainforest API is disabled via configuration',
      service: 'rainforest_api',
      phase: 3,
    };
  }

  if (!rainforestConfig.apiKey) {
    return {
      status: 'unavailable',
      latency: 0,
      message: 'Rainforest API key not configured',
      service: 'rainforest_api',
      phase: 3,
    };
  }

  try {
    // Make lightweight test request using correct endpoint
    const queryParams = new URLSearchParams();
    queryParams.set('type', 'search');  // Required parameter
    queryParams.set('search_term', 'test');  // Correct parameter name
    queryParams.set('amazon_domain', rainforestConfig.amazonDomain);
    queryParams.set('page', '1');
    
    // Include customer_location if configured (same as production Search requests)
    if (rainforestConfig.customerLocation) {
      queryParams.set('customer_location', rainforestConfig.customerLocation);
    }
    
    // Include associate_id if configured (same as production Search requests)
    if (rainforestConfig.associateId) {
      queryParams.set('associate_id', rainforestConfig.associateId);
    }

    const response = await makeRainforestRequest(`/request?${queryParams.toString()}`);
    const latency = Date.now() - startTime;

    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';

    logger.info(
      {
        service: 'amazon-rainforest',
        status,
        latency,
        httpStatus: response.status,
      },
      'rainforest:health:check'
    );

    return {
      status,
      latency,
      httpStatus: response.status,
      service: 'rainforest_api',
      phase: 3,
    };
  } catch (error) {
    const latency = Date.now() - startTime;

    logger.error(
      {
        service: 'amazon-rainforest',
        error: error.message,
        latency,
      },
      'rainforest:health:error'
    );

    return {
      status: 'unavailable',
      latency,
      error: error.message,
      service: 'rainforest_api',
      phase: 3,
    };
  }
}

export { search, details, health };
