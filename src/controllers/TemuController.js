/**
 * Orchestrates Temu search and details use cases. Calls TemuService for IO, OpenAIManager for vetting, returns normalized DTO.
 *
 * Responsibilities:
 * - Extract validated HTTP parameters
 * - Call TemuService for raw marketplace data
 * - Call OpenAIManager for Stage 2 result vetting (TODO Phase 5)
 * - Normalize items to standard DTO format
 * - Handle errors and return appropriate HTTP responses
 *
 * Layer: Controllers (request orchestration)
 * Input: HTTP req/res/next from routes
 * Output: JSON response with standardized DTO
 * Next Layer: Services (TemuService), Managers (OpenAIManager)
 *
 * @module controllers/TemuController
 */

const TemuService = require('../services/TemuService');
const { vetListings } = require('../managers/OpenAIManager');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { parsePrice, parseRating, normalizeCondition } = require('../utils/price');
const flagsConfig = require('../config/flags.config');

/**
 * Search Temu marketplace
 * @param {Object} req - Express request object
 * @param {Object} req.query - Validated query parameters
 * @param {string} req.query.searchClean - Search terms (required)
 * @param {string[]} req.query.oemNumbers - OEM numbers (optional)
 * @param {string} req.query.country - Country code (optional, default 'US')
 * @param {number} req.query.page - Page number (optional, default 1)
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>} JSON response with Temu items DTO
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
        provider: 'temu',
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
      provider: 'temu',
      itemCountPlanned: 'unknown_before_service',
      flags: { openaiEnabled, vettingEnabled, hasOemNumbers, oemRequired: flagsConfig.isOemRequired },
      hasVehicle: Boolean(make || model || year || engine || vin),
      hasVin: Boolean(vin),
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
    }, 'temu-controller:search:start');

    // Step 1: Get raw results from Temu API
    const serviceResult = await TemuService.search({
      searchClean,
      oemNumbers,
      country,
      page
    });

    // Observability hook: Service call complete
    logger.info({
      provider: 'temu',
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
            temu: serviceResult.items
          },
          correlationId
        };

        const vettingResult = await vetListings(vettingPayload);
        
        // Merge vetting results with original items (maintain order)
        vettedItems = vettingResult.items.map(vettedItem => {
          return normalizeTemuItem(vettedItem, {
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
          provider: 'temu',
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
        }, 'temu-controller:search:vetting-complete');

      } catch (vettingError) {
        logger.error({
          reqId,
          correlationId,
          vettingError: vettingError.message,
          code: vettingError.code
        }, 'temu-controller:search:vetting-failed');
        
        // Graceful degradation: return items with null vetting fields
        vettedItems = serviceResult.items.map(item => 
          normalizeTemuItem(item, { isMatch: null, confidence: null }, null)
        );
      }
    } else {
      // No vetting - return items with null vetting fields
      vettedItems = serviceResult.items.map(item => 
        normalizeTemuItem(item, { isMatch: null, confidence: null }, null)
      );
    }

    const controllerTelemetry = createControllerTelemetry(vettedItems, serviceResult.telemetry);
    const totalLatency = Date.now() - startTime;

    logger.info({
      reqId,
      correlationId,
      ...controllerTelemetry,
      vettingUsed: shouldVetResults,
      totalLatencyMs: totalLatency
    }, 'temu-controller:search:success');

    // Return normalized DTO (never expose VIN)
    res.status(200).json(vettedItems);

  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error({
      reqId,
      correlationId,
      error: error.message,
      code: error.code,
      totalLatencyMs: totalLatency
    }, 'temu-controller:search:error');

    next(error);
  }
}

/**
 * Get Temu product details
 * @param {Object} req - Express request object
 * @param {Object} req.query - Validated query parameters
 * @param {string} req.query.productId - Temu product ID (required)
 * @param {string} req.query.country - Country code (optional, default 'US')
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>} JSON response with Temu item details DTO
 */
