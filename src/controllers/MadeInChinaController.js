/**
 * Orchestration only. Validated input → MadeInChinaService (IO) → OpenAIManager Stage 2 (result vetting) → normalized DTO response.
 * 
 * Responsibilities:
 * - Orchestrate single use case per handler
 * - Translate validated HTTP input into domain input
 * - Call MadeInChinaService for IO, then OpenAIManager Stage 2 for vetting
 * - Choose HTTP status codes and return normalized DTO
 * - NEVER build prompts or call external APIs directly
 * 
 * Input: req.query (validated), req.id (correlation)
 * Output: Standardized DTO with OEM telemetry
 * 
 * Layer: Controllers (request orchestration)
 * Next Layer: Services + Managers
 * 
 * @module controllers/MadeInChinaController
 */

const MadeInChinaService = require('../services/MadeInChinaService');
const { vetListings } = require('../managers/OpenAIManager');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { parsePrice, parseRating, normalizeCondition } = require('../utils/price');
const flagsConfig = require('../config/flags.config');

/**
 * Normalize Made-in-China item to standard DTO format
 * @param {Object} item - Raw Made-in-China item (may already include vetting fields from OpenAI)
 * @param {Object} [vettingResult] - OpenAI vetting result overrides
 * @param {string} [matchedOEMOverride] - Matched OEM number override
 * @returns {Object} Normalized item DTO
 */
function normalizeItem(item, vettingResult = {}, matchedOEMOverride = null) {
  // Parse price information (Made-in-China specific fields)
  const priceInfo = parsePrice(item.price || item.unit_price || item.fob_price || {
    amount: item.price_amount,
    currency: item.currency,
    display: item.price_display
  });

  const result = {
    title: item.title || item.product_title || item.name || null,
    priceValue: priceInfo.priceValue,
    currency: priceInfo.currency || item.currency || 'USD',
    image: item.image || item.product_image || item.thumbnail || null,
    url: item.product_url || item.detail_url || item.link || item.url || null, // REQUIRED URL field
    source: 'madeinchina',
    
    // Vetting fields - use overrides first, then item values, then null
    matchedOEM: matchedOEMOverride !== null ? matchedOEMOverride : (item.matchedOEM || null),
    isMatch: vettingResult.hasOwnProperty('isMatch') ? vettingResult.isMatch : (item.isMatch || null),
    confidence: vettingResult.hasOwnProperty('confidence') ? vettingResult.confidence : (item.confidence || null),
    
    // Optional fields - explicitly null if not available
    priceDisplay: priceInfo.priceDisplay || null,
    sellerName: item.supplier || item.company_name || item.seller_name || null,
    sellerRating: parseRating(item.rating || item.supplier_rating) || null,
    condition: normalizeCondition(item.condition) || 'new', // Most Made-in-China items are new
    shippingCost: null,
    deliveryEstimate: item.lead_time || item.delivery_time || null
  };

  // Only override shippingCost if we can parse it successfully
  if (item.shipping_cost || item.freight_cost) {
    const shippingInfo = parsePrice(item.shipping_cost || item.freight_cost);
    if (shippingInfo.priceValue !== null) {
      result.shippingCost = shippingInfo.priceValue;
    }
  }

  return result;
}

/**
 * Calculate confidence bucket for telemetry
 * @param {number} confidence - Confidence score (0.0-1.0)
 * @returns {string} Confidence bucket
 */
function getConfidenceBucket(confidence) {
  if (confidence >= 0.9) return 'high';
  if (confidence >= 0.75) return 'medium';
  return 'low';
}

/**
 * Create telemetry summary from vetting results
 * @param {Array} vettedItems - Items after vetting
 * @param {Object} serviceTelemtry - Service layer telemetry
 * @returns {Object} Controller telemetry
 */
function createControllerTelemetry(vettedItems, serviceTelemetry) {
  const matches = vettedItems.filter(item => item.isMatch);
  const confidenceBuckets = {
    high: vettedItems.filter(item => getConfidenceBucket(item.confidence) === 'high').length,
    medium: vettedItems.filter(item => getConfidenceBucket(item.confidence) === 'medium').length,
    low: vettedItems.filter(item => getConfidenceBucket(item.confidence) === 'low').length
  };

  return {
    raw_items_count: serviceTelemetry?.itemCount || 0,
    normalized_items_count: vettedItems.length,
    matched_items_count: matches.length,
    match_rate: vettedItems.length > 0 ? matches.length / vettedItems.length : 0,
    confidence_buckets: confidenceBuckets,
    service_latency_ms: serviceTelemetry?.latencyMs || 0
  };
}

