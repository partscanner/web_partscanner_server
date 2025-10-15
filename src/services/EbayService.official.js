// =============================
// NEW SERVICE FILE (Official eBay API)
// Created for API migration - Phase 2
// Implemented for production - Phase 4
// Target: Official eBay Buy/Browse API (more reliable than RapidAPI)
// =============================

/**
 * eBay Service - Official Buy/Browse API Integration
 * 
 * Responsibilities:
 * - Perform IO to Official eBay Buy/Browse API
 * - Manage OAuth 2.0 authentication (Client Credentials flow)
 * - Accept prepared cleanSearch from Controllers/Managers
 * - Return standardized response format matching legacy service contract
 * - Handle localization for Israel (ILS currency, Hebrew titles)
 * - Translate product titles to Hebrew
 * 
 * Architecture: Services (IO execution only)
 * Dependencies: utils/http, config/env, GoogleTranslatorService
 * Used by: MarketplacesManager
 * 
 * @module services/EbayService.official
 */

import { createHttpClient, withRetries, withLogging } from '../utils/http.js';
import { withCircuitBreaker } from '../utils/circuitBreaker.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { config, maskKey } from '../config/env.js';
import { v2 as translateV2 } from '@google-cloud/translate';

// Delay utility for retry-after handling
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// eBay Official API configuration from environment
const ebayConfig = {
  enabled: config.ebay.enabled, // Use same enable flag as eBay
  clientId: process.env.EBAY_CLIENT_ID || '',
  clientSecret: process.env.EBAY_CLIENT_SECRET || '',
  marketplaceId: process.env.EBAY_MARKETPLACE_ID || 'EBAY_US',
  deliveryCountry: process.env.EBAY_DELIVERY_COUNTRY || 'IL',
  language: process.env.EBAY_LANGUAGE || 'he-IL',
  baseUrl: 'https://api.ebay.com',
  tokenUrl: 'https://api.ebay.com/identity/v1/oauth2/token',
  timeoutMs: Number(process.env.EBAY_TIMEOUT_MS) || 10000,
  retries: Number(process.env.EBAY_RETRIES) || 2,
};

// OAuth token cache (in-memory)
let tokenCache = {
  accessToken: null,
  expiresAt: 0, // Timestamp when token expires
};

// One-time configuration logging
if (config.features.marketDebug) {
  logger.info(
    {
      provider: 'ebay-official',
      enabled: ebayConfig.enabled,
      baseUrl: ebayConfig.baseUrl,
      clientIdLast4: maskKey(ebayConfig.clientId),
      marketplaceId: ebayConfig.marketplaceId,
      deliveryCountry: ebayConfig.deliveryCountry,
      language: ebayConfig.language,
      timeoutMs: ebayConfig.timeoutMs,
      retries: ebayConfig.retries,
    },
    '[EBAY-OFFICIAL] Service initialized with configuration'
  );
}

/**
 * Convert USD price to ILS
 * Uses hardcoded conversion rate (Phase 4)
 * Will be replaced with dynamic converter in Phase 6
 * 
 * @param {number} priceUSD - Price in USD
 * @returns {number} Price in ILS
 */
function convertToILS(priceUSD) {
  const USD_TO_ILS_RATE = 3.4;
  if (!priceUSD || typeof priceUSD !== 'number' || isNaN(priceUSD)) {
    return null;
  }
  return Math.round(priceUSD * USD_TO_ILS_RATE * 100) / 100; // Round to 2 decimals
}

/**
 * Translate text to Hebrew using Google Translate
 * Graceful fallback to original text on failure
 * 
 * @param {string} text - Text to translate
 * @returns {Promise<string>} Translated text or original on failure
 */
