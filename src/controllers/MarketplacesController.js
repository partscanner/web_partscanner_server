/**
 * Marketplaces Controller - Handles marketplace configuration and aggregated search
 *
 * Phase 08: Fully refactored to use architecture-compliant translation flow
 *
 * Responsibilities:
 * - Handle POST /api/marketplaces for aggregated marketplace search
 * - Expose enabled/disabled status of marketplace providers (GET /api/marketplaces)
 * - Orchestrate translation (dictionary → GoogleTranslatorService) and cleanSearch building
 * - Return normalized responses with proper HTTP status codes
 * - NEVER expose secrets, API keys, or VIN data
 *
 * Architecture: Controllers (request orchestration)
 * Dependencies: GoogleTranslatorService, MarketplacesManager, cleanSearch, lang, partsDictionary
 * Used by: Frontend for marketplace search aggregation and provider discovery
 *
 * @module controllers/MarketplacesController
 */

import { logger } from '../utils/logger.js';
import { isEnglish } from '../utils/lang.js';
import { buildCleanSearch } from '../utils/cleanSearch.js';
import * as GoogleTranslatorService from '../services/GoogleTranslatorService.js';
import { translateFromDict } from '../utils/partsDictionary.js';
import { aggregateMarketplaces } from '../managers/MarketplacesManager.js';
import { config } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import { logMarketplaceSearchMongo } from '../services/MongoMarketplaceLogService.js';

/**
 * Convert environment variable to boolean
 * @param {string} envValue - Environment variable value
 * @param {boolean} defaultValue - Default value if undefined
 * @returns {boolean} Boolean representation
 */
function toBool(envValue, defaultValue = true) {
  if (envValue === undefined) return defaultValue;
  return String(envValue).toLowerCase() !== 'false';
}

/**
 * Build provider-agnostic providers map for Firebase logging
 * @param {Object} results - Results object keyed by provider
 * @param {Object} errors - Errors object keyed by provider
 * @returns {Object} Providers map with enabled/itemCount/error status
 * @private
 */
function buildProvidersMap(results, errors) {
  const providers = {};
  
  // All known providers (static list for now)
  const allProviders = ['amazon', 'ebay', 'madeinchina', 'temu', 'aliexpress'];
  
  for (const providerId of allProviders) {
    const items = results[providerId] || [];
    const error = errors[providerId];
    
    providers[providerId] = {
      enabled: error !== 'disabled',
      itemCount: items.length,
      errorCode: error && error !== 'disabled' ? 'PROVIDER_ERROR' : null,
      errorMessage: error && error !== 'disabled' ? error : null,
      latencyMs: null,  // Not currently tracked per-provider in aggregation result
    };
  }
  
  return providers;
}

/**
 * Flatten results object into array for Firebase logging
 * @param {Object} results - Results object keyed by provider
 * @returns {Array} Flat array of all items with providerId field
 * @private
 */
function flattenResultsArray(results) {
  const flatResults = [];
  
  for (const [providerId, items] of Object.entries(results)) {
    if (!Array.isArray(items)) continue;
    
    for (const item of items) {
      // Add source field as providerId if not already present
      flatResults.push({
        ...item,
        source: providerId,  // Ensure source field is set
      });
    }
  }
  
  return flatResults;
}

/**
 * Split userQuery into tokens and translate only non-English tokens
 *
 * Mixed-script handling:
 * - Tokenize on whitespace
 * - Detect which tokens are English vs non-English
 * - Translate only non-English tokens (dictionary first, then GoogleTranslator)
 * - Rejoin with spaces
 *
 * @param {string} userQuery - User query that may contain mixed scripts
 * @returns {Promise<{translatedQuery: string, usedTranslation: boolean}>}
 * @throws {AppError} SERVICE_UNAVAILABLE (503) if translation fails
 * @private
 */
