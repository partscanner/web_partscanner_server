/**
 * eBay Service - Official Buy/Browse API Integration
 * 
 * Implements Official eBay Developer Program APIs using OAuth 2.0 Client Credentials flow.
 * No RapidAPI dependencies - direct integration with api.ebay.com endpoints.
 * 
 * Key Features:
 * - OAuth 2.0 Client Credentials token management with automatic refresh
 * - Proper eBay Browse API headers (Authorization, X-EBAY-C-MARKETPLACE-ID)
 * - Localization support (Accept-Language, X-EBAY-C-ENDUSERCTX)
 * - Automatic retry logic with circuit breaker protection
 * - Hebrew translation integration for Israel marketplace
 * 
 * Architecture: Services (IO execution only)
 * Dependencies: utils/http, config/env, Google Translate
 * Used by: MarketplacesManager
 * 
 * @module services/EbayService.official
 */

import { createHttpClient, withRetries, withLogging } from '../utils/http.js';
import { withCircuitBreaker } from '../utils/circuitBreaker.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';
import { v2 as translateV2 } from '@google-cloud/translate';
import { convertCurrency } from '../utils/currency.js';
import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
import { normalizeCondition } from '../utils/price.js';

// eBay Official API configuration from centralized config
const ebayConfig = config.ebay;

// OAuth token cache (in-memory) with automatic refresh
let tokenCache = {
  accessToken: null,
  expiresAt: 0, // Timestamp when token expires
  tokenType: null,
};

/**
 * Startup diagnostics - log configuration without exposing secrets
 */
console.log('[EBAY-OFFICIAL] Official API Configuration:');
console.log(`  Service Enabled: ${ebayConfig.enabled}`);
console.log(`  Client ID: ${ebayConfig.clientId ? 'SET' : 'NOT SET'}`);
console.log(`  Client Secret: ${ebayConfig.clientSecret ? 'SET' : 'NOT SET'}`);
console.log(`  OAuth Token URL: ${ebayConfig.tokenUrl}`);
console.log(`  Browse API Base: ${ebayConfig.baseUrl}`);
console.log(`  OAuth Scope: ${ebayConfig.scope}`);
console.log(`  Marketplace ID: ${ebayConfig.marketplaceId}`);
console.log(`  Delivery Country: ${ebayConfig.deliveryCountry}`);
console.log(`  Language: ${ebayConfig.language}`);
console.log(`  Timeout: ${ebayConfig.timeoutMs}ms`);
console.log(`  Retries: ${ebayConfig.retries}`);
console.log(`  Target Items: ${ebayConfig.targetItems}`);
console.log(`  Max Concurrent: ${ebayConfig.maxConcurrent}`);

// EPN Affiliate tracking status
if (ebayConfig.epnCampaignId) {
  console.log('[EBAY-OFFICIAL] 🔗 EPN Affiliate: ENABLED');
  console.log(`  Campaign ID: ${ebayConfig.epnCampaignId}`);
  console.log(`  Custom ID: ${ebayConfig.epnCustomId || 'NOT SET (optional)'}`);
} else {
  console.log('[EBAY-OFFICIAL] 🔗 EPN Affiliate: DISABLED (no EPN_CAMPAIGN_ID)');
}

// Validate configuration at startup
if (!ebayConfig.clientId || !ebayConfig.clientSecret) {
  console.error('[EBAY-OFFICIAL] ❌ Missing OAuth credentials - service will fail');
} else {
  console.log('[EBAY-OFFICIAL] ✅ OAuth credentials configured');
}

// Note: Use shared currency utility instead of local conversion function
// This ensures eBay uses the same exchange rates as Amazon for consistency

/**
 * Translate text to Hebrew using Google Translate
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
    return text; // Fallback to original text
  }

  try {
    const { Translate } = translateV2;
    
    // Prepare credentials configuration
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
 * Get OAuth 2.0 Application Access Token using Client Credentials flow
 * Implements automatic caching and refresh as per eBay Developer Program specs
 * 
 * @returns {Promise<string>} Access token
 * @throws {AppError} If authentication fails
 */
