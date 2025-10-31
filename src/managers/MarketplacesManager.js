/**
 * Marketplaces Manager - Fan-out orchestration for aggregated marketplace search
 *
 * Responsibilities:
 * - Orchestrate parallel calls to multiple marketplace services
 * - Apply feature flags to control which providers are queried
 * - Normalize and cap results (max 10 items per provider)
 * - Handle provider failures gracefully (fail-safe design)
 * - Never process or forward VIN data (privacy-first)
 *
 * Architecture: Manager (domain intelligence & policy)
 * Dependencies: Provider Services (Amazon, eBay, Temu, AliExpress, MadeInChina)
 * Used by: MarketplacesController
 *
 * Environment Flags:
 * - MARKET_AMAZON_ENABLED (default: true)
 * - MARKET_EBAY_ENABLED (default: true)
 * - MARKET_TEMU_ENABLED (default: false)
 * - MARKET_ALI_EXPRESS_ENABLED (default: false)
 * - MARKET_MADE_IN_CHINA_ENABLED (default: true)
 * - MARKET_DEBUG (default: false) - Enhanced logging
 *
 * @module managers/MarketplacesManager
 */

import { logger } from '../utils/logger.js';
import { finalizeCleanSearch } from '../utils/cleanSearch.js';
import { normalizeCondition } from '../utils/price.js';
import { enrichAmazonConditions } from '../services/AmazonEnrichment.js';

// Phase 2: Legacy service imports (commented for API migration)
// import * as AmazonService from '../services/AmazonService.js';
// import * as EbayService from '../services/EbayService.js';

// Phase 2: New service imports (Rainforest & Official eBay APIs)
import * as AmazonService from '../services/AmazonService.rainforest.js';
import * as EbayService from '../services/EbayService.official.js';

// Other marketplace services (unchanged)
import * as TemuService from '../services/TemuService.js';
import * as AliExpressService from '../services/AliExpressService.js';
import * as MadeInChinaService from '../services/MadeInChinaService.js';

import { AppError } from '../errors/AppError.js';
import { config } from '../config/env.js';

/**
 * Read environment flags for marketplace providers from centralized config
 * @returns {Object} Provider enablement flags
 */
function getProviderFlags() {
  return {
    amazon: config.amazon.enabled,
    ebay: config.ebay.enabled,
    temu: config.temu.enabled,
    aliexpress: config.aliexpress.enabled,
    madeinchina: config.madeInChina.enabled,
    debug: config.features.marketDebug,
  };
}

/**
 * Normalize provider result item to standard format
 * Phase 6: Updated to detect already-normalized items from utility modules
 * 
 * @param {Object} item - Raw provider item or already-normalized item
 * @param {string} source - Provider source name
 * @returns {Object|null} Normalized item or null if invalid
 */
function normalizeProviderItem(item, source) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  // Phase 6: Check if item is already normalized (has source field and matches current source)
  // Items normalized by utility modules will have: url, title, titleHebrew, priceILS, source, etc.
  if (item.source === source && item.url && item.title) {
    // Item is already normalized by service utility - pass through unchanged
    logger.debug(
      { source, itemId: item.id },
      'manager:item-already-normalized:pass-through'
    );
    return item;
  }

  // Legacy normalization for services that don't use utility modules yet
  let url, title, image, price, currency, itemId, condition;

  switch (source) {
    case 'amazon':
      url = item.product_url || item.url || item.link;
      title = item.product_title || item.title || item.name;
      image = item.product_photo || item.image || item.image_url;
      price = item.product_price || item.price;
      currency = item.currency || 'USD';
      itemId = item.asin || item.id;
      condition = item.condition || null;
      break;

    case 'ebay':
      url = item.link || item.url || item.item_url || item.viewItemURL;
      title = item.title || item.name;
      image = item.image || item.image_url || item.thumbnail || item.imageUrl || null;
      price = item.price || item.current_price || item.sale_price;
      currency = item.currency || 'USD';
      itemId = item.itemId || item.id;
      condition = item.condition || null;
      break;
    case 'madeinchina':
      url = item.product_url || item.url || item.link;
      title = item.product_title || item.title || item.name;
      image = item.product_image || item.image || item.image_url;
      price = item.product_price || item.price;
      currency = 'USD'; // Made-in-China typically uses USD
      itemId = item.product_id || item.id;
      condition = item.condition || null;
      break;

    default:
      // Generic fallback for other providers
      url = item.url || item.link || item.product_url;
      title = item.title || item.name || item.product_title;
      image = item.image || item.image_url || item.product_image;
      price = item.price || item.product_price;
      currency = item.currency || 'USD';
      itemId = item.id || item.asin || item.itemId;
      condition = item.condition || null;
  }

  // Validate that we have minimum required fields
  if (!url || !title) {
    return null;
  }

  // Ensure URL is valid and absolute
  if (!url.startsWith('http')) {
    return null;
  }

  // Normalize condition
  const normalizedCondition = normalizeCondition(condition);

  return {
    url: url,
    title: String(title).trim() || 'No title',
    image: image || null,
    price: price || null,
    currency: currency || 'USD',
    id: itemId || null,
    source: source,
    condition: normalizedCondition,
  };
}