async function translateMixedScriptQuery(userQuery) {
  const tokens = userQuery.trim().split(/\s+/);
  const translatedTokens = [];
  let usedTranslation = false;

  for (const token of tokens) {
    if (isEnglish(token)) {
      // Token is English - keep as-is
      translatedTokens.push(token);
    } else {
      // Token is non-English - try dictionary first
      const dictTranslation = translateFromDict(token);
      
      if (dictTranslation) {
        // Dictionary hit
        translatedTokens.push(dictTranslation);
        usedTranslation = true;
        
        logger.debug(
          {
            originalToken: token,
            translatedToken: dictTranslation,
            method: 'dictionary',
          },
          'controller:translate-mixed-script:dict-hit'
        );
      } else {
        // Dictionary miss - use GoogleTranslatorService
        try {
          const googleTranslation = await GoogleTranslatorService.translateToEnglish(token);
          translatedTokens.push(googleTranslation);
          usedTranslation = true;
          
          logger.debug(
            {
              originalToken: token,
              translatedToken: googleTranslation,
              method: 'google-translate',
            },
            'controller:translate-mixed-script:google-hit'
          );
        } catch (error) {
          // Translation service unavailable - throw 503
          logger.error(
            {
              token,
              error: error.message,
            },
            'controller:translate-mixed-script:translation-failed'
          );
          
          throw new AppError(
            'SERVICE_UNAVAILABLE',
            503,
            'Translation service unavailable',
            {
              code: 'TRANSLATION_UNAVAILABLE',
              token,
              originalError: error.message,
            }
          );
        }
      }
    }
  }

  return {
    translatedQuery: translatedTokens.join(' '),
    usedTranslation,
  };
}

/**
 * Get marketplace provider capabilities and configuration
 * GET /api/marketplaces
 *
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 * @returns {Promise<void>}
 */
async function getCapabilities(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id;

  try {
    // Read provider flags from centralized config
    const amazonEnabled = config.amazon.enabled;
    const ebayEnabled = config.ebay.enabled;
    const temuEnabled = config.temu.enabled;
    const aliexpressEnabled = config.aliexpress.enabled;
    const madeinchinaEnabled = config.madeInChina.enabled;

    // Read feature flags from centralized config
    const oemSearchEnabled = config.features.oemSearchEnabled;
    const queryNormalizerEnabled = config.features.queryNormalizerEnabled;
    const marketDebug = config.features.marketDebug;

    // Extract enabled provider IDs
    const enabled = [];
    if (amazonEnabled) enabled.push('amazon');
    if (ebayEnabled) enabled.push('ebay');
    if (temuEnabled) enabled.push('temu');
    if (aliexpressEnabled) enabled.push('aliexpress');
    if (madeinchinaEnabled) enabled.push('madeinchina');

    // Build feature flags for frontend (no internal baseUrls)
    const features = {
      oemSearchEnabled,
      queryNormalizerEnabled,
    };

    // Build environment flags summary (boolean only, no secrets)
    const flags = {
      MARKET_AMAZON_ENABLED: amazonEnabled,
      MARKET_EBAY_ENABLED: ebayEnabled,
      MARKET_TEMU_ENABLED: temuEnabled,
      MARKET_ALI_EXPRESS_ENABLED: aliexpressEnabled,
      MARKET_MADE_IN_CHINA_ENABLED: madeinchinaEnabled,
      MARKET_DEBUG: marketDebug,
    };

    // Build response object (simplified - no internal provider details)
    const response = {
      enabled,
      endpoint: '/api/marketplaces',
      features,
      flags,
    };

    const latency = Date.now() - startTime;

    // Log successful response
    logger.info(
      {
        reqId,
        enabledProviders: enabled,
        enabledCount: enabled.length,
        oemSearchEnabled,
        queryNormalizerEnabled,
        latencyMs: latency,
      },
      'marketplaces-controller:capabilities:success'
    );

    // Return configuration (never cache this - flags can change at runtime)
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(response);
  } catch (error) {
    const latency = Date.now() - startTime;

    logger.error(
      {
        reqId,
        error: error.message,
        latencyMs: latency,
      },
      'marketplaces-controller:capabilities:error'
    );

    // Return safe fallback configuration
    const fallbackResponse = {
      enabled: [],
      endpoint: '/api/marketplaces',
      features: {
        oemSearchEnabled: false,
        queryNormalizerEnabled: false,
      },
      flags: {
        MARKET_AMAZON_ENABLED: false,
        MARKET_EBAY_ENABLED: false,
        MARKET_TEMU_ENABLED: false,
        MARKET_ALI_EXPRESS_ENABLED: false,
        MARKET_MADE_IN_CHINA_ENABLED: false,
        MARKET_DEBUG: false,
      },
    };

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(fallbackResponse);
  }
}