async function getAccessToken() {
  // Check if we have a valid cached token (with buffer for refresh)
  const now = Date.now();
  const bufferMs = 300 * 1000; // 5 minute buffer before expiry
  
  if (tokenCache.accessToken && tokenCache.expiresAt > (now + bufferMs)) {
    logger.debug(
      {
        service: 'ebay-official',
        expiresIn: Math.floor((tokenCache.expiresAt - now) / 1000),
      },
      'oauth:using-cached-token'
    );
    return tokenCache.accessToken;
  }

  // Request new token using Official eBay OAuth API
  logger.info(
    {
      service: 'ebay-official',
      reason: tokenCache.accessToken ? 'token_expired' : 'no_token',
    },
    'oauth:requesting-new-token'
  );

  try {
    // Create Basic Auth header for Client Credentials flow
    const credentials = Buffer.from(`${ebayConfig.clientId}:${ebayConfig.clientSecret}`).toString('base64');

    // Build OAuth request body as per eBay specification
    const body = new URLSearchParams();
    body.set('grant_type', 'client_credentials');
    body.set('scope', ebayConfig.scope);

    logger.debug(
      {
        service: 'ebay-official',
        tokenUrl: ebayConfig.tokenUrl,
        scope: ebayConfig.scope,
        grantType: 'client_credentials',
      },
      'oauth:request-start'
    );

    // Make OAuth token request to Official eBay API
    const response = await fetch(ebayConfig.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${credentials}`,
        'Accept': 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(ebayConfig.timeoutMs),
    });

    // Handle OAuth errors with detailed logging
    if (!response.ok) {
      const errorText = await response.text();
      let errorObj = {};
      
      try {
        errorObj = JSON.parse(errorText);
      } catch (parseError) {
        errorObj = { raw_error: errorText };
      }

      logger.error(
        {
          service: 'ebay-official',
          status: response.status,
          error: errorObj.error || 'unknown',
          errorDescription: errorObj.error_description || errorText,
          tokenUrl: ebayConfig.tokenUrl,
        },
        'oauth:token-request-failed'
      );

      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        `eBay OAuth (client credentials) failed: ${errorObj.error || 'unknown error'}`,
        {
          service: 'ebay-official',
          reason: 'oauth_failed',
          status: response.status,
          errorDetails: errorObj,
        }
      );
    }

    const tokenData = await response.json();

    // Validate token response structure
    if (!tokenData.access_token || !tokenData.expires_in) {
      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        'eBay OAuth response missing required fields',
        {
          service: 'ebay-official',
          reason: 'invalid_token_response',
          hasAccessToken: Boolean(tokenData.access_token),
          hasExpiresIn: Boolean(tokenData.expires_in),
        }
      );
    }

    // Cache the token with proper expiry handling
    const expiresIn = tokenData.expires_in || 7200; // Default 2 hours per eBay docs
    tokenCache = {
      accessToken: tokenData.access_token,
      expiresAt: Date.now() + (expiresIn * 1000),
      tokenType: tokenData.token_type || 'Application Access Token',
    };

    logger.info(
      {
        service: 'ebay-official',
        expiresIn: expiresIn,
        tokenType: tokenCache.tokenType,
      },
      'oauth:token-obtained'
    );

    return tokenCache.accessToken;
  } catch (error) {
    // Clear cache on error
    tokenCache = { accessToken: null, expiresAt: 0, tokenType: null };

    if (error instanceof AppError) {
      throw error;
    }

    // Handle network/timeout errors
    if (error.name === 'AbortError') {
      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        'eBay OAuth request timeout',
        {
          service: 'ebay-official',
          reason: 'oauth_timeout',
          timeoutMs: ebayConfig.timeoutMs,
        }
      );
    }

    logger.error(
      {
        service: 'ebay-official',
        error: error.message,
      },
      'oauth:unexpected-error'
    );

    throw new AppError(
      'SERVICE_UNAVAILABLE',
      503,
      'eBay OAuth request failed',
      {
        service: 'ebay-official',
        reason: 'oauth_network_error',
        error: error.message,
      }
    );
  }
}

/**
 * Create HTTP client configured for eBay Browse API
 */
const baseClient = createHttpClient({
  timeoutMs: ebayConfig.timeoutMs,
  baseURL: ebayConfig.baseUrl,
  headers: {
    'Accept': 'application/json',
    'User-Agent': 'CarParts-eBay-Official/1.0',
  },
});

const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: ebayConfig.retries,
      baseDelayMs: 1000,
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
 * Build proper eBay Browse API headers according to Developer Program specs
 * Includes EPN affiliate tracking when configured
 * 
 * @param {string} accessToken - OAuth access token
 * @returns {Object} Headers object for Browse API calls
 */
function buildBrowseHeaders(accessToken) {
  const headers = {
    // Required: OAuth Bearer token
    'Authorization': `Bearer ${accessToken}`,
    // Required: Marketplace identification
    'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
    // Optional: Preferred response language
    'Accept-Language': ebayConfig.language,
  };

  // Build X-EBAY-C-ENDUSERCTX with multiple context values
  // Format: key1=value1,key2=value2 (comma-separated, no spaces)
  const contextParts = [];
  
  // Add buyer location context for localized results
  if (ebayConfig.deliveryCountry) {
    contextParts.push(`contextualLocation=${ebayConfig.deliveryCountry}`);
  }
  
  // Add EPN affiliate tracking (if configured)
  if (ebayConfig.epnCampaignId) {
    contextParts.push(`affiliateCampaignId=${ebayConfig.epnCampaignId}`);
    
    // Optional: Add custom tracking ID for granular attribution
    if (ebayConfig.epnCustomId) {
      contextParts.push(`affiliateReferenceId=${ebayConfig.epnCustomId}`);
    }
  }
  
  // Set combined context header
  if (contextParts.length > 0) {
    headers['X-EBAY-C-ENDUSERCTX'] = contextParts.join(',');
  }

  return headers;
}

/**
 * Normalize eBay item to exact Amazon DTO format
 * CANONICAL DTO REFERENCE (must match Amazon exactly):
 * {
 *   url: string,
 *   title: string,
 *   titleHebrew: string, 
 *   image: string|null,
 *   price: number|null,        // ⚠️ NUMBER not string
 *   currency: string,
 *   priceILS: number|null,     // ⚠️ Must be calculated using convertCurrency
 *   id: string,
 *   source: string,
 *   deliveryCountry: string,
 *   shipsToIsrael: boolean,    // ⚠️ Required by frontend
 *   shippingStatus: string,    // ⚠️ Required by frontend
 *   deliveryPhrase: string|null // ⚠️ Required by frontend
 * }
 * 
 * @param {Object} item - Raw eBay Browse API item
 * @returns {Promise<Object>} Normalized item matching Amazon DTO exactly
 */
async function normalizeEbayItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Extract core fields from eBay Browse API response
    const itemId = item.itemId || item.legacyItemId || null;
    const title = item.title || '';
    // Prefer itemAffiliateWebUrl for EPN attribution (returned when affiliate headers sent)
    // Falls back to itemWebUrl if affiliate tracking not configured
    const url = item.itemAffiliateWebUrl || item.itemWebUrl || null;
    const image = item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl || null;
    
    // ⚠️ CRITICAL: Price must be NUMBER not string (Amazon DTO requirement)
    const rawPrice = item.price?.value || item.currentBidPrice?.value || null;
    const price = rawPrice ? (typeof rawPrice === 'number' ? rawPrice : parseFloat(rawPrice)) : null;
    
    const currency = item.price?.currency || item.currentBidPrice?.currency || 'USD';
    const rawCondition = item.condition || item.conditionId || null;
    const condition = normalizeCondition(rawCondition);
    const seller = item.seller?.username || null;
    
    // ⚠️ CRITICAL: sellerRating must be NUMBER not string (Amazon DTO requirement)
    const rawSellerRating = item.seller?.feedbackPercentage || null;
    const sellerRating = rawSellerRating ? (typeof rawSellerRating === 'number' ? rawSellerRating : parseFloat(rawSellerRating)) : null;

    // Validate required fields
    if (!url || !title || !itemId) {
      return null;
    }

    // Translate title to Hebrew for Israel marketplace
    const titleHebrew = await translateToHebrew(title);

    // ⚠️ CRITICAL: Use same currency conversion as Amazon (convertCurrency from utils/currency.js)
    let priceILS = null;
    if (price && typeof price === 'number') {
      if (currency === 'ILS') {
        priceILS = price;
      } else {
        priceILS = convertCurrency(price, currency, 'ILS');
      }
    }

    // Extract shipping information with proper types
    const shippingOptions = item.shippingOptions || [];
    const rawShippingCost = shippingOptions[0]?.shippingCost?.value || null;
    
    // ⚠️ CRITICAL: shippingCost must be NUMBER not string (Amazon DTO requirement)
    const shippingCost = rawShippingCost ? (typeof rawShippingCost === 'number' ? rawShippingCost : parseFloat(rawShippingCost)) : null;
    
    const shippingCostType = shippingOptions[0]?.shippingCostType || null;
    const freeShipping = shippingCostType === 'FREE' || shippingCost === 0;

    // ⚠️ AMAZON DTO COMPATIBILITY: Add required shipping fields to match Amazon structure
    // Phase 7: Translate to Hebrew and convert embedded prices to ILS
    
    // Construct shipping status (English)
    let shippingStatusText = freeShipping 
      ? 'Free shipping available' 
      : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');

    // Convert embedded prices to ILS (before translation)
    try {
      shippingStatusText = replaceMonetaryAmountWithILS(
        shippingStatusText,
        convertCurrency
      );
    } catch (error) {
      logger.warn(
        {
          error: error.message,
          field: 'shippingStatus',
        },
        'ebay:shipping:price-conversion:failed'
      );
    }

    // Translate to Hebrew
    let shippingStatus = shippingStatusText;
    try {
      shippingStatus = await translateToHebrew(shippingStatusText);
    } catch (error) {
      logger.warn(
        {
          error: error.message,
          field: 'shippingStatus',
        },
        'ebay:shipping:translation:failed'
      );
    }

    const deliveryPhrase = null; // eBay doesn't provide delivery estimates like Amazon
    const shipsToIsrael = false; // Conservative default - most eBay items don't ship to Israel

    return {
      // ⚠️ CANONICAL AMAZON DTO STRUCTURE - DO NOT CHANGE ORDER OR TYPES
      url,                    // string
      title,                  // string
      titleHebrew,           // string
      image,                 // string|null
      price,                 // number|null ⚠️ NOT string
      currency,              // string
      priceILS,              // number|null ⚠️ Calculated with convertCurrency
      id: itemId,            // string
      source: 'ebay',        // string
      deliveryCountry: ebayConfig.deliveryCountry, // string
      
      // ⚠️ REQUIRED BY AMAZON DTO - Frontend expects these fields
      shipsToIsrael,         // boolean ⚠️ NOT missing
      shippingStatus,        // string ⚠️ NOT missing  
      deliveryPhrase,        // string|null ⚠️ NOT missing
      condition,             // string|null - Normalized condition

      // Backward compatibility: Keep metadata.condition for one release cycle
      metadata: {
        condition: rawCondition, // DEPRECATED: Use top-level condition instead
      },
    };
  } catch (error) {
    logger.warn(
      {
        service: 'ebay-official',
        error: error.message,
        itemId: item?.itemId || item?.legacyItemId,
      },
      'ebay:normalize-item:error'
    );
    return null;
  }
}

/**
 * Create telemetry metadata for API calls
 * @param {Object} params - Request parameters
 * @param {number} startTime - Request start timestamp
 * @returns {Object} Telemetry object
 */
function createTelemetry(params, startTime) {
  return {
    service: 'ebay_official_api',
    cleanSearchLength: params.cleanSearch?.length || 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
    marketplace: ebayConfig.marketplaceId,
    deliveryCountry: ebayConfig.deliveryCountry,
    language: ebayConfig.language,
  };
}

/**
 * Search eBay marketplace via Official Buy/Browse API
 * @param {Object} params - Search parameters
 * @param {string} params.cleanSearch - Clean search query (required)
 * @param {string} [params.country='US'] - Country code (for compatibility)
 * @param {number} [params.page=1] - Page number  
 * @param {string} [params.correlationId] - Request correlation ID
 * @returns {Promise<{status: number, raw: Object, items: Array, telemetry: Object}>}
 */
async function search({ cleanSearch, country = 'US', page = 1, correlationId }) {
  const startTime = Date.now();

  // Log incoming request with correlation ID
  if (correlationId) {
    logger.info(
      {
        service: 'ebay-official',
        correlationId,
        cleanSearch: cleanSearch,
        page,
      },
      'ebay:search:start'
    );
  }

  // Check if service is enabled
  if (!ebayConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay Official API is disabled', {
      service: 'ebay-official',
      reason: 'MARKET_EBAY_ENABLED=false',
    });
  }

  // Validate OAuth credentials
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
    // Normalize search query (remove non-ASCII, collapse whitespace)
    const normalizedCleanSearch = cleanSearch
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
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

    // Build Browse API query parameters
    const limit = Math.min(ebayConfig.targetItems * 2, 100); // Get extra items for filtering
    const offset = (page - 1) * limit;

    const queryParams = new URLSearchParams();
    queryParams.set('q', normalizedCleanSearch);
    queryParams.set('limit', String(limit));
    queryParams.set('offset', String(offset));
    
    // Add delivery country filter when supported
    if (ebayConfig.deliveryCountry) {
      queryParams.set('filter', `deliveryCountry:${ebayConfig.deliveryCountry}`);
    }

    const url = `/buy/browse/v1/item_summary/search?${queryParams.toString()}`;

    // Build proper eBay Browse API headers
    const headers = buildBrowseHeaders(accessToken);

    logger.debug(
      {
        service: 'ebay-official',
        url: `${ebayConfig.baseUrl}${url}`,
        headers: Object.keys(headers),
        limit,
        offset,
      },
      'ebay:browse-api:request'
    );

    // Make Browse API request
    const response = await httpClient.get(url, { headers });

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
      throw new AppError(
        'UPSTREAM_ERROR',
        502,
        'eBay Browse API response invalid',
        {
          service: 'ebay-official',
          reason: 'json_parse_error',
          error: parseError.message,
        }
      );
    }

    // Handle API errors (including 401 token expiry)
    if (response.status >= 400) {
      // Clear token cache on 401 (unauthorized) for automatic refresh
      if (response.status === 401) {
        tokenCache = { accessToken: null, expiresAt: 0, tokenType: null };
        logger.warn(
          { service: 'ebay-official' },
          'ebay:token-invalidated:will-refresh-next-request'
        );
      }

      throw new AppError(
        'UPSTREAM_ERROR',
        response.status >= 500 ? 502 : 400,
        `eBay Browse API error: ${response.status}`,
        {
          service: 'ebay-official',
          status: response.status,
          reason: response.status >= 500 ? 'server_error' : 'client_error',
          responseData: rawData,
        }
      );
    }

    // Extract items from Browse API response
    const rawItems = rawData?.itemSummaries || [];

    // Normalize items in parallel (limit to target count)
    const itemsToProcess = rawItems.slice(0, ebayConfig.targetItems);
    const normalizedItems = await Promise.all(
      itemsToProcess.map(item => normalizeEbayItem(item))
    );

    // Filter out null items (normalization failures)
    const items = normalizedItems.filter(item => item !== null);

    const telemetry = createTelemetry({ cleanSearch, country, page }, startTime);

    logger.info(
      {
        service: 'ebay-official',
        status: 200,
        rawItemsFound: rawItems.length,
        itemsReturned: items.length,
        correlationId,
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
        correlationId,
        ...telemetry,
      },
      'ebay:search:error'
    );

    // Re-throw AppErrors (already properly formatted)
    if (error instanceof AppError) {
      throw error;
    }

    // Handle circuit breaker
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'eBay API circuit breaker is open', {
        service: 'ebay-official',
        reason: 'circuit_breaker_open',
      });
    }

    // Handle timeouts
    if (error.name === 'AbortError' || error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'eBay API request timeout', {
        service: 'ebay-official',
        reason: 'timeout',
      });
    }

    // Generic network errors
    throw new AppError('UPSTREAM_ERROR', 503, 'eBay API request failed', {
      service: 'ebay-official',
      reason: 'network_error',
      message: error.message,
    });
  }
}

/**
 * Health check for eBay Official API connectivity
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
    };
  }

  if (!ebayConfig.clientId || !ebayConfig.clientSecret) {
    return {
      status: 'unavailable',
      latency: 0,
      message: 'eBay OAuth credentials not configured',
      service: 'ebay_official_api',
    };
  }

  try {
    // Test OAuth token retrieval
    const accessToken = await getAccessToken();

    // Make lightweight Browse API test request
    const queryParams = new URLSearchParams();
    queryParams.set('q', 'test');
    queryParams.set('limit', '1');

    const headers = buildBrowseHeaders(accessToken);
    
    const response = await httpClient.get(
      `/buy/browse/v1/item_summary/search?${queryParams.toString()}`,
      { headers }
    );

    const latency = Date.now() - startTime;
    const status = response.status >= 200 && response.status < 400 ? 'ok' : 'error';

    return {
      status,
      latency,
      httpStatus: response.status,
      service: 'ebay_official_api',
      marketplace: ebayConfig.marketplaceId,
      deliveryCountry: ebayConfig.deliveryCountry,
    };
  } catch (error) {
    const latency = Date.now() - startTime;

    return {
      status: 'unavailable',
      latency,
      error: error.message,
      service: 'ebay_official_api',
    };
  }
}

// Export the official eBay API service
export { search, health };