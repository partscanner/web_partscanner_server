/**
 * Orchestration only. Validated input → AliExpressService (IO) → OpenAIManager Stage 2 (result vetting) → normalized DTO response.
 * 
 * Responsibilities:
 * - Orchestrate single use case per handler
 * - Translate validated HTTP input into domain input
 * - Call AliExpressService for IO, then OpenAIManager Stage 2 for vetting
 * - Choose HTTP status codes and return normalized DTO
 * - NEVER build prompts or call external APIs directly
 * 
 * Input: req.query (validated), req.id (correlation)
 * Output: Standardized DTO with OEM telemetry
 * 
 * Layer: Controllers (request orchestration)
 * Next Layer: Services + Managers
 * 
 * @module controllers/AliExpressController
 */

const AliExpressService = require('../services/AliExpressService');
const { vetListings } = require('../managers/OpenAIManager');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { parsePrice, parseRating, normalizeCondition } = require('../utils/price');
const flagsConfig = require('../config/flags.config');

/**
 * Normalize AliExpress item to standard DTO format
 * @param {Object} item - Raw AliExpress item (may already include vetting fields from OpenAI)
 * @param {Object} [vettingResult] - OpenAI vetting result overrides
 * @param {string} [matchedOEMOverride] - Matched OEM number override
 * @returns {Object} Normalized item DTO
 */
function normalizeItem(item, vettingResult = {}, matchedOEMOverride = null) {
  // Parse price information - AliExpress may have different field names
  const priceInfo = parsePrice(item.price || item.salePrice || item.app_sale_price || {
    amount: item.price_amount || item.sale_price_amount,
    currency: item.currency || item.price_currency,
    display: item.price_display || item.formated_price
  });

  const result = {
    title: item.title || item.product_title || item.subject || null,
    priceValue: priceInfo.priceValue,
    currency: priceInfo.currency || item.currency || 'USD',
    image: item.image || item.product_main_image_url || item.image_url || null,
    url: item.link || item.product_detail_url || item.detail_url || null, // REQUIRED: direct product URL
    source: 'aliexpress',
    
    // Vetting fields - use overrides first, then item values, then null
    matchedOEM: matchedOEMOverride !== null ? matchedOEMOverride : (item.matchedOEM || null),
    isMatch: vettingResult.hasOwnProperty('isMatch') ? vettingResult.isMatch : (item.isMatch || null),
    confidence: vettingResult.hasOwnProperty('confidence') ? vettingResult.confidence : (item.confidence || null),
    
    // Optional fields - explicitly null if not available
    priceDisplay: priceInfo.priceDisplay || null,
    sellerName: item.store_name || item.shop_name || item.seller_name || null,
    sellerRating: parseRating(item.seller_rating || item.shop_score) || null,
    condition: normalizeCondition(item.condition) || 'new', // AliExpress items are typically new
    shippingCost: null,
    deliveryEstimate: item.delivery || item.logistics_desc || null
  };

  // Parse shipping cost if available
  if (item.shipping || item.logistics_fee || item.delivery_fee) {
    const shippingInfo = parsePrice(item.shipping || item.logistics_fee || item.delivery_fee);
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
 * @param {Object} serviceTelemetry - Service layer telemetry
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
    oem_detection_attempted: Boolean(serviceTelemetry.oemNumbersCount > 0),
    oem_detected: serviceTelemetry.oemNumbersCount,
    confidence_bucket: getConfidenceBucket(
      matches.length > 0 
        ? matches.reduce((sum, item) => sum + item.confidence, 0) / matches.length
        : 0
    ),
    items_found: vettedItems.length,
    items_matched: matches.length,
    confidence_distribution: confidenceBuckets,
    service_latency_ms: serviceTelemetry.latencyMs,
    timestamp: serviceTelemetry.timestamp
  };
}