/**
 * Health check for marketplaces configuration endpoint
 * GET /api/marketplaces/health
 *
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 * @returns {Promise<void>}
 */
async function health(req, res, next) {
  try {
    const healthStatus = {
      service: 'marketplaces-config',
      status: 'healthy',
      timestamp: new Date().toISOString(),
    };

    logger.info(
      {
        healthStatus: 'healthy',
      },
      'marketplaces-controller:health:check'
    );

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(healthStatus);
  } catch (error) {
    logger.error(
      {
        error: error.message,
      },
      'marketplaces-controller:health:error'
    );

    next(error);
  }
}

/**
 * Aggregated marketplace search endpoint
 * POST /api/marketplaces
 *
 * Phase 08 flow (architecture-compliant):
 * 1. Detect if userQuery is English using isEnglish()
 * 2. If non-English:
 *    a. Try dictionary lookup first
 *    b. If no dictionary hit, call GoogleTranslatorService
 *    c. On translation failure, throw 503
 * 3. Build canonical cleanSearch using buildCleanSearch()
 * 4. Aggregate marketplace results via manager
 * 5. Return response with aligned telemetry fields
 *
 * @param {Object} req - Express request with validated body
 * @param {Object} req.body - Request body
 * @param {string} req.body.maker - Vehicle manufacturer
 * @param {string} req.body.model - Vehicle model
 * @param {number} req.body.year - Vehicle year
 * @param {string} req.body.userQuery - User's search query (may be non-English)
 * @param {string} [req.body.subModel] - Optional sub-model
 * @param {string} [req.body.engine] - Optional engine code
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 * @returns {Promise<void>}
 */