async function translateToHebrew(text) {
  if (!text || typeof text !== 'string') {
    return text || '';
  }

  // Check if Google Translate is configured
  const translateEnabled = process.env.GOOGLE_TRANSLATE_ENABLED === 'true';
  const hasCredentials = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const hasProjectId = Boolean(process.env.GOOGLE_TRANSLATE_PROJECT_ID);

  if (!translateEnabled || !hasCredentials || !hasProjectId) {
    logger.debug(
      {
        service: 'ebay-official',
        translateEnabled,
        hasCredentials,
        hasProjectId,
      },
      'google-translate:not-configured:using-original-text'
    );
    return text; // Fallback to original text
  }

  try {
    const { Translate } = translateV2;
    
    // Prepare credentials configuration - supports both inline JSON and file path
    const translateConfig = {
      projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
    };
    
    const credsEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (credsEnv) {
      try {
        // Attempt to parse as JSON (for inline credentials)
        const credentials = JSON.parse(credsEnv);
        translateConfig.credentials = credentials;
      } catch (parseError) {
        // Not JSON, treat as file path (backward compatibility)
        translateConfig.keyFilename = credsEnv;
      }
    }
    
    const translate = new Translate(translateConfig);

    const [translation] = await translate.translate(text, {
      from: 'en',
      to: 'he',
    });

    logger.debug(
      {
        service: 'ebay-official',
        originalLength: text.length,
        translatedLength: translation.length,
      },
      'hebrew-translation:success'
    );

    return translation.trim();
  } catch (error) {
    logger.warn(
      {
        service: 'ebay-official',
        error: error.message,
        textLength: text.length,
      },
      'hebrew-translation:failed:using-original-text'
    );
    return text; // Fallback to original text on error
  }
}

/**
 * Determine if an eBay item ships to Israel
 * Implements 6-rule decision logic based on shipToLocations metadata
 * 
 * @param {Object} itemDetails - Full item details from eBay API
 * @returns {Object} { shipsToIsrael: boolean, reason: string, details: Object }
 */