/**
 * Search Made-in-China marketplace with optional AI vetting
 * GET /api/madeinchina/search?searchClean=<query>&make=<make>&model=<model>&year=<year>&page=<page>&country=<country>
 *
 * @param {Object} req - Express request with validated query parameters
 * @param {string} req.query.searchClean - Clean search phrase (required)
 * @param {string[]} [req.query.oemNumbers] - OEM part numbers for enhanced matching
 * @param {number} [req.query.page=1] - Page number (1-5)
 * @param {string} [req.query.country=US] - Country code for localization
 * @param {string} [req.query.make] - Vehicle make (enables vetting)
 * @param {string} [req.query.model] - Vehicle model (enables vetting)
 * @param {number} [req.query.year] - Vehicle year (enables vetting)
 * @param {string} [req.query.engine] - Vehicle engine specification (enables vetting)
 * VIN is NOT accepted by marketplace endpoints for privacy protection
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 */
async function search(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id;
  
  try {
    const { 
      searchClean, 
      oemNumbers, 
      page = 1, 
      country = 'US',
      make, 
      model, 
      year, 
      engine,
      /* vin ignored for marketplace privacy */
    } = req.query;
    
    // VIN privacy protection - warn if VIN param present but ignore it
    if (process.env.MARKET_DEBUG === 'true' && req.query.vin) {
      logger.warn({ 
        provider: 'madeinchina',
        vinPresent: true,
        vinMasked: `${req.query.vin.substring(0, 4)}****` 
      }, 'vin param ignored by marketplace controller');
    }

    // Log request start (privacy-safe)
    logger.info({
      reqId,
      searchCleanLength: searchClean?.length || 0,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      page,
      country,
      hasVehicleContext: Boolean(make || model || year),
      hasVin: false // VIN never accepted in marketplace endpoints
    }, 'madeinchina-controller:search:start');

    // Check feature flags - FORCE VETTING OFF for no-gating flow
    const vettingEnabled = false; // TEMPORARILY FORCED OFF for no-gating flow
    const hasVehicleContext = Boolean(make && model && year);
    const shouldVet = false; // Always disabled for now

    logger.debug({
      vettingEnabled,
      hasVehicleContext,
      shouldVet,
      requestFlags: {
        make: Boolean(make),
        model: Boolean(model),
        year: Boolean(year)
      }
    }, 'madeinchina-controller:search:vetting-decision');

    // Call MadeInChinaService for raw marketplace results
    const serviceResult = await MadeInChinaService.search({
      searchClean,
      oemNumbers: Array.isArray(oemNumbers) ? oemNumbers : (oemNumbers ? [oemNumbers] : []),
      country,
      page: Number(page)
    });

    // Per-provider debug logging (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const firstTwoUrls = serviceResult.items.slice(0, 2).map(item => 
        item.product_url || item.detail_url || item.link || item.url || 'no_url'
      );
      logger.info({
        provider: 'madeinchina',
        enabled: true,
        query: searchClean,
        page,
        country,
        status: serviceResult.status,
        items: serviceResult.items.length,
        firstTwoUrls
      }, '[market:madeinchina] debug results');
    }

    // Cap results to 10 items per provider - NO GATING, just limit
    const cappedItems = serviceResult.items.slice(0, 10);
    
    let finalItems = cappedItems
      .map(item => normalizeItem(item, { isMatch: null, confidence: null }, null))
      .filter(item => item.url && item.url.trim() !== ''); // Drop items without valid URLs
    
    let vettingTelemetry = null;

    // Stage 2: Apply AI vetting if enabled and vehicle context is provided
    if (shouldVet && normalizedItems.length > 0) {
      try {
        const vehicle = { make, model, year, engine, vin };
        
        logger.debug({
          itemCount: normalizedItems.length,
          vehicleContext: {
            make,
            model,
            year,
            hasEngine: Boolean(engine),
            hasVin: Boolean(vin)
          }
        }, 'madeinchina-controller:search:vetting-start');

        const vettingResult = await vetListings({
          vehicle,
          searchClean,
          oemNumbers: Array.isArray(oemNumbers) ? oemNumbers : (oemNumbers ? [oemNumbers] : []),
          itemsByProvider: {
            madeinchina: normalizedItems // Group by provider for OpenAI Manager
          }
        });

        // Apply vetting results to normalized items
        const vettedItems = vettingResult.items || [];
        vettingTelemetry = vettingResult.telemetry;

        // Map vetting results back to items (preserve order)
        normalizedItems = vettedItems.map(vettedItem => {
          return normalizeItem(vettedItem, {
            isMatch: vettedItem.isMatch,
            confidence: vettedItem.confidence
          }, vettedItem.matchedOEM);
        });

        logger.debug({
          originalCount: serviceResult.items.length,
          vettedCount: normalizedItems.length,
          matches: normalizedItems.filter(item => item.isMatch).length,
          avgConfidence: vettingTelemetry?.avgConfidence || 0
        }, 'madeinchina-controller:search:vetting-complete');

      } catch (vettingError) {
        // Log vetting error but continue with non-vetted results
        logger.warn({
          vettingError: vettingError.message,
          fallbackToUnvetted: true
        }, 'madeinchina-controller:search:vetting-error');
        
        // Set vetting fields to null for all items
        normalizedItems = normalizedItems.map(item => ({
          ...item,
          isMatch: null,
          confidence: null,
          matchedOEM: null
        }));
      }
    } else {
      // No vetting - finalItems already set above with null vetting fields
      logger.debug({
        vettingReason: 'vetting_disabled_no_gating_flow',
        itemCount: finalItems.length,
        originalCount: serviceResult.items.length,
        cappedAt: 10
      }, 'madeinchina-controller:search:vetting-skipped');
    }

    const totalLatency = Date.now() - startTime;
    const controllerTelemetry = createControllerTelemetry(finalItems, serviceResult.telemetry);

    // Log successful search with telemetry
    logger.info({
      reqId,
      status: serviceResult.status,
      itemsReturned: finalItems.length,
      originalCount: serviceResult.items.length,
      cappedAt: 10,
      vettingApplied: false, // Always false for no-gating flow
      totalLatencyMs: totalLatency,
      ...controllerTelemetry
    }, 'madeinchina-controller:search:success');

    // Return standardized DTO - capped to 10 with valid URLs
    res.status(200).json(finalItems);

  } catch (error) {
    const totalLatency = Date.now() - startTime;
    
    logger.error({
      reqId,
      error: error.message,
      code: error.code,
      totalLatencyMs: totalLatency
    }, 'madeinchina-controller:search:error');

    if (error instanceof AppError) {
      next(error);
    } else {
      next(new AppError('UPSTREAM_ERROR', 500, 'Made-in-China search failed', {
        originalError: error.message,
        service: 'madeinchina'
      }));
    }
  }
}

