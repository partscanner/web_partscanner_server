/**
 * Marketplaces Controller - Handles marketplace configuration and aggregated search
 *
 * Responsibilities:
 * - Handle POST /api/marketplaces for aggregated marketplace search
 * - Expose enabled/disabled status of marketplace providers (GET /api/marketplaces)
 * - Orchestrate OpenAIManager -> MarketplacesManager flow
 * - Return normalized responses with proper HTTP status codes
 * - NEVER expose secrets, API keys, or VIN data
 *
 * Architecture: Controllers (request orchestration)
 * Dependencies: OpenAIManager, MarketplacesManager, logger
 * Used by: Frontend for marketplace search aggregation and provider discovery
 *
 * @module controllers/MarketplacesController
 */

import { logger } from '../utils/logger.js';
// TODO(Phase 08): Replace legacy cleanSearchBuilder with canonical utilities
// - Use utils/lang.js::isEnglish() for language detection
// - Use services/GoogleTranslatorService.js::translateToEnglish() for translation
// - Use utils/cleanSearch.js::buildCleanSearch() for canonical format
// Current: cleanSearchBuilder → translatePart → OpenAIService (LEGACY path)
import { buildCleanSearch } from '../utils/cleanSearchBuilder.js';
import { aggregateMarketplaces } from '../managers/MarketplacesManager.js';
import { config } from '../config/env.js';
import { AppError } from '../errors/AppError.js';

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
 * @param {Object} req - Express request with validated body
 * @param {Object} req.body - Request body
 * @param {string} req.body.maker - Vehicle manufacturer
 * @param {string} req.body.model - Vehicle model
 * @param {number} req.body.year - Vehicle year
 * @param {string} req.body.userQuery - User's search query (may be Hebrew)
 * @param {string} [req.body.subModel] - Optional sub-model
 * @param {string} [req.body.engine] - Optional engine code
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 * @returns {Promise<void>}
 */
