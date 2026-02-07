/**
 * MongoDB Marketplace Log Service - MongoDB logging for marketplace searches
 * 
 * Responsibilities:
 * - Log all /api/marketplaces requests and responses to MongoDB
 * - Store provider-agnostic data (no hard-coded provider fields)
 * - Preserve privacy (no VIN, no raw IP, only hashed IP if available)
 * - Handle errors gracefully (never throw, never break the API response)
 * - Support graceful degradation (no-op if MongoDB not configured or LOGS_ENABLED=false)
 * 
 * Architecture: Service (external I/O - MongoDB writes)
 * Dependencies: config/mongo, config/env, utils/logger
 * Used by: MarketplacesController
 * 
 * MongoDB Collection: marketplace_search_logs
 * Document Structure: See buildSearchLogDocument() for complete schema
 * 
 * @module services/MongoMarketplaceLogService
 */

import { getDb } from '../config/mongo.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

const COLLECTION_NAME = 'marketplace_search_logs';

/**
 * Build MongoDB document from search request/response data
 * Provider-agnostic schema that supports dynamic marketplace additions
 * 
 * @param {Object} params - Search log parameters
 * @param {Object} params.request - Request data
 * @param {Object} params.providers - Provider statistics
 * @param {Array} params.results - Normalized results array
 * @param {Object} params.meta - Metadata
 * @param {number} params.durationMs - Total request duration in milliseconds
 * @param {string} params.status - Overall status ('success' | 'partial' | 'error')
 * @returns {Object} MongoDB document matching marketplace_search_logs schema
 * @private
 */
function buildSearchLogDocument({ request, providers, results, meta, durationMs, status }) {
  // Extract request fields
  const {
    maker = null,
    model = null,
    year = null,
    subModel = null,
    engine = null,
    userQuery,
    language,
    cleanSearch,
  } = request;

  // Build results array with capped fields
  const cappedResults = [];
  
  if (results && Array.isArray(results)) {
    for (const item of results) {
      // Skip invalid items
      if (!item || !item.url || !item.title || !item.source) {
        continue;
      }

      cappedResults.push({
        providerId: item.source,  // 'amazon', 'ebay', 'madeinchina', etc.
        originProviderId: item.originProviderId || null,  // For future aggregator support
        marketplaceItemId: item.id || item.asin || item.itemId || null,
        title: String(item.title).substring(0, 500),  // Cap title length
        price: typeof item.price === 'number' ? item.price : null,
        currency: item.currency || null,
        url: String(item.url).substring(0, 1000),  // Cap URL length
        imageUrl: item.image || null,
        condition: item.condition || null,
        deliveryText: item.deliveryPhrase || item.shippingStatus || null,
      });
    }
  }

  // Build complete document
  return {
    createdAt: new Date(),
    durationMs: Number(durationMs) || 0,
    status,

    request: {
      maker,
      model,
      year,
      subModel,
      engine,
      userQuery,
      language: language || 'other',
      cleanSearch,
    },

    providers: providers || {},

    results: cappedResults,

    meta: {
      userLanguage: meta?.userLanguage || language || 'other',
      frontendVersion: meta?.frontendVersion || null,
      ipHash: meta?.ipHash || null,  // Only hashed IP, never raw
    },
  };
}

/**
 * Log marketplace search to MongoDB
 * Fire-and-forget logging that never throws errors
 * 
 * @param {Object} params - Search log parameters
 * @param {Object} params.request - Request data (maker, model, year, userQuery, cleanSearch, language, etc.)
 * @param {Object} params.providers - Provider statistics map { [providerId]: { enabled, itemCount, errorCode, errorMessage, latencyMs } }
 * @param {Array} params.results - Results array with normalized items
 * @param {Object} params.meta - Metadata (userLanguage, frontendVersion, ipHash)
 * @param {number} params.durationMs - Total request duration in milliseconds
 * @param {string} params.status - Overall status ('success' | 'partial' | 'error')
 * @returns {Promise<void>} Resolves silently on success or error
 * 
 * @example
 * await logMarketplaceSearchMongo({
 *   request: {
 *     maker: 'KIA',
 *     model: 'SPORTAGE',
 *     year: 2017,
 *     userQuery: 'brake pads',
 *     cleanSearch: 'KIA SPORTAGE 2017 brake pads G4FJ',
 *     language: 'en',
 *   },
 *   providers: {
 *     amazon: { enabled: true, itemCount: 10, errorCode: null, errorMessage: null, latencyMs: 1523 },
 *     ebay: { enabled: true, itemCount: 8, errorCode: null, errorMessage: null, latencyMs: 1842 },
 *   },
 *   results: [ ],  // Array of normalized items
 *   meta: {
 *     userLanguage: 'en',
 *     frontendVersion: '1.2.3',
 *     ipHash: null,
 *   },
 *   durationMs: 2145,
 *   status: 'success',
 * });
 */
