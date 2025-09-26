/**
 * Orchestrates eBay search and details use cases. Calls EbayService for IO, OpenAIManager for vetting, returns normalized DTO.
 *
 * Responsibilities:
 * - Extract validated HTTP parameters
 * - Call EbayService for raw marketplace data
 * - Call OpenAIManager for Stage 2 result vetting (TODO Phase 5)
 * - Normalize items to standard DTO format
 * - Handle errors and return appropriate HTTP responses
 *
 * Layer: Controllers (request orchestration)
 * Input: HTTP req/res/next from routes
 * Output: JSON response with standardized DTO
 * Next Layer: Services (EbayService), Managers (OpenAIManager)
 *
 * @module controllers/EbayController
 */

const EbayService = require('../services/EbayService');
const { vetListings } = require('../managers/OpenAIManager');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { parsePrice, parseRating, normalizeCondition } = require('../utils/price');
const flagsConfig = require('../config/flags.config');

/**
 * Search eBay marketplace
 * @param {Object} req - Express request object
 * @param {Object} req.query - Validated query parameters
 * @param {string} req.query.searchClean - Search terms (required)
 * @param {string[]} req.query.oemNumbers - OEM numbers (optional)
 * @param {string} req.query.country - Country code (optional, default 'US')
 * @param {number} req.query.page - Page number (optional, default 1)
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>} JSON response with eBay items DTO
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
        provider: 'ebay',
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
      provider: 'ebay',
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
        hasVin: false // VIN never accepted in marketplace endpoints
      } : null,
      flags: {
        openaiEnabled,
        vettingEnabled,
        shouldVet: shouldVetResults
      }
    }, 'ebay-controller:search:start');

    // Step 1: Get raw results from eBay API  
    const serviceResult = await EbayService.search({
      searchClean,
      oemNumbers,
      country,
      page
    });

    // Per-provider debug logging (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const firstTwoUrls = serviceResult.items.slice(0, 2).map(item => 
        item.viewItemURL || item.itemURL || item.link || 'no_url'
      );
      logger.info({
        provider: 'ebay',
        enabled: true,
        query: searchClean,
        page,
        country,
        status: serviceResult.status,
        items: serviceResult.items.length,
        firstTwoUrls
      }, '[market:ebay] debug results');
    }

    // Cap results to 10 items per provider - NO GATING, just limit
    const cappedItems = serviceResult.items.slice(0, 10);

    // Per-provider debug logging (MARKET_DEBUG=true)
    if (process.env.MARKET_DEBUG === 'true') {
      const firstTwoUrls = serviceResult.items.slice(0, 2).map(item => 
        item.viewItemURL || item.itemURL || item.link || 'no_url'
      );
      logger.info({
        provider: 'ebay',
        enabled: true,
        query: searchClean,
        page,
        country,
        status: serviceResult.status,
        items: serviceResult.items.length,
        firstTwoUrls
      }, '[market:ebay] debug results');
    }

    // Observability hook: Service call complete
    logger.info({
      provider: 'ebay',
      itemCount: cappedItems.length,
      originalCount: serviceResult.items.length,
      flags: { openaiEnabled, vettingEnabled: false, vettingDisabled: true },
      willVet: false, // Always false for no-gating flow
      correlationId
    }, 'market:search:service_done');

    let finalItems;

    // Step 2: SKIP VETTING - Direct normalization for no-gating flow 
    if (false) { // Vetting completely disabled
      try {
        const vettingPayload = {
          vehicle,
          searchClean,
          oemNumbers: Array.isArray(oemNumbers) ? oemNumbers : undefined,
          itemsByProvider: {
            ebay: serviceResult.items
          },
          correlationId
        };

        const vettingResult = await vetListings(vettingPayload);
        
        // Merge vetting results with original items (maintain order)
        finalItems = vettingResult.items.map(vettedItem => {
          return normalizeEbayItem(vettedItem, {
            isMatch: vettedItem.isMatch,
            confidence: vettedItem.confidence
          }, vettedItem.matchedOEM);
        });

        // Observability hook: Vetting complete
        const matches = finalItems.filter(item => item.isMatch === true);
        const avgConfidence = matches.length > 0 
          ? matches.reduce((sum, item) => sum + item.confidence, 0) / matches.length 
          : null;
        
        logger.info({
          provider: 'ebay',
          itemsVetted: finalItems.length,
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
        }, 'ebay-controller:search:vetting-complete');

      } catch (vettingError) {
        logger.error({
          reqId,
          correlationId,
          vettingError: vettingError.message,
          code: vettingError.code
        }, 'ebay-controller:search:vetting-failed');
        
        // Graceful degradation: return items with null vetting fields
        finalItems = cappedItems.map(item => 
          normalizeEbayItem(item, { isMatch: null, confidence: null }, null)
        ).filter(item => item.url && item.url.trim() !== '');
      }
    } else {
      // No vetting - normalize capped items directly (up to 10 items)
      finalItems = cappedItems
        .map(item => normalizeEbayItem(item, { isMatch: null, confidence: null }, null))
        .filter(item => item.url && item.url.trim() !== ''); // Drop items without valid URLs
    }

    const controllerTelemetry = createControllerTelemetry(finalItems, serviceResult.telemetry);
    const totalLatency = Date.now() - startTime;

    logger.info({
      reqId,
      correlationId,
      ...controllerTelemetry,
      vettingUsed: false, // Always false for no-gating flow
      itemsReturned: finalItems.length,
      totalLatencyMs: totalLatency
    }, 'ebay-controller:search:success');

    // Return normalized DTO (never expose VIN) - capped to 10 with valid URLs
    res.status(200).json(finalItems);

  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error({
      reqId,
      correlationId,
      error: error.message,
      code: error.code,
      totalLatencyMs: totalLatency
    }, 'ebay-controller:search:error');

    next(error);
  }
}

/**
 * Get eBay product details
 * @param {Object} req - Express request object
 * @param {Object} req.query - Validated query parameters
 * @param {string} req.query.itemId - eBay item ID (required)
 * @param {string} req.query.country - Country code (optional, default 'US')
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>} JSON response with eBay item details DTO
 */