/**
 * Search AliExpress marketplace and vet results
 * @param {Object} req - Express request with validated query params
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function search(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id;
  const correlationId = req.headers['x-correlation-id'] || reqId;
  
  try {
    // Extract validated parameters (vehicle fields - NO VIN for marketplace privacy)
    const { 
      searchClean, 
      oemNumbers, 
      country, 
      page,
      make,
      model, 
      year,
      engine,
      /* vin ignored for marketplace privacy */
    } = req.query;
    
    // VIN privacy protection - warn if VIN param present but ignore it
    if (process.env.MARKET_DEBUG === 'true' && req.query.vin) {
      logger.warn({ 
        provider: 'aliexpress',
        vinPresent: true,
        vinMasked: `${req.query.vin.substring(0, 4)}****` 
      }, 'vin param ignored by marketplace controller');
    }
    
    // Build vehicle object - NEVER include VIN for marketplace endpoints
    const vehicle = (make || model || year || engine) ? {
      make: make || undefined,
      model: model || undefined,
      year: year || undefined,
      engine: engine || undefined,
      // vin: NEVER included in marketplace requests
    } : undefined;

    // Check feature flags - FORCE VETTING OFF for no-gating flow
    const openaiEnabled = flagsConfig.isOpenAiEnabled;
    const vettingEnabled = false; // TEMPORARILY FORCED OFF for no-gating flow
    const hasOemNumbers = Array.isArray(oemNumbers) && oemNumbers.length > 0;
    
    // Decision rule: DISABLED - no post-search filtering/vetting for now
    const shouldVetResults = false; // TEMPORARILY FORCED OFF - return raw results only

    // Observability hook: Market search start
    logger.info({
      provider: 'aliexpress',
      itemCountPlanned: 'unknown_before_service',
      flags: { openaiEnabled, vettingEnabled, hasOemNumbers, oemRequired: flagsConfig.isOemRequired },
      hasVehicle: Boolean(make || model || year || engine),
      hasVin: false, // VIN never accepted in marketplace endpoints
      correlationId
    }, 'market:search:start');

    logger.info({
      reqId,
      correlationId,
      searchCleanLength: searchClean.length,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      country,
      page,
      hasVehicle: Boolean(vehicle),
      vehicleContext: vehicle ? {
        make: vehicle.make,
        model: vehicle.model, 
        year: vehicle.year,
        hasEngine: Boolean(vehicle.engine),
        hasVin: Boolean(vehicle.vin) // Log presence, not value
      } : null,
      flags: {
        openaiEnabled,
        vettingEnabled,
        shouldVet: shouldVetResults
      }
    }, 'aliexpress-controller:search:start');

    // Step 1: Get raw results from AliExpress API
    const serviceResult = await AliExpressService.search({
      searchClean,
      oemNumbers,
      country,
      page
    });

    // Observability hook: Service call complete
    logger.info({
      provider: 'aliexpress',
      itemCount: serviceResult.items.length,
      flags: { openaiEnabled, vettingEnabled },
      willVet: serviceResult.items.length > 0 && shouldVetResults,
      correlationId
    }, 'market:search:service_done');

    let vettedItems;

    // Step 2: Call OpenAIManager Stage 2 for result vetting (if enabled and vehicle context available)
    if (shouldVetResults && serviceResult.items.length > 0) {
      try {
        const vettingPayload = {
          vehicle,
          searchClean,
          oemNumbers: Array.isArray(oemNumbers) ? oemNumbers : undefined,
          itemsByProvider: {
            aliexpress: serviceResult.items
          },
          correlationId
        };

        const vettingResult = await vetListings(vettingPayload);
        
        // Merge vetting results with original items (maintain order)
        vettedItems = vettingResult.items.map(vettedItem => {
          return normalizeItem(vettedItem, {
            isMatch: vettedItem.isMatch,
            confidence: vettedItem.confidence
          }, vettedItem.matchedOEM);
        });

        // Observability hook: Vetting complete
        const matches = vettedItems.filter(item => item.isMatch === true);
        const avgConfidence = matches.length > 0 
          ? matches.reduce((sum, item) => sum + item.confidence, 0) / matches.length 
          : null;
        
        logger.info({
          provider: 'aliexpress',
          itemsVetted: vettedItems.length,
          matches: matches.length,
          avgConfidence: Number.isFinite(avgConfidence) ? Number(avgConfidence.toFixed(2)) : null,
          correlationId
        }, 'market:search:vetting_done');

        logger.debug({
          reqId,
          correlationId,
          itemsVetted: vettingResult.items.length,
          matches: vettingResult.telemetry.matches,
          avgConfidence: vettingResult.telemetry.avgConfidence
        }, 'aliexpress-controller:search:vetting-complete');

      } catch (vettingError) {
        logger.error({
          reqId,
          correlationId,
          vettingError: vettingError.message,
          code: vettingError.code
        }, 'aliexpress-controller:search:vetting-failed');
        
        // Graceful degradation: return items with null vetting fields
        vettedItems = serviceResult.items.map(item => 
          normalizeItem(item, { isMatch: null, confidence: null }, null)
        );
      }
    } else {
      // No vetting - return items with null vetting fields
      vettedItems = serviceResult.items.map(item => 
        normalizeItem(item, { isMatch: null, confidence: null }, null)
      );
    }

    // Step 3: Create controller telemetry
    const controllerTelemetry = createControllerTelemetry(vettedItems, serviceResult.telemetry);
    const totalLatency = Date.now() - startTime;

    logger.info({
      reqId,
      correlationId,
      ...controllerTelemetry,
      vettingUsed: shouldVetResults,
      totalLatencyMs: totalLatency
    }, 'aliexpress-controller:search:success');

    // Step 4: Return normalized DTO (never expose VIN)
    res.status(200).json(vettedItems);

  } catch (error) {
    const totalLatency = Date.now() - startTime;
    
    logger.error({
      reqId,
      correlationId,
      error: error.message,
      code: error.code,
      totalLatencyMs: totalLatency
    }, 'aliexpress-controller:search:error');

    next(error);
  }
}