export async function logMarketplaceSearchMongo({ request, providers, results, meta, durationMs, status }) {
  // Graceful degradation: Skip if logging disabled
  if (!config.logs?.enabled) {
    logger.debug({}, 'mongo-log:skipped:logs-disabled');
    return;
  }

  // Skip if MongoDB URI not configured
  if (!config.mongo?.uri) {
    logger.debug({}, 'mongo-log:skipped:not-configured');
    return;
  }

  try {
    // Build MongoDB document
    const document = buildSearchLogDocument({ request, providers, results, meta, durationMs, status });

    // Validate required fields
    if (!document.request.userQuery || !document.request.cleanSearch) {
      logger.warn(
        {
          hasUserQuery: Boolean(document.request.userQuery),
          hasCleanSearch: Boolean(document.request.cleanSearch),
        },
        'mongo-log:skipped:missing-required-fields'
      );
      return;
    }

    // Privacy check: Ensure no VIN in any field
    const allTextFields = [
      document.request.maker,
      document.request.model,
      document.request.subModel,
      document.request.engine,
      document.request.userQuery,
      document.request.cleanSearch,
    ].filter(Boolean);

    const vinSuspicious = allTextFields.some(field => {
      const cleaned = String(field).replace(/\s/g, '').toUpperCase();
      return /^[A-HJ-NPR-Z0-9]{17}$/.test(cleaned);
    });

    if (vinSuspicious) {
      logger.warn(
        { vinDetected: true },
        'mongo-log:blocked:vin-detected'
      );
      return;  // Do not log if VIN detected
    }

    // Write to MongoDB
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const result = await collection.insertOne(document);

    logger.info(
      {
        insertedId: result.insertedId.toString(),
        status: document.status,
        itemCount: document.results.length,
        durationMs: document.durationMs,
      },
      'mongo-log:success'
    );
  } catch (error) {
    // Log error but don't throw - logging must never break the API
    logger.warn(
      {
        error: error.message,
        code: error.code,
        name: error.name,
      },
      'mongo-log:error'
    );

    // Additional error details for debugging
    if (error.name === 'MongoServerError') {
      logger.error(
        { 
          errorCode: error.code,
          errorMessage: error.message,
        },
        'mongo-log:server-error'
      );
    } else if (error.name === 'MongoNetworkError') {
      logger.error(
        { error: 'MongoDB network error - check connection' },
        'mongo-log:network-error'
      );
    } else if (error.message?.includes('not configured')) {
      logger.debug(
        { error: error.message },
        'mongo-log:not-configured'
      );
    }
  }
}

/**
 * Health check for MongoDB connectivity
 * Tests MongoDB read/write access
 * 
 * @returns {Promise<Object>} Health status { available: boolean, error?: string }
 */
export async function checkMongoHealth() {
  if (!config.logs?.enabled) {
    return { available: false, error: 'Logging disabled (LOGS_ENABLED=false)' };
  }

  if (!config.mongo?.uri) {
    return { available: false, error: 'MongoDB not configured' };
  }

  try {
    const db = await getDb();
    
    // Attempt a lightweight MongoDB operation (ping)
    await db.command({ ping: 1 });
    
    return { available: true };
  } catch (error) {
    return { 
      available: false, 
      error: error.message,
      code: error.code,
    };
  }
}