async function details(req, res, next) {
  // TODO Phase 5: Implement eBay details - ONLY if frontend usage confirmed
  // Note: Mark as TODO until frontend usage audit complete
  res.status(501).json({ 
    error: 'eBay details endpoint pending frontend usage confirmation',
    code: 'NOT_IMPLEMENTED',
    details: {
      reason: 'pending_usage_confirmation',
      service: 'ebay'
    }
  });
}

/**
 * eBay API health check
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>} JSON response with health status
 */
async function health(req, res, next) {
  try {
    const healthResult = await EbayService.health();
    
    const statusCode = healthResult.status === 'healthy' ? 200 : 
                      healthResult.status === 'degraded' ? 200 : 503;
    
    res.status(statusCode).json(healthResult);
  } catch (error) {
    logger.error({
      error: error.message,
      code: error.code
    }, 'ebay-controller:health:error');
    
    next(error);
  }
}

/**
 * Normalize eBay item to unified DTO format
 * @param {Object} item - Raw eBay item
 * @param {Object} vettingResult - OpenAI Stage 2 result
 * @param {string|null} matchedOEM - Matched OEM number
 * @returns {Object} Normalized item DTO
 */
function normalizeEbayItem(item, vettingResult = {}, matchedOEM = null) {
  // Parse price information with eBay-specific fields
  const priceInfo = parsePrice(item.price || item.currentPrice || item.buyItNowPrice || {
    amount: item.price?.value || item.currentPrice?.value,
    currency: item.price?.currency || item.currency,
    display: item.priceDisplay || item.convertedCurrentPrice?.value
  });

  const result = {
    title: item.title || item.itemTitle || item.listingTitle || null,
    priceValue: priceInfo.priceValue,
    currency: priceInfo.currency || item.currency || null,
    image: item.galleryURL || item.pictureURLLarge || item.image || null,
    url: item.viewItemURL || item.itemURL || item.link || null, // REQUIRED: direct product URL
    source: 'ebay',
    matchedOEM: matchedOEM || null,
    isMatch: vettingResult.isMatch || null,
    confidence: vettingResult.confidence || null,
    // Optional fields - explicitly null if not available
    priceDisplay: priceInfo.priceDisplay || null,
    sellerName: item.sellerUserName || item.seller || item.sellerInfo?.userName || null,
    sellerRating: parseRating(item.sellerFeedbackScore || item.sellerInfo?.feedbackScore) || null,
    condition: normalizeCondition(item.conditionDisplayName || item.condition) || null,
    shippingCost: null,
    deliveryEstimate: item.deliveryEstimate || (item.handlingTime ? `${item.handlingTime} days handling time` : null)
  };

  // Only override shippingCost if we can parse it successfully
  if (item.shippingCost || item.shippingInfo?.shippingCost) {
    const shippingInfo = parsePrice(item.shippingCost || item.shippingInfo?.shippingCost);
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
