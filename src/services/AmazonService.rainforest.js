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
import { v2 as translateV2 } from '@google-cloud/translate';

// Rainforest API configuration from environment
const rainforestConfig = {
  enabled: config.amazon.enabled, // Use same enable flag as Amazon
  apiKey: process.env.RAINFOREST_API_KEY || '',
  host: 'rainforest2.p.rapidapi.com',  // Correct RapidAPI host
  baseUrl: 'https://rainforest2.p.rapidapi.com',  // Correct base URL
  amazonDomain: process.env.AMAZON_DOMAIN || 'amazon.com',
  language: process.env.AMAZON_LANGUAGE || 'en_US',
  deliveryCountry: process.env.AMAZON_DELIVERY_COUNTRY || 'IL',
  customerLocation: process.env.CUSTOMER_LOCATION || 'Israel',
  currency: process.env.CURRENCY || 'ILS',
  timeoutMs: Number(process.env.AMAZON_TIMEOUT_MS) || 20000,  // Increased to 20s for RapidAPI
  retries: Number(process.env.AMAZON_RETRIES) || 2,
};

// One-time startup logging (always show when enabled)
if (rainforestConfig.enabled && rainforestConfig.apiKey) {
  const maskedKey = maskKey(rainforestConfig.apiKey);
  console.log(
    `[AMAZON-RAINFOREST] Ready – using host ${rainforestConfig.host} (timeout: ${rainforestConfig.timeoutMs}ms)`
  );
  console.log(
    `[AMAZON-RAINFOREST] API key: ${maskedKey}`
  );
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

/**
 * Convert USD price to ILS
 * Uses hardcoded conversion rate (Phase 3)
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
        service: 'amazon-rainforest',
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
        service: 'amazon-rainforest',
        originalLength: text.length,
        translatedLength: translation.length,
      },
      'hebrew-translation:success'
    );

    return translation.trim();
  } catch (error) {
    logger.warn(
      {
        service: 'amazon-rainforest',
        error: error.message,
        textLength: text.length,
      },
      'hebrew-translation:failed:using-original-text'
    );
    return text; // Fallback to original text on error
  }
}

/**
 * Normalize Rainforest product item to standard marketplace format
 * 
 * @param {Object} item - Raw Rainforest product
 * @returns {Promise<Object>} Normalized product with Hebrew translation
 */
async function normalizeRainforestItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Extract fields with null safety
    const url = item.link || null;
    const title = item.title || '';
    const image = item.image || null;
    const price = item.price?.value || null;
    const currency = item.price?.currency || 'USD';
    const asin = item.asin || null;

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
      id: asin,
      source: 'amazon',
      deliveryCountry: rainforestConfig.deliveryCountry,
    };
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
 * This replaces Axios to avoid RapidAPI gateway transformation issues
 * 
 * @param {string} path - Request path with query parameters
 * @returns {Promise<{status: number, data: any}>}
 */
function makeRainforestRequest(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: rainforestConfig.host,
      path: path,
      method: 'GET',
      headers: {
        'X-RapidAPI-Key': rainforestConfig.apiKey,
        'X-RapidAPI-Host': rainforestConfig.host,
        'User-Agent': 'RainforestFix/1.0',
        'Accept': 'application/json',
      },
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
    phase: 3,
    service: 'rainforest_api',
  };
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
    // Note: language and country are optional parameters for filtering/localization

    const url = `/request?${queryParams.toString()}`;  // Correct endpoint

    // Debug logging before request (MARKET_DEBUG=true)
    if (config.features.marketDebug) {
      const fullUrl = `${rainforestConfig.baseUrl}${url}`;
      logger.info(
        {
          provider: 'amazon-rainforest',
          method: 'GET',
          fullUrl: fullUrl,
          'x-rapidapi-host': rainforestConfig.host,
          apiKeyLast4: maskKey(rainforestConfig.apiKey),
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

    // Normalize items with Hebrew translation (parallel processing)
    const normalizedItemsPromises = rawItems.map(item => normalizeRainforestItem(item));
    const normalizedItems = await Promise.all(normalizedItemsPromises);

    // Filter out null items
    const items = normalizedItems.filter(item => item !== null);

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

    const telemetry = createTelemetry({ cleanSearch, country, page }, startTime);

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
    const telemetry = createTelemetry({ cleanSearch, country, page }, startTime);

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
 * @param {string} [params.country='US'] - Country code
 * @returns {Promise<{status: number, raw: Object, item: Object, telemetry: Object}>}
 */
async function details({ asin, country = 'US' }) {
  logger.info(
    {
      service: 'amazon-rainforest',
      asin,
      country,
    },
    'rainforest:details:not-implemented'
  );

  // Phase 3: Details endpoint not yet implemented
  // Will be added if needed based on usage patterns
  throw new AppError(
    'SERVICE_UNAVAILABLE',
    503,
    'Rainforest API details endpoint not yet implemented',
    {
      service: 'amazon-rainforest',
      endpoint: 'details',
      reason: 'not_implemented',
      hint: 'Details endpoint will be implemented if frontend requires it',
    }
  );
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