function determineShippingToIsrael(itemDetails) {
  const shipToLocations = itemDetails?.shipToLocations;
  
  // Rule 5: No Shipping Information
  if (!shipToLocations) {
    return { 
      shipsToIsrael: false, 
      reason: 'NO_SHIPPING_INFO',
      details: { shipToLocations: null }
    };
  }
  
  const regionIncluded = shipToLocations.regionIncluded || [];
  const regionExcluded = shipToLocations.regionExcluded || [];
  
  // Rule 5: Empty regions
  if (regionIncluded.length === 0) {
    return { 
      shipsToIsrael: false, 
      reason: 'NO_SHIPPING_REGIONS',
      details: { shipToLocations }
    };
  }
  
  // Rule 1: Explicit Israel Exclusion (HIGHEST PRIORITY)
  const israelExcluded = regionExcluded.some(region => 
    region.regionType === 'COUNTRY' && 
    (region.regionName === 'Israel' || region.regionName === 'IL')
  );
  
  if (israelExcluded) {
    return { 
      shipsToIsrael: false, 
      reason: 'ISRAEL_EXCLUDED',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName),
        regionExcluded: regionExcluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 2: Explicit Israel Inclusion
  const israelIncluded = regionIncluded.some(region => 
    region.regionType === 'COUNTRY' && 
    (region.regionName === 'Israel' || region.regionName === 'IL')
  );
  
  if (israelIncluded) {
    return { 
      shipsToIsrael: true, 
      reason: 'ISRAEL_EXPLICITLY_INCLUDED',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 3: Worldwide Inclusion
  const shipsWorldwide = regionIncluded.some(region => 
    region.regionType === 'WORLDWIDE' ||
    region.regionName === 'Worldwide' ||
    region.regionName === 'WORLDWIDE'
  );
  
  if (shipsWorldwide) {
    return { 
      shipsToIsrael: true, 
      reason: 'WORLDWIDE_SHIPPING',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 4: Middle East Region Inclusion
  const middleEastIncluded = regionIncluded.some(region => 
    region.regionType === 'WORLD_REGION' && 
    (
      region.regionName === 'Middle East' ||
      region.regionName === 'Asia' ||
      region.regionName === 'International'
    )
  );
  
  if (middleEastIncluded) {
    return { 
      shipsToIsrael: true, 
      reason: 'MIDDLE_EAST_REGION_INCLUDED',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 6: Limited Regional Shipping (Not Israel)
  return { 
    shipsToIsrael: false, 
    reason: 'LIMITED_SHIPPING_NO_ISRAEL',
    details: { 
      regionIncluded: regionIncluded.map(r => r.regionName),
      explanation: 'Ships to specific regions but Israel not confirmed'
    }
  };
}

/**
 * Fetch full item details from eBay API including shipping information
 * Handles errors gracefully with retry logic for 429 rate limits
 * 
 * @param {string} itemId - eBay item ID
 * @param {string} accessToken - OAuth access token
 * @param {boolean} isRetry - Whether this is a retry attempt
 * @returns {Promise<Object|null>} Item details or null on error
 */
async function fetchItemDetails(itemId, accessToken, isRetry = false) {
  const startTime = Date.now();
  
  try {
    const url = `/buy/browse/v1/item/${encodeURIComponent(itemId)}`;
    
    const response = await httpClient.get(url, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
        'Accept-Language': ebayConfig.language,
      },
    });
    
    // Parse response
    let itemDetails;
    try {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        itemDetails = await response.json();
      } else {
        const text = await response.text();
        itemDetails = JSON.parse(text);
      }
    } catch (parseError) {
      logger.error(
        {
          service: 'ebay-official',
          itemId,
          error: parseError.message,
          status: response.status,
        },
        'item-details-parse-error'
      );
      return null;
    }
    
    // Handle error responses
    if (response.status >= 400) {
      if (response.status === 404) {
        logger.warn({ service: 'ebay-official', itemId, status: 404 }, 'item-not-found');
        return null;
      }
      
      if (response.status === 403) {
        logger.warn({ service: 'ebay-official', itemId, status: 403 }, 'item-access-forbidden');
        return null;
      }
      
      // Handle 429 Rate Limit with one retry
      if (response.status === 429 && !isRetry) {
        const retryAfter = parseInt(response.headers.get('retry-after') || '5', 10);
        logger.warn(
          {
            service: 'ebay-official',
            itemId,
            retryAfter,
            status: 429
          },
          'rate-limit-retrying-once'
        );
        
        await delay(retryAfter * 1000);
        return fetchItemDetails(itemId, accessToken, true); // Retry once
      }
      
      if (response.status === 429 && isRetry) {
        logger.error(
          {
            service: 'ebay-official',
            itemId,
            status: 429
          },
          'rate-limit-retry-failed'
        );
        return null; // Discard after retry
      }
      
      if (response.status >= 500) {
        logger.error(
          {
            service: 'ebay-official',
            itemId,
            status: response.status
          },
          'ebay-server-error'
        );
        return null;
      }
      
      // Other 4xx errors
      logger.warn(
        {
          service: 'ebay-official',
          itemId,
          status: response.status
        },
        'item-details-error'
      );
      return null;
    }
    
    const latency = Date.now() - startTime;
    
    logger.debug(
      {
        service: 'ebay-official',
        itemId,
        latencyMs: latency,
        hasShipToLocations: Boolean(itemDetails.shipToLocations)
      },
      'item-details-fetched'
    );
    
    return itemDetails;
    
  } catch (error) {
    const latency = Date.now() - startTime;
    
    // Handle timeout
    if (error.name === 'AbortError' || error.message.includes('timeout')) {
      logger.warn(
        {
          service: 'ebay-official',
          itemId,
          latencyMs: latency,
          error: 'timeout'
        },
        'item-details-timeout'
      );
      return null;
    }
    
    // Circuit breaker open - this should propagate up
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      logger.error(
        {
          service: 'ebay-official',
          itemId,
          error: error.message
        },
        'circuit-breaker-open'
      );
      throw error; // Propagate circuit breaker errors
    }
    
    // Other network errors
    logger.warn(
      {
        service: 'ebay-official',
        itemId,
        error: error.message,
        latencyMs: latency
      },
      'item-details-fetch-failed'
    );
    
    return null;
  }
}

/**
 * Get OAuth 2.0 access token using Client Credentials flow
 * Implements token caching with automatic refresh
 * 
 * @returns {Promise<string>} Access token
 * @throws {AppError} If authentication fails
 */
async function getAccessToken() {
  // Check if we have a valid cached token
  const now = Date.now();
  if (tokenCache.accessToken && tokenCache.expiresAt > now) {
    logger.debug(
      {
        service: 'ebay-official',
        expiresIn: Math.floor((tokenCache.expiresAt - now) / 1000),
      },
      'oauth:using-cached-token'
    );
    return tokenCache.accessToken;
  }

  // Request new token
  logger.info(
    {
      service: 'ebay-official',
      reason: tokenCache.accessToken ? 'token_expired' : 'no_token',
    },
    'oauth:requesting-new-token'
  );

  try {
    // Create Basic Auth header
    const credentials = Buffer.from(`${ebayConfig.clientId}:${ebayConfig.clientSecret}`).toString('base64');

    // Build request body
    const body = new URLSearchParams();
    body.set('grant_type', 'client_credentials');
    body.set('scope', 'https://api.ebay.com/oauth/api_scope/buy.item.browse');

    // Make token request
    const response = await fetch(ebayConfig.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${credentials}`,
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(
        {
          service: 'ebay-official',
          status: response.status,
          error: errorText.substring(0, 200),
        },
        'oauth:token-request-failed'
      );

      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        'eBay OAuth token request failed',
        {
          service: 'ebay-official',
          reason: 'token_request_failed',
          status: response.status,
        }
      );
    }

    const tokenData = await response.json();

    // Cache the token (with 5 minute buffer before expiration)
    const expiresIn = tokenData.expires_in || 7200; // Default 2 hours
    const bufferSeconds = 300; // 5 minutes
    tokenCache = {
      accessToken: tokenData.access_token,
      expiresAt: Date.now() + (expiresIn - bufferSeconds) * 1000,
    };

    logger.info(
      {
        service: 'ebay-official',
        expiresIn: expiresIn,
        tokenType: tokenData.token_type,
      },
      'oauth:token-obtained'
    );

    return tokenCache.accessToken;
  } catch (error) {
    // Clear cache on error
    tokenCache = { accessToken: null, expiresAt: 0 };

    if (error instanceof AppError) {
      throw error;
    }

    logger.error(
      {
        service: 'ebay-official',
        error: error.message,
      },
      'oauth:token-request-error'
    );

    throw new AppError(
      'SERVICE_UNAVAILABLE',
      503,
      'eBay authentication failed',
      {
        service: 'ebay-official',
        reason: 'authentication_error',
        error: error.message,
      }
    );
  }
}

/**
 * Normalize eBay product item to standard marketplace format
 * 
 * @param {Object} item - Raw eBay item (full details with shipToLocations)
 * @param {Object} filterResult - Result from determineShippingToIsrael()
 * @returns {Promise<Object>} Normalized product with Hebrew translation and shipping fields
 */
async function normalizeEbayItem(item, filterResult) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Extract fields with null safety
    const url = item.itemWebUrl || null;
    const title = item.title || '';
    const image = item.image?.imageUrl || null;
    const price = item.price?.value || null;
    const currency = item.price?.currency || 'USD';
    const itemId = item.itemId || null;
    const condition = item.condition || null;
    const seller = item.seller?.username || null;
    const sellerRating = item.seller?.feedbackPercentage || null;

    // Validate required fields
    if (!url || !title) {
      return null;
    }

    // Translate title to Hebrew (with fallback)
    const titleHebrew = await translateToHebrew(title);

    // Convert price to ILS if needed
    let priceILS = null;
    if (price && typeof price === 'number') {
      if (currency === 'ILS') {
        priceILS = price;
      } else if (currency === 'USD') {
        priceILS = convertToILS(price);
      }
    }
    
    // Extract shipping cost
    const shippingOptions = item.shippingOptions || [];
    const shippingCost = shippingOptions[0]?.shippingCost?.value || null;
    const shippingCurrency = shippingOptions[0]?.shippingCost?.currency || currency;
    const shippingCostType = shippingOptions[0]?.shippingCostType || null;
    
    // Convert shipping cost to ILS
    let shippingCostILS = null;
    if (shippingCost && typeof shippingCost === 'number') {
      if (shippingCurrency === 'ILS') {
        shippingCostILS = shippingCost;
      } else if (shippingCurrency === 'USD') {
        shippingCostILS = convertToILS(shippingCost);
      }
    }
    
    // Determine if shipping is free
    const freeShipping = shippingCostType === 'FREE' || shippingCost === 0;
    
    // Calculate estimated delivery days
    let estimatedDeliveryDays = null;
    if (shippingOptions[0]?.minEstimatedDeliveryDate && shippingOptions[0]?.maxEstimatedDeliveryDate) {
      const minDate = new Date(shippingOptions[0].minEstimatedDeliveryDate);
      const maxDate = new Date(shippingOptions[0].maxEstimatedDeliveryDate);
      const diffMs = maxDate - minDate;
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      estimatedDeliveryDays = diffDays > 0 ? diffDays : null;
    }
    
    // Build shipping status message
    const shippingStatus = filterResult?.shipsToIsrael 
      ? 'Confirmed shipping to Israel' 
      : 'Does not ship to Israel';

    return {
      // Core fields
      id: itemId,
      source: 'ebay',
      url: url,
      title: title,
      price: price,
      currency: currency,
      
      // Localization fields
      titleHebrew: titleHebrew,
      priceILS: priceILS,
      deliveryCountry: ebayConfig.deliveryCountry,
      
      // Media fields
      image: image,
      
      // Marketplace fields
      condition: condition,
      seller: seller,
      sellerRating: sellerRating,
      
      // Shipping fields (eBay-specific)
      shipsToIsrael: filterResult?.shipsToIsrael || false,
      shippingStatus: shippingStatus,
      shippingCost: shippingCost,
      shippingCostILS: shippingCostILS,
      estimatedDeliveryDays: estimatedDeliveryDays,
      freeShipping: freeShipping,
      
      // Shipping details (metadata)
      shippingDetails: {
        regionIncluded: item.shipToLocations?.regionIncluded || [],
        regionExcluded: item.shipToLocations?.regionExcluded || [],
        filterReason: filterResult?.reason || 'UNKNOWN'
      },
      
      // Metadata
      fetchedAt: new Date().toISOString(),
      normalizedAt: new Date().toISOString(),
    };
  } catch (error) {
    logger.warn(
      {
        service: 'ebay-official',
        error: error.message,
        itemId: item?.itemId,
      },
      'ebay:normalize-item:error'
    );
    return null;
  }
}

// Create configured HTTP client for eBay API
const baseClient = createHttpClient({
  timeoutMs: ebayConfig.timeoutMs,
  baseURL: ebayConfig.baseUrl,
  headers: {
    'Accept': 'application/json',
  },
});

// Wrap with retry logic and circuit breaker
const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: ebayConfig.retries,
      baseDelayMs: 200,
      factor: 2,
    }),
    {
      logHeaders: false,
      redactHeaders: ['authorization'],
    }
  ),
  'api.ebay.com'
);

/**
 * Create telemetry metadata with shipping filter metrics
 * @param {Object} params - Request parameters
 * @param {number} startTime - Request start timestamp
 * @param {Object} filterStats - Shipping filter statistics
 * @returns {Object} Telemetry object
 */
function createTelemetry(params, startTime, filterStats = {}) {
  const telemetry = {
    cleanSearchLength: params.cleanSearch?.length || 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
    phase: 4,
    service: 'ebay_official_api',
  };
  
  // Add shipping filter metrics if available
  if (filterStats.detailCallsMade !== undefined) {
    telemetry.detailCallsMade = filterStats.detailCallsMade;
    telemetry.itemsConfirmed = filterStats.itemsConfirmed || 0;
    telemetry.itemsDiscarded = filterStats.itemsDiscarded || 0;
    telemetry.stoppedEarly = filterStats.stoppedEarly || false;
    telemetry.filterEfficiency = filterStats.detailCallsMade > 0
      ? `${Math.round((filterStats.itemsConfirmed / filterStats.detailCallsMade) * 100)}%`
      : '0%';
    
    // Add discard reason breakdown
    if (filterStats.discardReasons) {
      telemetry.discardReasons = filterStats.discardReasons;
    }
    
    // Add performance breakdown
    if (filterStats.searchLatencyMs !== undefined) {
      telemetry.searchLatencyMs = filterStats.searchLatencyMs;
    }
    if (filterStats.detailsFetchLatencyMs !== undefined) {
      telemetry.detailsFetchLatencyMs = filterStats.detailsFetchLatencyMs;
    }
    if (filterStats.normalizationLatencyMs !== undefined) {
      telemetry.normalizationLatencyMs = filterStats.normalizationLatencyMs;
    }
  }
  
  return telemetry;
}

/**
 * Search eBay marketplace via Official Buy/Browse API with shipping-to-Israel filter
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Clean search query (required)
 * @param {string} [params.country='US'] - Country code
 * @param {number} [params.page=1] - Page number
 * @param {string} [params.correlationId] - Request correlation ID
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ cleanSearch, country = 'US', page = 1, correlationId }) {
  const startTime = Date.now();
  const TARGET_ITEMS = 15; // Target number of confirmed items
  const MAX_CONCURRENT = 10; // Maximum concurrent detail fetches

  // Log incoming cleanSearch with correlationId
  if (correlationId) {
    console.log(`[EBAY-OFFICIAL][${correlationId}] IN cleanSearch="${cleanSearch}"`);
  }

  // Check if service is enabled
  if (!ebayConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay Official API is disabled', {
      service: 'ebay-official',
      reason: 'MARKET_EBAY_ENABLED=false',
    });
  }

  // Check if OAuth credentials are configured
  if (!ebayConfig.clientId || !ebayConfig.clientSecret) {
    throw new AppError(
      'SERVICE_UNAVAILABLE',
      503,
      'eBay OAuth credentials not configured',
      {
        service: 'ebay-official',
        reason: 'missing_oauth_credentials',
        hint: 'Set EBAY_CLIENT_ID and EBAY_CLIENT_SECRET environment variables',
      }
    );
  }

  try {
    // Normalize cleanSearch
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

    // Get OAuth access token
    const accessToken = await getAccessToken();
    
    // ========================================================================
    // PHASE 1: SEARCH FOR ITEM SUMMARIES
    // ========================================================================
    
    const searchStartTime = Date.now();
    
    // Calculate offset for pagination
    const limit = 50;
    const offset = (page - 1) * limit;

    // Build query parameters for eBay Browse API
    const queryParams = new URLSearchParams();
    queryParams.set('q', normalizedCleanSearch);
    queryParams.set('limit', String(limit));
    queryParams.set('offset', String(offset));
    
    // Add delivery country filter (hint only - not a guarantee)
    if (ebayConfig.deliveryCountry) {
      queryParams.set('filter', `deliveryCountry:${ebayConfig.deliveryCountry}`);
    }

    const url = `/buy/browse/v1/item_summary/search?${queryParams.toString()}`;

    logger.debug(
      {
        service: 'ebay-official',
        phase: 'search-summary',
        cleanSearchLength: cleanSearch.length,
        deliveryCountry: ebayConfig.deliveryCountry,
        page,
      },
      'ebay:search:start'
    );

    // Make API request with OAuth token
    const response = await httpClient.get(url, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
        'Accept-Language': ebayConfig.language,
      },
    });

    // Parse response
    let rawData;
    try {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        rawData = await response.json();
      } else {
        const text = await response.text();
        rawData = JSON.parse(text);
      }
    } catch (parseError) {
      logger.error(
        {
          service: 'ebay-official',
          error: parseError.message,
          status: response.status,
        },
        'ebay:parse-error'
      );

      throw new AppError(
        'UPSTREAM_ERROR',
        502,
        'eBay API response invalid',
        {
          service: 'ebay-official',
          reason: 'json_parse_error',
          error: parseError.message,
        }
      );
    }

    // Handle error responses
    if (response.status >= 400) {
      // Clear token cache on 401 (unauthorized)
      if (response.status === 401) {
        tokenCache = { accessToken: null, expiresAt: 0 };
      }

      throw new AppError(
        'UPSTREAM_ERROR',
        response.status >= 500 ? 502 : 400,
        `eBay API returned error: ${response.status}`,
        {
          service: 'ebay-official',
          status: response.status,
          reason: response.status >= 500 ? 'server_error' : 'client_error',
        }
      );
    }

    // Extract item IDs from response
    let rawItems = [];
    if (rawData && Array.isArray(rawData.itemSummaries)) {
      rawItems = rawData.itemSummaries;
    }
    
    const searchLatencyMs = Date.now() - searchStartTime;

    logger.info(
      {
        service: 'ebay-official',
        phase: 'search-complete',
        itemsFound: rawItems.length,
        latencyMs: searchLatencyMs
      },
      'ebay:search-summary:complete'
    );
    
    if (rawItems.length === 0) {
      // No items found - return empty result
      const telemetry = createTelemetry(
        { cleanSearch, country, page }, 
        startTime,
        {
          detailCallsMade: 0,
          itemsConfirmed: 0,
          itemsDiscarded: 0,
          stoppedEarly: false,
          discardReasons: {},
          searchLatencyMs
        }
      );
      
      return {
        status: 200,
        raw: rawData,
        items: [],
        telemetry
      };
    }

    // ========================================================================
    // PHASE 2: FETCH DETAILS AND APPLY SHIPPING FILTER (STOP AT 15)
    // ========================================================================
    
    const detailsStartTime = Date.now();
    const itemIds = rawItems.map(item => item.itemId);
    
    // Tracking variables
    const confirmedItems = []; // Items that pass the filter
    const discardReasons = {}; // Count of each discard reason
    let detailCallsMade = 0;
    let stoppedEarly = false;
    
    logger.info(
      {
        service: 'ebay-official',
        phase: 'details-fetch-start',
        totalItemIds: itemIds.length,
        targetItems: TARGET_ITEMS,
        maxConcurrent: MAX_CONCURRENT
      },
      'ebay:details-fetch:start'
    );
    
    // Process items in batches until we have 15 confirmed or exhaust the list
    let itemIndex = 0;
    
    while (itemIndex < itemIds.length && confirmedItems.length < TARGET_ITEMS) {
      // Create a batch (up to MAX_CONCURRENT items)
      const batchEndIndex = Math.min(itemIndex + MAX_CONCURRENT, itemIds.length);
      const batch = itemIds.slice(itemIndex, batchEndIndex);
      
      logger.debug(
        {
          service: 'ebay-official',
          phase: 'batch-fetch',
          batchSize: batch.length,
          itemIndex: itemIndex,
          confirmed: confirmedItems.length,
          target: TARGET_ITEMS
        },
        'ebay:batch:start'
      );
      
      // Fetch details for this batch in parallel
      const batchPromises = batch.map(itemId => 
        fetchItemDetails(itemId, accessToken)
          .catch(error => {
            // Circuit breaker errors should propagate
            if (error.code === 'CIRCUIT_BREAKER_OPEN') {
              throw error;
            }
            // Other errors return null (item discarded)
            return null;
          })
      );
      
      const batchDetails = await Promise.all(batchPromises);
      detailCallsMade += batch.length;
      
      // Filter batch: check shipping for each item
      for (const itemDetails of batchDetails) {
        if (!itemDetails) {
          // Item fetch failed (already logged in fetchItemDetails)
          discardReasons['FETCH_FAILED'] = (discardReasons['FETCH_FAILED'] || 0) + 1;
          continue;
        }
        
        // Apply shipping filter
        const filterResult = determineShippingToIsrael(itemDetails);
        
        if (filterResult.shipsToIsrael) {
          // Item passes filter - add to confirmed list
          confirmedItems.push({ itemDetails, filterResult });
          
          logger.debug(
            {
              service: 'ebay-official',
              itemId: itemDetails.itemId,
              title: itemDetails.title?.substring(0, 50),
              reason: filterResult.reason,
              confirmed: confirmedItems.length
            },
            'ebay:item:confirmed'
          );
          
          // Check if we've reached the target
          if (confirmedItems.length >= TARGET_ITEMS) {
            stoppedEarly = true;
            break;
          }
        } else {
          // Item failed filter - discard
          const reason = filterResult.reason;
          discardReasons[reason] = (discardReasons[reason] || 0) + 1;
          
          logger.debug(
            {
              service: 'ebay-official',
              itemId: itemDetails.itemId,
              title: itemDetails.title?.substring(0, 50),
              reason: reason,
              discarded: true
            },
            'ebay:item:discarded'
          );
        }
      }
      
      // Move to next batch
      itemIndex = batchEndIndex;
      
      // Stop if we've reached the target
      if (confirmedItems.length >= TARGET_ITEMS) {
        stoppedEarly = true;
        break;
      }
    }
    
    const detailsFetchLatencyMs = Date.now() - detailsStartTime;
    
    logger.info(
      {
        service: 'ebay-official',
        phase: 'details-fetch-complete',
        detailCallsMade,
        itemsConfirmed: confirmedItems.length,
        itemsDiscarded: detailCallsMade - confirmedItems.length,
        stoppedEarly,
        latencyMs: detailsFetchLatencyMs,
        discardReasons
      },
      'ebay:details-fetch:complete'
    );
    
    // ========================================================================
    // PHASE 3: NORMALIZE CONFIRMED ITEMS
    // ========================================================================
    
    const normalizationStartTime = Date.now();
    
    logger.info(
      {
        service: 'ebay-official',
        phase: 'normalization-start',
        itemCount: confirmedItems.length
      },
      'ebay:normalize:start'
    );
    
    // Normalize all confirmed items in parallel
    const normalizationPromises = confirmedItems.map(({ itemDetails, filterResult }) => 
      normalizeEbayItem(itemDetails, filterResult)
    );
    
    const normalizedItems = await Promise.all(normalizationPromises);
    
    // Filter out null items (normalization failures)
    const items = normalizedItems.filter(item => item !== null);
    
    const normalizationLatencyMs = Date.now() - normalizationStartTime;
    
    logger.info(
      {
        service: 'ebay-official',
        phase: 'normalization-complete',
        itemsNormalized: items.length,
        latencyMs: normalizationLatencyMs
      },
      'ebay:normalize:complete'
    );
    
    // ========================================================================
    // PHASE 4: CREATE RESPONSE WITH TELEMETRY
    // ========================================================================
    
    const filterStats = {
      detailCallsMade,
      itemsConfirmed: confirmedItems.length,
      itemsDiscarded: detailCallsMade - confirmedItems.length,
      stoppedEarly,
      discardReasons,
      searchLatencyMs,
      detailsFetchLatencyMs,
      normalizationLatencyMs
    };
    
    const telemetry = createTelemetry({ cleanSearch, country, page }, startTime, filterStats);

    logger.info(
      {
        service: 'ebay-official',
        status: 200,
        itemsReturned: items.length,
        ...telemetry,
      },
      'ebay:search:success'
    );

    return {
      status: 200,
      raw: rawData,
      items: items,
      telemetry: telemetry,
    };
    
  } catch (error) {
    const telemetry = createTelemetry({ cleanSearch, country, page }, startTime);

    logger.error(
      {
        service: 'ebay-official',
        error: error.message,
        code: error.code,
        ...telemetry,
      },
      'ebay:search:error'
    );

    // Map different error types to AppError
    if (error instanceof AppError) {
      throw error;
    }

    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay API circuit breaker is open', {
        service: 'ebay-official',
        reason: 'circuit_breaker_open',
      });
    }

    if (error.message.includes('timeout') || error.name === 'AbortError') {
      throw new AppError('UPSTREAM_ERROR', 503, 'eBay API request timeout', {
        service: 'ebay-official',
        reason: 'timeout',
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'eBay API request failed', {
      service: 'ebay-official',
      reason: 'network_error',
      message: error.message,
    });
  }
}

/**
 * Get eBay product details via Official API
 * @param {Object} params - Detail parameters
 * @param {string} params.itemId - eBay item ID (required)
 * @param {string} [params.country='US'] - Country code
 * @returns {Promise<{status: number, raw: Object, item: Object, telemetry: Object}>}
 */
async function details({ itemId, country = 'US' }) {
  logger.info(
    {
      service: 'ebay-official',
      itemId,
      country,
    },
    'ebay:details:not-implemented'
  );

  // Phase 4: Details endpoint not yet implemented
  // Will be added if needed based on usage patterns
  throw new AppError(
    'SERVICE_UNAVAILABLE',
    503,
    'eBay Official API details endpoint not yet implemented',
    {
      service: 'ebay-official',
      endpoint: 'details',
      reason: 'not_implemented',
      hint: 'Details endpoint will be implemented if frontend requires it',
    }
  );
}

/**
 * Health check eBay Official API connectivity
 * @returns {Promise<{status: string, latency: number}>}
 */
async function health() {
  const startTime = Date.now();

  if (!ebayConfig.enabled) {
    return {
      status: 'disabled',
      latency: 0,
      message: 'eBay Official API is disabled via configuration',
      service: 'ebay_official_api',
      phase: 4,
    };
  }

  if (!ebayConfig.clientId || !ebayConfig.clientSecret) {
    return {
      status: 'unavailable',
      latency: 0,
      message: 'eBay OAuth credentials not configured',
      service: 'ebay_official_api',
      phase: 4,
    };
  }

  try {
    // Get OAuth token (will use cached if available)
    const accessToken = await getAccessToken();

    // Make lightweight test request
    const queryParams = new URLSearchParams();
    queryParams.set('q', 'test');
    queryParams.set('limit', '5');

    const response = await httpClient.get(
      `/buy/browse/v1/item_summary/search?${queryParams.toString()}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
        },
      }
    );

    const latency = Date.now() - startTime;
    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';

    logger.info(
      {
        service: 'ebay-official',
        status,
        latency,
        httpStatus: response.status,
      },
      'ebay:health:check'
    );

    return {
      status,
      latency,
      httpStatus: response.status,
      service: 'ebay_official_api',
      phase: 4,
    };
  } catch (error) {
    const latency = Date.now() - startTime;

    logger.error(
      {
        service: 'ebay-official',
        error: error.message,
        latency,
      },
      'ebay:health:error'
    );

    return {
      status: 'unavailable',
      latency,
      error: error.message,
      service: 'ebay_official_api',
      phase: 4,
    };
  }
}

export { search, details, health };