/**
 * Health check for Made-in-China search capability
 * GET /api/madeinchina/health
 *
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 */
async function health(req, res, next) {
  try {
    const serviceHealth = await MadeInChinaService.health();
    
    const healthStatus = {
      service: 'madeinchina-search',
      status: serviceHealth.status === 'ok' ? 'healthy' : 'unhealthy',
      upstream: serviceHealth,
      timestamp: new Date().toISOString()
    };

    const statusCode = serviceHealth.status === 'ok' ? 200 : 503;
    
    logger.info({
      healthStatus: healthStatus.status,
      upstreamStatus: serviceHealth.status,
      latency: serviceHealth.latency
    }, 'madeinchina-controller:health:check');

    res.status(statusCode).json(healthStatus);
  } catch (error) {
    logger.error({
      error: error.message
    }, 'madeinchina-controller:health:error');

    next(new AppError('SERVICE_UNAVAILABLE', 503, 'Made-in-China health check failed', {
      originalError: error.message
    }));
  }
}

/**
 * Get Made-in-China product details (not implemented yet)
 * GET /api/madeinchina/details?productId=<id>&country=<country>
 *
 * @param {Object} req - Express request with validated query parameters
 * @param {string} req.query.productId - Made-in-China product identifier
 * @param {string} [req.query.country=US] - Country code
 * @param {Object} res - Express response
 * @param {Function} next - Express next function
 */
async function details(req, res, next) {
  try {
    const { productId, country = 'US' } = req.query;
    
    logger.info({
      productId,
      country
    }, 'madeinchina-controller:details:not-implemented');
    
    // Call service (which will return not implemented error)
    const serviceResult = await MadeInChinaService.details({
      productId,
      country
    });

    res.status(200).json(serviceResult);

  } catch (error) {
    logger.error({
      error: error.message,
      code: error.code
    }, 'madeinchina-controller:details:error');

    if (error instanceof AppError) {
      next(error);
    } else {
      next(new AppError('UPSTREAM_ERROR', 500, 'Made-in-China details failed', {
        originalError: error.message,
        service: 'madeinchina'
      }));
    }
  }
}

module.exports = {
  search,
  details,
  health
};