async function search(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  try {
    // Extract validated input (VIN is explicitly NOT included in schema)
    const { maker, model, year, userQuery, subModel, engine, engineName } = req.body;

    logger.info(
      {
        reqId,
        maker,
        model,
        year,
        hasSubModel: Boolean(subModel),
        hasEngine: Boolean(engine),
        queryLength: userQuery?.length || 0,
      },
      'marketplaces-controller:search:start'
    );

    // Privacy validation - ensure no VIN in any field (strict pattern)
    const allFields = [maker, model, String(year), userQuery, subModel, engine].filter(Boolean);
    const vinSuspicious = allFields.some((field) => {
      if (typeof field !== 'string') return false;
      const cleaned = field.replace(/\s/g, '').toUpperCase();
      return (
        /^[A-HJ-NPR-Z0-9]{17}$/i.test(cleaned) || // Standard 17-char VIN
        /^[A-HJ-NPR-Z0-9]{15,16}$/i.test(cleaned) || // Shorter VIN variants
        (/VIN/i.test(field) && /[A-HJ-NPR-Z0-9]{10,}/i.test(field)) || // Contains "VIN" + long alphanumeric
        /^[A-HJ-NPR-Z0-9]{13,20}$/i.test(cleaned) // Long alphanumeric sequences likely to be VIN
      );
    });

    if (vinSuspicious) {
      logger.warn(
        {
          reqId,
          vinSuspicious: true,
        },
        'marketplaces-controller:search:vin-detected-in-input'
      );

      return res.status(400).json({
        error: {
          code: 'VIN_NOT_ALLOWED',
          message:
            'VIN numbers or VIN-like strings are not allowed in marketplace search requests',
          timestamp: new Date().toISOString(),
        },
      });
    }

    // Step 1: Language detection and translation (architecture-compliant flow)
    const queryIsEnglish = isEnglish(userQuery);
    let userQueryEn = userQuery;
    let translatedUsed = false;

    logger.debug(
      {
        reqId,
        userQuery,
        queryIsEnglish,
      },
      'marketplaces-controller:language-detection'
    );

    if (!queryIsEnglish) {
      // Non-English query - try dictionary first, then GoogleTranslatorService
      logger.info(
        {
          reqId,
          userQuery,
          queryLength: userQuery.length,
        },
        'marketplaces-controller:translation-required'
      );

      // Handle mixed-script queries (e.g., "brake כיסוי")
      const translationResult = await translateMixedScriptQuery(userQuery);
      userQueryEn = translationResult.translatedQuery;
      translatedUsed = translationResult.usedTranslation;

      logger.info(
        {
          reqId,
          originalQuery: userQuery,
          translatedQuery: userQueryEn,
          translatedUsed,
        },
        'marketplaces-controller:translation-success'
      );
    }

    // Step 2: Build canonical cleanSearch using architecture-compliant utility
    const finalEngine = engineName || engine;
    const cleanSearchInput = {
      maker,
      model,
      year,
      subModel, // Optional - will be omitted if absent
      userQuery: userQueryEn, // Always English at this point
      engine: finalEngine,
    };

    const cleanSearch = buildCleanSearch(cleanSearchInput);

    if (!cleanSearch || cleanSearch.trim().length === 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Unable to build canonical cleanSearch - insufficient input data'
      );
    }

    logger.debug(
      {
        reqId,
        cleanSearch,
        cleanSearchLength: cleanSearch.length,
      },
      'marketplaces-controller:clean-search-built'
    );

    // Step 3: Aggregate marketplace results
    const aggregationResult = await aggregateMarketplaces({
      cleanSearch: cleanSearch,
      country: 'US', // Fixed to US for now
      page: 1,
      correlationId: reqId,
    });

    // Step 4: Build response with architecture-compliant telemetry
    const languageDetected = queryIsEnglish ? 'en' : 'non-en';

    const response = {
      // Backward compatibility: cleanSearch at root
      cleanSearch,
      
      // Results and errors from manager
      results: aggregationResult.results,
      errors: aggregationResult.errors || {},
      
      // Request ID for tracing
      reqId,
      
      // Architecture-compliant telemetry (Phase 08)
      telemetry: {
        languageDetected, // "en" | "non-en"
        translatedUsed, // boolean
        cleanSearch, // Canonical search string
      },
    };

    const totalLatency = Date.now() - startTime;

    // Log final results with per-provider counts
    const resultCounts = Object.entries(aggregationResult.results).reduce(
      (acc, [provider, items]) => {
        acc[provider] = items.length;
        return acc;
      },
      {}
    );

    // Log success with telemetry
    logger.info(
      {
        reqId,
        cleanSearch,
        languageDetected,
        translatedUsed,
        providersQueried: aggregationResult.telemetry.providersQueried,
        providersSucceeded: aggregationResult.telemetry.providersSucceeded,
        totalItems: aggregationResult.telemetry.totalItems,
        resultCounts,
        aggregationLatencyMs: aggregationResult.telemetry.totalLatencyMs,
        totalLatencyMs: totalLatency,
      },
      'marketplaces-controller:search:success'
    );

    // MongoDB logging: Log all search results to MongoDB (fire-and-forget)
    // This runs asynchronously and never blocks the response
    logMarketplaceSearchMongo({
      request: {
        maker: maker || null,
        model: model || null,
        year: year || null,
        subModel: subModel || null,
        engine: finalEngine || null,
        userQuery: userQuery || '',
        language: languageDetected,
        cleanSearch: cleanSearch,
      },
      providers: buildProvidersMap(aggregationResult.results, aggregationResult.errors),
      results: flattenResultsArray(aggregationResult.results),
      meta: {
        userLanguage: languageDetected,
        frontendVersion: req.headers['x-frontend-version'] || null,
        ipHash: null,  // TODO: Implement IP hashing if needed
      },
      durationMs: totalLatency,
      status: aggregationResult.telemetry.providersSucceeded > 0 
        ? (aggregationResult.telemetry.providersFailed > 0 ? 'partial' : 'success')
        : 'error',
    }).catch(err => {
      // Catch any unexpected errors from logging (should never happen due to internal try/catch)
      logger.warn({ error: err.message }, 'mongo-log:unexpected-error');
    });

    res.status(200).json(response);
  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error(
      {
        reqId,
        error: error.message,
        errorCode: error.code,
        statusCode: error.statusCode || 500,
        totalLatencyMs: totalLatency,
      },
      'marketplaces-controller:search:error'
    );

    // Pass to global error handler (which will handle AppError with proper status codes)
    next(error);
  }
}

export { search, getCapabilities, health };
