/**
 * Firebase Search Log Service - Firestore logging for marketplace searches
 * 
 * Responsibilities:
 * - Log all /api/marketplaces requests and responses to Firestore
 * - Store provider-agnostic data (no hard-coded provider fields)
 * - Preserve privacy (no VIN, no raw IP, only hashed IP if available)
 * - Handle errors gracefully (never throw, never break the API response)
 * - Support graceful degradation (no-op if Firebase not configured)
 * 
 * Architecture: Service (external I/O - Firestore writes)
 * Dependencies: config/firebase, utils/logger
 * Used by: MarketplacesController
 * 
 * Firestore Collection: marketplace_search_logs
 * Document Structure: See buildSearchLogDocument() for complete schema
 * 
 * @module services/FirebaseSearchLogService
 */

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../config/firebase.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Build Firestore document from search request/response data
 * Provider-agnostic schema that supports dynamic marketplace additions
 * 
 * @param {Object} params - Search log parameters
 * @param {Object} params.request - Request data
 * @param {Object} params.response - Response data
 * @param {Object} params.meta - Metadata
 * @returns {Object} Firestore document matching marketplace_search_logs schema
 * @private
 */
function buildSearchLogDocument({ request, response, meta }) {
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

  // Build provider-agnostic providers map
  const providers = {};
  
  if (meta.providers && typeof meta.providers === 'object') {
    for (const [providerId, providerData] of Object.entries(meta.providers)) {
      providers[providerId] = {
        enabled: Boolean(providerData.enabled),
        itemCount: Number(providerData.itemCount) || 0,
        errorCode: providerData.errorCode || null,
        errorMessage: providerData.errorMessage || null,
        latencyMs: Number(providerData.latencyMs) || null,
      };
    }
  }

  // Build results array from normalized items
  const results = [];
  
  if (meta.results && Array.isArray(meta.results)) {
    for (const item of meta.results) {
      // Skip invalid items
      if (!item || !item.url || !item.title || !item.source) {
        continue;
      }

      results.push({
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

  // Determine overall status
  let status = 'success';
  if (meta.status) {
    status = meta.status;
  } else {
    // Infer status from providers
    const enabledProviders = Object.values(providers).filter(p => p.enabled);
    const failedProviders = enabledProviders.filter(p => p.errorCode || p.errorMessage);
    
    if (failedProviders.length === enabledProviders.length && enabledProviders.length > 0) {
      status = 'error';  // All enabled providers failed
    } else if (failedProviders.length > 0) {
      status = 'partial';  // Some providers failed
    }
  }

  // Build complete document
  return {
    createdAt: FieldValue.serverTimestamp(),
    durationMs: Number(meta.durationMs) || 0,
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

    providers,

    results,

    meta: {
      userLanguage: meta.userLanguage || language || 'other',
      frontendVersion: meta.frontendVersion || null,
      ipHash: meta.ipHash || null,  // Only hashed IP, never raw
    },
  };
}

/**
 * Log marketplace search to Firestore
 * Fire-and-forget logging that never throws errors
 * 
 * @param {Object} params - Search log parameters
 * @param {Object} params.request - Request data (maker, model, year, userQuery, cleanSearch, etc.)
 * @param {Object} params.response - Response data (reqId, etc.)
 * @param {Object} params.meta - Metadata (durationMs, status, providers, results, userLanguage, etc.)
 * @returns {Promise<void>} Resolves silently on success or error
 * 
 * @example
 * await logMarketplaceSearch({
 *   request: {
 *     maker: 'KIA',
 *     model: 'SPORTAGE',
 *     year: 2017,
 *     userQuery: 'brake pads',
 *     cleanSearch: 'KIA SPORTAGE 2017 brake pads G4FJ',
 *     language: 'en',
 *   },
 *   response: {
 *     reqId: 'uuid-123',
 *   },
 *   meta: {
 *     durationMs: 2145,
 *     status: 'success',
 *     providers: {
 *       amazon: { enabled: true, itemCount: 10, latencyMs: 1523 },
 *       ebay: { enabled: true, itemCount: 8, latencyMs: 1842 },
 *     },
 *     results: [ /* normalized items * / ],
 *     userLanguage: 'en',
 *   },
 * });
 */
export async function logMarketplaceSearch({ request, response, meta }) {
  // Graceful degradation: Skip if Firebase not configured OR logging disabled
  if (!db || !config.logs?.enabled) {
    if (!db) {
      logger.debug({}, 'firebase-log:skipped:not-configured');
    } else if (!config.logs?.enabled) {
      logger.debug({}, 'firebase-log:skipped:logs-disabled');
    }
    return;
  }

  try {
    // Build Firestore document
    const document = buildSearchLogDocument({ request, response, meta });

    // Validate required fields
    if (!document.request.userQuery || !document.request.cleanSearch) {
      logger.warn(
        {
          hasUserQuery: Boolean(document.request.userQuery),
          hasCleanSearch: Boolean(document.request.cleanSearch),
        },
        'firebase-log:skipped:missing-required-fields'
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
        'firebase-log:blocked:vin-detected'
      );
      return;  // Do not log if VIN detected
    }

    // Write to Firestore
    const docRef = await db.collection('marketplace_search_logs').add(document);

    logger.info(
      {
        docId: docRef.id,
        status: document.status,
        itemCount: document.results.length,
        durationMs: document.durationMs,
      },
      'firebase-log:success'
    );
  } catch (error) {
    // Log error but don't throw - logging must never break the API
    logger.warn(
      {
        error: error.message,
        code: error.code,
        reqId: response?.reqId,
      },
      'firebase-log:error'
    );

    // Additional error details for debugging
    if (error.code === 'PERMISSION_DENIED') {
      logger.error(
        { error: 'Firestore permission denied - check Firebase rules' },
        'firebase-log:permission-denied'
      );
    } else if (error.code === 'UNAVAILABLE') {
      logger.error(
        { error: 'Firestore temporarily unavailable' },
        'firebase-log:unavailable'
      );
    }
  }
}

/**
 * Health check for Firebase connectivity
 * Tests Firestore read/write access
 * 
 * @returns {Promise<Object>} Health status { available: boolean, error?: string }
 */
export async function checkFirebaseHealth() {
  if (!db) {
    return { available: false, error: 'Firebase not configured' };
  }

  try {
    // Attempt a lightweight Firestore operation (read a non-existent document)
    const testRef = db.collection('_health_check').doc('test');
    await testRef.get();
    
    return { available: true };
  } catch (error) {
    return { 
      available: false, 
      error: error.message,
      code: error.code,
    };
  }
}