async function search(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  // [BP1] Log environment configuration at request start
  console.log('[BP1] ENV', {
    OPENAI_ENABLED: process.env.OPENAI_ENABLED,
    OPENAI_MODE: process.env.OPENAI_MODE,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
  });

  try {
    // Extract validated input (VIN is explicitly NOT included in schema)
    const {
      maker,
      model,
      year,
      userQuery,
      subModel,
      engine,
      engineName,
      translated,
      cleanSearch: bodyCleanSearch,
    } = req.body;
    console.log('########################');
    console.log('req.body in controller', req.body);
    console.log('########################');

    // Add detailed debug logging at controller entry
    logger.info(
      {
        reqId,
        bodyKeys: Object.keys(req.body),
        env: {
          AMZ: process.env.MARKET_AMAZON_ENABLED,
          EBAY: process.env.MARKET_EBAY_ENABLED,
          TEMU: process.env.MARKET_TEMU_ENABLED,
          ALI: config.aliexpress.enabled,
          MIC: config.madeInChina.enabled,
          OPENAI_ENABLED: config.openai.enabled,
          OPENAI_MODE: config.openai.mode,
        },
      },
      'marketplaces:request'
    );

    // Privacy validation - ensure no VIN in any field (strict pattern)
    const allFields = [maker, model, String(year), userQuery, subModel, engine].filter(Boolean);
    const vinSuspicious = allFields.some(field => {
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
      const suspiciousFields = allFields.filter(
        field =>
          typeof field === 'string' &&
          (/\b[A-HJ-NPR-Z0-9]{17}\b/i.test(field) ||
            /\b[A-HJ-NPR-Z0-9]{15,16}\b/i.test(field) ||
            /TESTVIN\d+/i.test(field) ||
            /^[A-HJ-NPR-Z0-9]{12,20}$/i.test(field.replace(/\s/g, '')))
      );

      logger.warn(
        {
          reqId,
          vinSuspicious: true,
          fieldsChecked: allFields.length,
          suspiciousFieldsCount: suspiciousFields.length,
        },
        'marketplaces-controller:search:vin-detected-in-input'
      );

      return res.status(400).json({
        error: {
          code: 'VIN_NOT_ALLOWED',
          message: 'VIN numbers or VIN-like strings are not allowed in marketplace search requests',
          timestamp: new Date().toISOString(),
        },
      });
    }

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

    // Step 1: Build cleanSearch using new flow with language detection and dictionary lookup
    const finalEngine = engineName || engine;
    const searchInput = {
      maker,
      model,
      year,
      engine: finalEngine,
      subModel,
      userQuery,
    };

    // Log incoming request with requestId
    console.log(
      `[MARKETPLACES][${req.requestId}] IN userQuery="${userQuery}" maker="${maker}" model="${model}" year="${year}" engine="${finalEngine || 'none'}"`
    );

    const buildResult = await buildCleanSearch(searchInput, {
      enableLogging: true,
    });

    // Handle errors from cleanSearch building
    if (buildResult.error) {
      throw new AppError('VALIDATION_ERROR', 400, `CleanSearch error: ${buildResult.error}`);
    }

    const cleanSearch = buildResult.cleanSearch;
    const metadata = buildResult.metadata;
    const telemetry = buildResult.telemetry;

    // Define local variables using buildResult
    const parts = buildResult.parts || null;
    const translatedOut = buildResult.translated || null;

    if (!cleanSearch || cleanSearch.trim().length === 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Unable to build canonical cleanSearch - insufficient input data'
      );
    }

    // Log cleanSearch result with complete tracing info
    console.log(
      `[MARKETPLACES][${req.requestId}] CLEAN parts.part="${buildResult.parts?.part}" cleanSearch="${cleanSearch}" lang="${telemetry?.language}" dictHit=${telemetry?.dictHit} usedLLM=${telemetry?.fallbackUsed}`
    );

    logger.debug(
      {
        reqId,
        canonicalCleanSearch: cleanSearch,
        language: metadata.language,
        dictHit: metadata.dictHit,
        usedLLM: metadata.usedLLM,
        originalQuery: metadata.originalQuery,
        translatedPart: metadata.translatedPart,
        extractedParts: buildResult.parts,
      },
      'marketplaces-controller:search:canonical-clean-search-built'
    );

    // Step 2: Aggregate marketplace results
    console.log(
      `[MARKETPLACES][${req.requestId}] CALL providers with cleanSearch="${cleanSearch}"`
    );

    const aggregationResult = await aggregateMarketplaces({
      cleanSearch: cleanSearch,
      country: 'US', // Fixed to US for now
      page: 1,
      correlationId: reqId,
    });

    // Step 3: Build response (exact specification format)
    // TODO(Phase 08): Fix telemetry to match architecture spec
    // Current fields:  { language, fallbackUsed, dictHit }
    // Expected fields: { languageDetected: "en"|"non-en", translatedUsed: boolean, cleanSearch: string }
    const response = {
      cleanSearch,
      parts,
      translated: translatedOut,
      results: aggregationResult.results,
      errors: aggregationResult.errors || {},
      reqId,
      telemetry: telemetry || {
        fallbackUsed: false,
        dictHit: false,
        language: 'unknown',
      },
    };

    // [BP3] Log response telemetry before sending
    console.log('[BP3] RESPONSE.TELEMETRY', response.telemetry || {});

    const totalLatency = Date.now() - startTime;

    // Log final results with per-provider counts
    const resultCounts = Object.entries(aggregationResult.results).reduce(
      (acc, [provider, items]) => {
        acc[provider] = items.length;
        return acc;
      },
      {}
    );

    console.log(`[CONTROLLER] Final results per provider:`, JSON.stringify(resultCounts, null, 2));

    // Log success with telemetry
    logger.info(
      {
        reqId,
        canonicalCleanSearch: cleanSearch,
        extractedParts: parts,
        providersQueried: aggregationResult.telemetry.providersQueried,
        providersSucceeded: aggregationResult.telemetry.providersSucceeded,
        totalItems: aggregationResult.telemetry.totalItems,
        resultCounts,
        aggregationLatencyMs: aggregationResult.telemetry.totalLatencyMs,
        totalLatencyMs: totalLatency,
      },
      'marketplaces-controller:search:success'
    );

    res.status(200).json(response);
  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error(
      {
        reqId,
        error: error.message,
        errorCode: error.code,
        totalLatencyMs: totalLatency,
      },
      'marketplaces-controller:search:error'
    );

    // Handle OpenAI normalization failures specifically
    if (error.message && error.message.includes('normalization')) {
      return res.status(422).json({
        error: {
          code: 'NORMALIZATION_FAILED',
          message: 'Failed to normalize search query',
          timestamp: new Date().toISOString(),
        },
      });
    }

    next(error);
  }
}

export { search, getCapabilities, health };
