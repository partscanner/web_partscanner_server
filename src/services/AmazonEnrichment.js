/**
 * Amazon Condition Enrichment Service
 * 
 * Enriches Amazon search items with condition data via ASIN product lookups.
 * Uses bounded concurrency, caching, and fail-fast error handling.
 * 
 * @module services/AmazonEnrichment
 */

import pLimit from 'p-limit';
import { normalizeCondition } from '../utils/price.js';
import { canonicalFromRFCondition, rawStringFromRFCondition } from '../utils/condition.js';
import { getCache } from '../utils/cache.js';
import * as AmazonService from './AmazonService.rainforest.js';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';

// Initialize cache for condition data
const conditionCache = getCache({
  maxSize: 1000,
  defaultTtl: 24 * 60 * 60 * 1000, // 24 hours
});

/**
 * Resolve ASIN from multiple possible fields with fallback
 * Tries: item.asin, metadata.asin, id (if matches ASIN regex)
 * 
 * @param {Object} item - Amazon search result item
 * @returns {string|null} Resolved ASIN or null
 */
function resolveAsin(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  // Priority 1: Explicit asin field
  if (item.asin && typeof item.asin === 'string') {
    return item.asin;
  }

  // Priority 2: metadata.asin field
  if (item.metadata?.asin && typeof item.metadata.asin === 'string') {
    return item.metadata.asin;
  }

  // Priority 3: id field if it matches ASIN pattern (10 uppercase alphanumeric)
  if (item.id && typeof item.id === 'string' && /^[A-Z0-9]{10}$/.test(item.id)) {
    return item.id;
  }

  return null;
}

/**
 * Check if offer has usable condition data (string or object format)
 * 
 * @param {Object} offer - Product offer from Rainforest API
 * @returns {boolean} True if offer has condition data
 */
function hasRFCondition(offer) {
  if (!offer) return false;
  
  // Check multiple possible condition fields (Rainforest variations)
  const c = offer.condition || 
            offer.condition_raw || 
            offer.conditionLabel || 
            offer.new_offers_from?.raw;
  
  return !!c;
}

/**
 * Select best offer from product offers array
 * Priority: Prime first, then lowest price, then first
 * 
 * @param {Array} offers - Array of product offers
 * @returns {Object|null} Best offer or null
 */
function selectBestOffer(offers) {
  if (!offers || !Array.isArray(offers) || offers.length === 0) {
    return null;
  }

  // Filter offers that have usable condition data (string OR object with flags)
  const validOffers = offers.filter(hasRFCondition);
  
  if (validOffers.length === 0) {
    return null;
  }

  // Sort by: Prime first, then lowest price, then first
  const sortedOffers = validOffers.sort((a, b) => {
    // Priority 1: Prime
    if (a.is_prime && !b.is_prime) return -1;
    if (!a.is_prime && b.is_prime) return 1;
    
    // Priority 2: Lowest price
    const priceA = a.price?.value || Infinity;
    const priceB = b.price?.value || Infinity;
    return priceA - priceB;
  });

  return sortedOffers[0];
}

/**
 * Extract raw condition from product data with precedence
 * Priority: buybox_winner > best offer > null
 * Handles both string and object condition formats from Rainforest
 * 
 * @param {Object} productData - Rainforest product data
 * @returns {Object} { rawCondition, source }
 */
function extractConditionFromProduct(productData) {
  let rawCondition = null;
  let source = 'none';

  // Priority 1: Buybox winner (multiple possible fields)
  if (productData.buybox_winner?.condition) {
    // May be string or object { is_new: true, raw: "New" }
    rawCondition = productData.buybox_winner.condition;
    source = 'buybox';
  } else if (productData.buybox_winner?.new_offers_from?.raw) {
    // Alternative buybox field (string like "New")
    rawCondition = productData.buybox_winner.new_offers_from.raw;
    source = 'buybox';
  }

  // Priority 2: Best offer from offers array
  if (!rawCondition && Array.isArray(productData.offers) && productData.offers.length > 0) {
    const bestOffer = selectBestOffer(productData.offers);
    if (bestOffer) {
      // Try multiple possible condition fields
      rawCondition = bestOffer.condition || 
                     bestOffer.condition_raw || 
                     bestOffer.conditionLabel || 
                     bestOffer.new_offers_from?.raw || 
                     null;
      source = rawCondition ? 'offers' : 'none';
    }
  }

  return {
    rawCondition,
    source
  };
}

/**
 * Enrich a single Amazon item with condition via ASIN lookup
 * 
 * @param {Object} item - Amazon search result item
 * @param {Object} options - Enrichment options
 * @param {number} [options.timeout=2000] - Request timeout in ms
 * @param {number} [options.cacheTTL=86400000] - Cache TTL in ms
 * @param {string} [options.amazonDomain] - Amazon domain
 * @param {string} [options.correlationId] - Request correlation ID
 * @returns {Promise<Object>} Enriched item with condition metadata
 */