/**
 * Get AliExpress product details
 * @param {Object} req - Express request with validated query params
 * @param {Object} res - Express response  
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function details(req, res, next) {
  const reqId = req.id;
  
  try {
    const { itemId, country } = req.query;
    
    logger.info({ reqId, itemId, country }, 'aliexpress-controller:details:start');
    
    // Call service layer
    const result = await AliExpressService.details({ itemId, country });
    
    // For details, we may skip vetting or do simpler validation
    const normalizedItem = normalizeItem(result.item);
    
    logger.info({ reqId, itemId }, 'aliexpress-controller:details:success');
    
    res.status(result.status).json(normalizedItem);

  } catch (error) {
    logger.error({
      reqId,
      error: error.message,
      code: error.code
    }, 'aliexpress-controller:details:error');

    next(error);
  }
}

/**
 * Health check for AliExpress API connectivity
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function health(req, res, next) {
  const reqId = req.id;
  
  try {
    logger.debug({ reqId }, 'aliexpress-controller:health:start');
    
    const healthResult = await AliExpressService.health();
    
    // Map service health status to appropriate HTTP status
    const httpStatus = healthResult.status === 'ok' ? 200 : 503;
    
    logger.info({
      reqId,
      health: healthResult.status,
      latency: healthResult.latency
    }, 'aliexpress-controller:health:check');
    
    res.status(httpStatus).json({
      service: 'aliexpress',
      status: healthResult.status,
      latency: healthResult.latency,
      timestamp: new Date().toISOString(),
      ...(healthResult.error && { error: healthResult.error }),
      ...(healthResult.httpStatus && { upstream_status: healthResult.httpStatus })
    });

  } catch (error) {
    logger.error({
      reqId,
      error: error.message
    }, 'aliexpress-controller:health:error');

    next(error);
  }
}

module.exports = {
  search,
  details,
  health
};
