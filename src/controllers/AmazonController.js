/**
 * Orchestration only. Validated input → AmazonService (IO) → OpenAIManager Stage 2 (result vetting) → normalized DTO response.
 * 
 * Responsibilities:
 * - Orchestrate single use case per handler
 * - Translate validated HTTP input into domain input
 * - Call AmazonService for IO, then OpenAIManager Stage 2 for vetting
 * - Choose HTTP status codes and return normalized DTO
 * - NEVER build prompts or call external APIs directly
 * 
 * Input: req.query (validated), req.id (correlation)
 * Output: Standardized DTO with OEM telemetry
 * 
 * Layer: Controllers (request orchestration)
 * Next Layer: Services + Managers
 * 
 * @module controllers/AmazonController
 */

const AmazonService = require('../services/AmazonService');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');
const { parsePrice, parseRating, normalizeCondition } = require('../utils/price');

/**
 * Normalize Amazon item to standard DTO format
 * @param {Object} item - Raw Amazon item
 * @param {Object} [vettingResult] - OpenAI vetting result
 * @param {string} [matchedOEM] - Matched OEM number if any
 * @returns {Object} Normalized item DTO
 */
function normalizeItem(item, vettingResult = {}, matchedOEM = null) {
  // Parse price information
  const priceInfo = parsePrice(item.price || item.product_price || item.current_price || {
    amount: item.price_amount,
    currency: item.currency,
    display: item.price_display
  });

  const result = {
    title: item.title || item.product_title || item.name || null,
    priceValue: priceInfo.priceValue,
    currency: priceInfo.currency || item.currency || null,
    image: item.image || item.product_photo || item.thumbnail || null,
    link: item.link || item.product_url || item.url || null,
    source: 'amazon',
    matchedOEM: matchedOEM || null,
    isMatch: vettingResult.isMatch || null,
    confidence: vettingResult.confidence || null,
    // Optional fields - explicitly null if not available
    priceDisplay: priceInfo.priceDisplay || null,
    sellerName: item.seller || item.seller_name || null,
    sellerRating: parseRating(item.seller_rating || item.rating) || null,
    condition: normalizeCondition(item.condition) || null,
    shippingCost: null,
    deliveryEstimate: item.delivery_estimate || item.delivery_time || null
  };

  // Only override shippingCost if we can parse it successfully
  if (item.shipping_cost || item.delivery_cost) {
    const shippingInfo = parsePrice(item.shipping_cost || item.delivery_cost);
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
 * Search Amazon marketplace and vet results
 * @param {Object} req - Express request with validated query params
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function search(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id;
  
  try {
    // Extract validated parameters
    const { searchClean, oemNumbers, country, page } = req.query;
    
    logger.info({
      reqId,
      searchCleanLength: searchClean.length,
      oemCount: Array.isArray(oemNumbers) ? oemNumbers.length : 0,
      country,
      page
    }, 'amazon-controller:search:start');

    // Step 1: Get raw results from Amazon API
    const serviceResult = await AmazonService.search({
      searchClean,
      oemNumbers,
      country,
      page
    });

    // Step 2: TODO - Call OpenAIManager Stage 2 for result vetting
    // For now, we'll create mock vetting results until OpenAIManager is available
    const vettedItems = serviceResult.items.map(item => {
      // Mock vetting result - TODO: Replace with actual OpenAIManager.vetResults() call
      const mockVettingResult = {
        isMatch: Math.random() > 0.5, // Random for now
        confidence: Math.random() * 0.8 + 0.2 // 0.2-1.0 range
      };
      
      // TODO: Determine matchedOEM from actual vetting
      const matchedOEM = Array.isArray(oemNumbers) && oemNumbers.length > 0 
        ? oemNumbers[0] 
        : null;
      
      return normalizeItem(item, mockVettingResult, matchedOEM);
    });

    // Step 3: Create controller telemetry
    const controllerTelemetry = createControllerTelemetry(vettedItems, serviceResult.telemetry);
    const totalLatency = Date.now() - startTime;

    logger.info({
      reqId,
      ...controllerTelemetry,
      total_latency_ms: totalLatency
    }, 'amazon-controller:search:success');

    // Step 4: Return normalized DTO
    res.status(200).json(vettedItems);

  } catch (error) {
    const totalLatency = Date.now() - startTime;
    
    logger.error({
      reqId,
      error: error.message,
      code: error.code,
      total_latency_ms: totalLatency
    }, 'amazon-controller:search:error');

    next(error);
  }
}

/**
 * Get Amazon product details
 * @param {Object} req - Express request with validated query params
 * @param {Object} res - Express response  
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function details(req, res, next) {
  const reqId = req.id;
  
  try {
    const { asin, country } = req.query;
    
    logger.info({ reqId, asin, country }, 'amazon-controller:details:start');
    
    // Call service layer
    const result = await AmazonService.details({ asin, country });
    
    // For details, we may skip vetting or do simpler validation
    const normalizedItem = normalizeItem(result.item);
    
    logger.info({ reqId, asin }, 'amazon-controller:details:success');
    
    res.status(result.status).json(normalizedItem);

  } catch (error) {
    logger.error({
      reqId,
      error: error.message,
      code: error.code
    }, 'amazon-controller:details:error');

    next(error);
  }
}

/**
 * Health check for Amazon API connectivity
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function health(req, res, next) {
  const reqId = req.id;
  
  try {
    logger.debug({ reqId }, 'amazon-controller:health:start');
    
    const healthResult = await AmazonService.health();
    
    // Map service health status to appropriate HTTP status
    const httpStatus = healthResult.status === 'ok' ? 200 : 503;
    
    logger.info({
      reqId,
      health: healthResult.status,
      latency: healthResult.latency
    }, 'amazon-controller:health:check');
    
    res.status(httpStatus).json({
      service: 'amazon',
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
    }, 'amazon-controller:health:error');

    next(error);
  }
}

module.exports = {
  search,
  details,
  health
};