/**
 * Call single provider service with error handling
 * @param {string} providerName - Provider name for logging
 * @param {Function} serviceCall - Service function to call
 * @param {Object} searchParams - Search parameters
 * @param {string} correlationId - Request correlation ID
 * @returns {Promise<Object>} Provider result with metadata
 */
async function callProvider(providerName, serviceCall, searchParams, correlationId) {
  const startTime = Date.now();

  try {
    logger.debug(
      {
        correlationId,
        provider: providerName,
        cleanSearch: searchParams.cleanSearch,
        country: searchParams.country,
        page: searchParams.page,
      },
      `marketplaces-manager:${providerName}:call-start`
    );

    const serviceResult = await serviceCall(searchParams);
    const latency = Date.now() - startTime;

    // CRITICAL: Log full raw response before any processing (as requested)
    console.log(
      `[${providerName.toUpperCase()}] RAW RESPONSE:`,
      JSON.stringify(serviceResult, null, 2)
    );

    // Normalize all items from this provider
    const normalizedItems = (serviceResult.items || [])
      .map(item => normalizeProviderItem(item, providerName))
      .filter(item => item !== null) // Remove invalid items
      .slice(0, 10); // Cap at 10 items per provider

    logger.info(
      {
        correlationId,
        provider: providerName,
        itemCount: normalizedItems.length,
        rawItemCount: serviceResult.items?.length || 0,
        latencyMs: latency,
        success: true,
      },
      `marketplaces-manager:${providerName}:success`
    );

    return {
      success: true,
      provider: providerName,
      items: normalizedItems,
      raw: serviceResult, // Preserve raw response for debugging
      metadata: {
        latencyMs: latency,
        itemCount: normalizedItems.length,
        rawItemCount: serviceResult.items?.length || 0,
      },
    };
  } catch (error) {
    const latency = Date.now() - startTime;

    // Log error details for debugging
    console.log(`[${providerName.toUpperCase()}] ERROR:`, {
      message: error.message,
      code: error.code,
      status: error.status,
      latencyMs: latency,
    });

    logger.warn(
      {
        correlationId,
        provider: providerName,
        error: error.message,
        errorCode: error.code,
        latencyMs: latency,
        success: false,
      },
      `marketplaces-manager:${providerName}:error`
    );

    return {
      success: false,
      provider: providerName,
      items: [],
      error: error.message,
      metadata: {
        latencyMs: latency,
        itemCount: 0,
        failed: true,
      },
    };
  }
}

/**
 * Aggregate marketplace search across enabled providers
 * @param {Object} payload - Aggregation request
 * @param {string} payload.cleanSearch - Clean search query from OpenAI
 * @param {string} [payload.country='US'] - Target country code
 * @param {number} [payload.page=1] - Page number (currently always 1)
 * @param {string} [payload.correlationId] - Correlation ID for tracing
 * @returns {Promise<Object>} Aggregated results by provider
 */