async function details(req, res, next) {
  // TODO Phase 5: Implement Temu details - ONLY if frontend usage confirmed
  // Note: Mark as TODO until frontend usage audit complete
  res.status(501).json({ 
    error: 'Temu details endpoint pending frontend usage confirmation',
    code: 'NOT_IMPLEMENTED',
    details: {
      reason: 'pending_usage_confirmation',
      service: 'temu'
    }
  });
}

/**
 * Temu API health check
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>} JSON response with health status
 */
async function health(req, res, next) {
  try {
    const healthResult = await TemuService.health();
    
    const statusCode = healthResult.status === 'healthy' ? 200 : 
                      healthResult.status === 'degraded' ? 200 : 503;
    
    res.status(statusCode).json(healthResult);
  } catch (error) {
    logger.error({
      error: error.message,
      code: error.code
    }, 'temu-controller:health:error');
    
    next(error);
  }
}

/**
 * Normalize Temu item to unified DTO format
 * @param {Object} item - Raw Temu item
 * @param {Object} vettingResult - OpenAI Stage 2 result
 * @param {string|null} matchedOEM - Matched OEM number
 * @returns {Object} Normalized item DTO
 */
function normalizeTemuItem(item, vettingResult = {}, matchedOEM = null) {
  // Parse price information with Temu-specific fields
  const priceInfo = parsePrice(item.price_str || item.min_price || item.price || {
    amount: item.price_amount || item.min_price_amount,
    currency: item.currency,
    display: item.price_display || item.formatted_price
  });

  const result = {
    title: item.goods_name || item.title || item.product_name || null,
    priceValue: priceInfo.priceValue,
    currency: priceInfo.currency || item.currency || null,
    image: item.image || item.goods_image || item.thumb || null,
    url: item.goods_url || item.link || item.url || null, // REQUIRED: direct product URL
    source: 'temu',
    matchedOEM: matchedOEM || null,
    isMatch: vettingResult.isMatch || null,
    confidence: vettingResult.confidence || null,
    // Optional fields - explicitly null if not available
    priceDisplay: priceInfo.priceDisplay || null,
    sellerName: item.seller_name || item.store_name || item.shop_name || null,
    sellerRating: parseRating(item.seller_rating || item.store_rating || item.shop_rating) || null,
    condition: normalizeCondition(item.condition) || 'new', // Default for Temu if not specified
    shippingCost: null,
    deliveryEstimate: item.delivery_time || item.shipping_time || null
  };

  // Only override shippingCost if we can parse it successfully
  if (item.shipping_fee || item.delivery_cost) {
    const shippingInfo = parsePrice(item.shipping_fee || item.delivery_cost);
    if (shippingInfo.priceValue !== null) {
      result.shippingCost = shippingInfo.priceValue;
    }
  }

  return result;
}

/**
 * Get confidence bucket for telemetry
 * @param {number} confidence - Confidence score 0.0-1.0
 * @returns {string} Confidence bucket
 */
function getConfidenceBucket(confidence) {
  if (confidence === null || confidence === undefined) return 'unknown';
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.6) return 'medium';
  if (confidence >= 0.4) return 'low';
  return 'very_low';
}

/**
 * Create controller telemetry
 * @param {Array} items - Normalized items
 * @param {Object} serviceTelemetry - Service telemetry
 * @returns {Object} Controller telemetry
 */
function createControllerTelemetry(items, serviceTelemetry) {
  const matches = items.filter(item => item.isMatch === true).length;
  const avgConfidence = items
    .filter(item => item.confidence !== null)
    .reduce((sum, item, _, arr) => sum + item.confidence / arr.length, 0) || null;

  return {
    items_total: items.length,
    items_matched: matches,
    match_rate: items.length > 0 ? matches / items.length : 0,
    avg_confidence: avgConfidence,
    confidence_bucket: getConfidenceBucket(avgConfidence),
    service_latency_ms: serviceTelemetry.latencyMs
  };
}

module.exports = {
  search,
  details,
  health
};
