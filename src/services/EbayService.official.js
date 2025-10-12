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
    const translate = new Translate({
      projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
      keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    });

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
 * @param {Object} item - Raw eBay item
 * @returns {Promise<Object>} Normalized product with Hebrew translation
 */
async function normalizeEbayItem(item) {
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
    const shippingIncluded = Boolean(item.shippingOptions && item.shippingOptions.length > 0);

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

    return {
      url: url,
      title: title,
      titleHebrew: titleHebrew,
      image: image,
      price: price,
      currency: currency,
      priceILS: priceILS,
      id: itemId,
      source: 'ebay',
      condition: condition,
      seller: seller,
      shippingIncluded: shippingIncluded,
      deliveryCountry: ebayConfig.deliveryCountry,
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
 * Create telemetry metadata
 * @param {Object} params - Request parameters
 * @param {number} startTime - Request start timestamp
 * @returns {Object} Telemetry object
 */
function createTelemetry(params, startTime) {
  return {
    cleanSearchLength: params.cleanSearch?.length || 0,
    country: params.country,
    page: params.page,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
    phase: 4,
    service: 'ebay_official_api',
  };
}

/**
 * Search eBay marketplace via Official Buy/Browse API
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

    // Calculate offset for pagination
    const limit = 50;
    const offset = (page - 1) * limit;

    // Build query parameters for eBay Browse API
    const queryParams = new URLSearchParams();
    queryParams.set('q', normalizedCleanSearch);
    queryParams.set('limit', String(limit));
    queryParams.set('offset', String(offset));
    
    // Add delivery country filter
    if (ebayConfig.deliveryCountry) {
      queryParams.set('filter', `deliveryCountry:${ebayConfig.deliveryCountry}`);
    }

    const url = `/buy/browse/v1/item_summary/search?${queryParams.toString()}`;

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${ebayConfig.baseUrl}${url}`;
      logger.info(
        {
          provider: 'ebay-official',
          method: 'GET',
          fullUrl: fullUrl,
          marketplaceId: ebayConfig.marketplaceId,
          language: ebayConfig.language,
          deliveryCountry: ebayConfig.deliveryCountry,
          params: {
            q: normalizedCleanSearch,
            limit: String(limit),
            offset: String(offset),
          },
        },
        '[DEBUG] Outbound eBay Official API request'
      );
    }

    logger.debug(
      {
        service: 'ebay-official',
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

    // Debug logging for error responses
    if (response.status >= 400 && config.features.marketDebug) {
      const responseKeys = rawData && typeof rawData === 'object' ? Object.keys(rawData) : [];

      let hint = 'Check API status and request parameters';
      if (response.status === 401) {
        hint = '401: Invalid or expired OAuth token';
      } else if (response.status === 403) {
        hint = '403: Insufficient permissions or invalid marketplace ID';
      } else if (response.status === 404) {
        hint = 'Wrong path — check eBay API endpoint';
      }

      logger.error(
        {
          provider: 'ebay-official',
          status: response.status,
          responseTopLevelKeys: responseKeys,
          hint: hint,
        },
        '[DEBUG] eBay API error response'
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

    // Extract items from response
    let rawItems = [];
    if (rawData && Array.isArray(rawData.itemSummaries)) {
      rawItems = rawData.itemSummaries;
    }

    console.log(`[EBAY-OFFICIAL] URL: ${ebayConfig.baseUrl}${url}`);
    console.log(`[EBAY-OFFICIAL] Raw count: ${rawItems.length}`);
    if (rawItems.length > 0) {
      const firstItem = rawItems[0];
      const title = firstItem.title || 'No title';
      const itemId = firstItem.itemId || 'No itemId';
      console.log(`[EBAY-OFFICIAL] First item: "${title}" (ID: ${itemId})`);
    }

    // Normalize items with Hebrew translation (parallel processing)
    const normalizedItemsPromises = rawItems.map(item => normalizeEbayItem(item));
    const normalizedItems = await Promise.all(normalizedItemsPromises);

    // Filter out null items
    const items = normalizedItems.filter(item => item !== null);

    // Debug logging for extraction
    if (config.features.marketDebug) {
      logger.info(
        {
          service: 'ebay-official',
          debugMode: true,
          extraction: {
            rawItemCount: rawItems.length,
            normalizedItemCount: items.length,
            firstItemTitle: items[0]?.title || 'no_items',
            firstItemTitleHebrew: items[0]?.titleHebrew || 'no_translation',
          },
        },
        'ebay:debug:extraction'
      );
    }

    const telemetry = createTelemetry({ cleanSearch, country, page }, startTime);

    logger.info(
      {
        service: 'ebay-official',
        status: response.status,
        itemsFound: items.length,
        ...telemetry,
      },
      'ebay:search:success'
    );

    return {
      status: response.status,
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