async function enrichSingleItem(item, options = {}) {
  const {
    timeout = 2000,
    cacheTTL = 86400000, // 24 hours
    amazonDomain = config.amazon.amazonDomain || 'amazon.com',
    correlationId
  } = options;

  // Resolve ASIN robustly from multiple fields
  const asin = resolveAsin(item);

  // Skip items without ASIN
  if (!asin) {
    logger.warn(
      { 
        correlationId, 
        itemId: item.id,
        hasAsin: !!item.asin,
        hasMetadataAsin: !!item.metadata?.asin,
        idPattern: item.id ? /^[A-Z0-9]{10}$/.test(item.id) : false
      },
      'amazon-enrichment:missing-asin'
    );
    return {
      ...item,
      condition: item.condition || null,
      metadata: {
        ...item.metadata,
        conditionSource: 'none'
      }
    };
  }

  const startTime = Date.now();
  const cacheKey = `rf:product:${amazonDomain}:${asin}`;

  try {
    // Step 1: Check cache
    const cached = await conditionCache.get(cacheKey);
    
    if (cached) {
      logger.debug(
        { 
          correlationId, 
          asin, 
          condition: cached.condition,
          cacheHit: true 
        },
        'amazon-enrichment:cache-hit'
      );

      return {
        ...item,
        condition: cached.condition,
        metadata: {
          ...item.metadata,
          asin,
          conditionRaw: cached.rawCondition,
          conditionSource: cached.source
        }
      };
    }

    // Step 2: Fetch product data
    logger.debug(
      { correlationId, asin, timeoutMs: timeout },
      'amazon-enrichment:fetching-product'
    );

    const productData = await AmazonService.details({
      asin,
      amazonDomain,
      timeoutMs: timeout  // Pass as timeoutMs to match service signature
    });

    // Step 3: Extract condition with precedence (handles string or object)
    const { rawCondition, source } = extractConditionFromProduct(productData);

    // Step 4: Normalize condition (handles both string and object formats)
    const condition = canonicalFromRFCondition(rawCondition);
    const conditionRaw = rawStringFromRFCondition(rawCondition);

    // Step 5: Cache result
    await conditionCache.set(cacheKey, { condition, rawCondition: conditionRaw, source }, {
      ttl: cacheTTL
    });

    const latency = Date.now() - startTime;

    logger.info(
      {
        correlationId,
        asin,
        condition,
        conditionRaw,
        conditionSource: source,
        cacheHit: false,
        latencyMs: latency
      },
      'amazon-enrichment:success'
    );

    // Step 6: Return enriched item
    return {
      ...item,
      condition,
      metadata: {
        ...item.metadata,
        asin,
        conditionRaw,
        conditionSource: source
      }
    };

  } catch (error) {
    const latency = Date.now() - startTime;

    // Extract API timing if available from Rainforest response
    const apiTimeTaken = error.response?.data?.request_metadata?.total_time_taken;
    
    // Determine attempt count (if retry info available)
    const attempt = error.attempt || 'unknown';

    // Log warning with structured fields (non-blocking failure)
    logger.warn(
      {
        correlationId,
        asin,
        attempt,
        error: error.message,
        errorName: error.name,
        errorCode: error.code,
        status: error.response?.status,
        latencyMs: latency,
        apiTimeTaken: apiTimeTaken || undefined,
        timeoutMs: timeout
      },
      'amazon-enrichment:error'
    );

    // Return item with error indicator (non-blocking)
    return {
      ...item,
      condition: item.condition || null,
      metadata: {
        ...item.metadata,
        asin,
        conditionSource: 'error'
      }
    };
  }
}

/**
 * Enrich Amazon items with condition data via ASIN lookups
 * 
 * Enriches top N items with bounded concurrency and caching.
 * Non-blocking: errors result in condition: null with source: 'error'.
 * 
 * @param {Array} amazonItems - Array of Amazon search result items
 * @param {Object} options - Enrichment options
 * @param {number} [options.topN=6] - Number of top items to enrich
 * @param {number} [options.concurrency=4] - Max concurrent requests
 * @param {number} [options.timeout=2000] - Per-request timeout in ms
 * @param {number} [options.cacheTTL=86400000] - Cache TTL in ms (24h default)
 * @param {string} [options.correlationId] - Request correlation ID for tracing
 * @returns {Promise<Array>} Enriched items array
 */
async function enrichAmazonConditions(amazonItems, options = {}) {
  const {
    topN = 6,
    concurrency = 4,
    timeout = 2000,
    cacheTTL = 86400000,
    correlationId
  } = options;

  // Validate input
  if (!Array.isArray(amazonItems) || amazonItems.length === 0) {
    logger.debug(
      { correlationId, itemCount: 0 },
      'amazon-enrichment:no-items'
    );
    return amazonItems;
  }

  const startTime = Date.now();

  // Select top N items to enrich
  const itemsToEnrich = amazonItems.slice(0, topN);
  const remainingItems = amazonItems.slice(topN);

  logger.info(
    {
      correlationId,
      totalItems: amazonItems.length,
      itemsToEnrich: itemsToEnrich.length,
      config: {
        topN,
        concurrency,
        timeout,
        cacheTTL: Math.floor(cacheTTL / 1000 / 60 / 60) + 'h',
      }
    },
    'amazon-enrichment:start'
  );

  // Create concurrency limiter
  const limit = pLimit(concurrency);

  // Enrich items in parallel with bounded concurrency
  const enrichmentPromises = itemsToEnrich.map(item =>
    limit(() =>
      enrichSingleItem(item, {
        timeout,
        cacheTTL,
        correlationId,
        amazonDomain: options.amazonDomain
      })
    )
  );

  // Wait for all enrichments to complete (or fail gracefully)
  const enrichedItems = await Promise.all(enrichmentPromises);

  const totalLatency = Date.now() - startTime;

  // Count enrichment results
  const stats = enrichedItems.reduce((acc, item) => {
    const source = item.metadata?.conditionSource;
    if (source) acc[source] = (acc[source] || 0) + 1;
    return acc;
  }, {});

  logger.info(
    {
      correlationId,
      itemsEnriched: enrichedItems.length,
      stats,
      totalLatencyMs: totalLatency
    },
    'amazon-enrichment:complete'
  );

  // Combine enriched items with remaining items
  return [...enrichedItems, ...remainingItems];
}

export {
  enrichAmazonConditions,
  enrichSingleItem,
  selectBestOffer,
  extractConditionFromProduct,
  resolveAsin,
  hasRFCondition
};