async function aggregateMarketplaces(payload) {
  const startTime = Date.now();
  const { cleanSearch, country = 'US', page = 1, correlationId } = payload;

  // Input validation
  if (!cleanSearch || typeof cleanSearch !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'cleanSearch is required and must be a string');
  }

  const normalizedSearch = cleanSearch.trim();
  if (!normalizedSearch) {
    throw new AppError('VALIDATION_ERROR', 400, 'cleanSearch cannot be empty');
  }

  // Privacy check - ensure no VIN in search query
  const vinSuspicious = /\b[A-HJ-NPR-Z0-9]{17}\b/i.test(normalizedSearch);
  if (vinSuspicious) {
    logger.error(
      {
        correlationId,
        vinSuspicious: true,
        searchLength: normalizedSearch.length,
      },
      'marketplaces-manager:vin-detected-in-search'
    );

    throw new AppError('VALIDATION_ERROR', 400, 'Search queries cannot contain VIN numbers');
  }

  const flags = getProviderFlags();

  // Parse cleanSearch to extract parts (space-delimited format)
  const tokens = normalizedSearch.split(/\s+/);
  const initialParts = {
    maker: tokens[0] || '',
    model: tokens[1] || '',
    year: tokens[2] || '',
    submodel: tokens[3] || '',
    engineName: tokens[4] || '',
    userQuery: tokens.slice(5).join(' ') || '',
  };

  // Create DTO for finalization
  let dto = {
    cleanSearch: normalizedSearch,
    parts: initialParts,
    translated: tokens.slice(5).join(' ') || '', // Use extracted user query as translated
  };

  // Finalize cleanSearch format (ensures English-only, ASCII, proper structure)
  dto = finalizeCleanSearch(dto);

  console.log(`[MANAGER] Finalized cleanSearch: "${dto.cleanSearch}"`);
  console.log(`[MANAGER] English userQuery: "${dto.parts.userQuery}"`);

  // Build common search parameters (no VIN, no personal data)
  const searchParams = {
    cleanSearch: dto.cleanSearch,
    country: String(country).toUpperCase(),
    page: Number(page) || 1,
    correlationId, // For request tracing
    // Explicitly exclude any VIN-related fields
    oemNumbers: undefined, // Not used in aggregated search
    make: undefined, // Clean search already contains make/model
    model: undefined,
    year: undefined,
    engine: undefined,
    vin: undefined, // NEVER forward VIN
  };

  logger.info(
    {
      correlationId,
      cleanSearch: normalizedSearch,
      country: searchParams.country,
      enabledProviders: Object.entries(flags)
        .filter(([k, v]) => k !== 'debug' && v)
        .map(([k]) => k),
      debugMode: flags.debug,
    },
    'marketplaces-manager:aggregate:start'
  );

  // Prepare provider calls (only enabled providers)
  const providerCalls = [];

  if (flags.amazon) {
    providerCalls.push(callProvider('amazon', AmazonService.search, searchParams, correlationId));
  }

  if (flags.ebay) {
    providerCalls.push(callProvider('ebay', EbayService.search, searchParams, correlationId));
  }

  if (flags.temu) {
    providerCalls.push(callProvider('temu', TemuService.search, searchParams, correlationId));
  }

  if (flags.aliexpress) {
    providerCalls.push(
      callProvider('aliexpress', AliExpressService.search, searchParams, correlationId)
    );
  }

  if (flags.madeinchina) {
    providerCalls.push(
      callProvider('madeinchina', MadeInChinaService.search, searchParams, correlationId)
    );
  }

  // Handle case where no providers are enabled
  if (providerCalls.length === 0) {
    logger.warn(
      {
        correlationId,
        allProvidersDisabled: true,
      },
      'marketplaces-manager:aggregate:no-providers-enabled'
    );

    return {
      results: {
        amazon: [],
        ebay: [],
        temu: [],
        aliexpress: [],
        madeinchina: [],
      },
      errors: {
        amazon: 'disabled',
        ebay: 'disabled',
        temu: 'disabled',
        aliexpress: 'disabled',
        madeinchina: 'disabled',
      },
      telemetry: {
        totalLatencyMs: Date.now() - startTime,
        providersQueried: 0,
        providersSucceeded: 0,
        providersFailed: 0,
        totalItems: 0,
        allProvidersDisabled: true,
      },
    };
  }

  // Execute provider calls in parallel
  const providerResults = await Promise.allSettled(providerCalls);

  // Process results
  const results = {
    amazon: [],
    ebay: [],
    temu: [],
    aliexpress: [],
    madeinchina: [],
  };

  const errors = {};
  let providersSucceeded = 0;
  let providersFailed = 0;
  let totalItems = 0;

  for (let i = 0; i < providerResults.length; i++) {
    const settlementResult = providerResults[i];

    if (settlementResult.status === 'fulfilled') {
      const providerResult = settlementResult.value;

      if (providerResult.success) {
        results[providerResult.provider] = providerResult.items;
        totalItems += providerResult.items.length;
        providersSucceeded++;
      } else {
        errors[providerResult.provider] = providerResult.error || 'Unknown error';
        providersFailed++;
      }
    } else {
      // Promise.allSettled rejection (shouldn't happen with proper error handling)
      logger.error(
        {
          correlationId,
          promiseRejection: true,
          error: settlementResult.reason?.message || 'Unknown error',
        },
        'marketplaces-manager:aggregate:promise-rejection'
      );

      providersFailed++;
    }
  }

  // Add disabled providers to errors map
  if (!flags.amazon) errors.amazon = 'disabled';
  if (!flags.ebay) errors.ebay = 'disabled';
  if (!flags.temu) errors.temu = 'disabled';
  if (!flags.aliexpress) errors.aliexpress = 'disabled';
  if (!flags.madeinchina) errors.madeinchina = 'disabled';

  const totalLatency = Date.now() - startTime;

  // Debug logging when enabled
  if (flags.debug) {
    logger.info(
      {
        correlationId,
        cleanSearch: normalizedSearch,
        providersQueried: providerCalls.length,
        providersSucceeded,
        providersFailed,
        totalItems,
        itemsByProvider: Object.entries(results).reduce((acc, [k, v]) => {
          acc[k] = v.length;
          return acc;
        }, {}),
        totalLatencyMs: totalLatency,
        debugMode: true,
      },
      'marketplaces-manager:aggregate:debug-summary'
    );
  }

  logger.info(
    {
      correlationId,
      providersQueried: providerCalls.length,
      providersSucceeded,
      providersFailed,
      totalItems,
      totalLatencyMs: totalLatency,
      successRate: providersSucceeded / Math.max(providerCalls.length, 1),
    },
    'marketplaces-manager:aggregate:completed'
  );

  // Enrich Amazon items with condition data (if enabled)
  if (config.amazonEnrichment?.enabled && results.amazon?.length > 0) {
    try {
      logger.debug(
        {
          correlationId,
          amazonItems: results.amazon.length,
          enrichmentConfig: {
            topN: config.amazonEnrichment.topN,
            concurrency: config.amazonEnrichment.concurrency,
          }
        },
        'marketplaces-manager:enriching-amazon-conditions'
      );

      results.amazon = await enrichAmazonConditions(results.amazon, {
        topN: config.amazonEnrichment.topN,
        concurrency: config.amazonEnrichment.concurrency,
        timeout: config.amazonEnrichment.timeout,
        cacheTTL: config.amazonEnrichment.cacheTTL,
        correlationId,
      });

      logger.info(
        {
          correlationId,
          amazonItemsEnriched: results.amazon.length,
        },
        'marketplaces-manager:amazon-enrichment-complete'
      );
    } catch (error) {
      // Log error but don't fail the entire response
      logger.error(
        {
          correlationId,
          error: error.message,
          stack: error.stack,
        },
        'marketplaces-manager:amazon-enrichment-error'
      );
    }
  }

  return {
    results,
    errors,
    telemetry: {
      totalLatencyMs: totalLatency,
      providersQueried: providerCalls.length,
      providersSucceeded,
      providersFailed,
      totalItems,
      allProvidersDisabled: false,
    },
  };
}

export { aggregateMarketplaces, getProviderFlags };
