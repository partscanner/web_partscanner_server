/**
 * Marketplaces Controller - Provides frontend configuration for marketplace providers
 * 
 * Responsibilities:
 * - Expose enabled/disabled status of marketplace providers
 * - Provide frontend routing information (baseUrl, pageSize)
 * - Return feature flags and toggles for frontend decision-making
 * - NEVER expose secrets, API keys, or external URLs
 * 
 * Architecture: Controllers (request orchestration)
 * Dependencies: logger, environment variables
 * Used by: Frontend for provider capability discovery
 * 
 * @module controllers/MarketplacesController
 */

const { logger } = require('../utils/logger');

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
    // Read provider flags from environment
    const amazonEnabled = toBool(process.env.MARKET_AMAZON_ENABLED);
    const ebayEnabled = toBool(process.env.MARKET_EBAY_ENABLED);
    const temuEnabled = toBool(process.env.MARKET_TEMU_ENABLED);
    const aliexpressEnabled = toBool(process.env.MARKET_ALI_EXPRESS_ENABLED);
    const madeinchinaEnabled = toBool(process.env.MARKET_MADE_IN_CHINA_ENABLED);
    
    // Read feature flags
    const oemSearchEnabled = toBool(process.env.OEM_SEARCH_ENABLED);
    const queryNormalizerEnabled = toBool(process.env.QUERY_NORMALIZER_ENABLED, false);
    const marketDebug = toBool(process.env.MARKET_DEBUG, false);
    
    // Build providers configuration
    const providers = {
      amazon: {
        id: 'amazon',
        label: 'Amazon',
        enabled: amazonEnabled,
        baseUrl: '/api/amazon/search',
        pageSize: 10,
        countrySupport: ['US', 'UK', 'CA', 'DE']
      },
      ebay: {
        id: 'ebay',
        label: 'eBay',
        enabled: ebayEnabled,
        baseUrl: '/api/ebay/search',
        pageSize: 10,
        countrySupport: ['US', 'UK', 'CA', 'DE']
      },
      temu: {
        id: 'temu',
        label: 'Temu',
        enabled: temuEnabled,
        baseUrl: '/api/temu/search',
        pageSize: 10,
        countrySupport: ['US', 'UK', 'CA', 'DE']
      },
      aliexpress: {
        id: 'aliexpress',
        label: 'AliExpress',
        enabled: aliexpressEnabled,
        baseUrl: '/api/aliexpress/search',
        pageSize: 10,
        countrySupport: ['US', 'UK', 'CA', 'DE', 'FR', 'ES']
      },
      madeinchina: {
        id: 'madeinchina',
        label: 'Made in China',
        enabled: madeinchinaEnabled,
        baseUrl: '/api/madeinchina/search',
        pageSize: 10,
        countrySupport: ['US', 'UK', 'CA', 'DE', 'FR', 'IT', 'ES', 'CN']
      }
    };
    
    // Extract enabled provider IDs
    const enabled = Object.values(providers)
      .filter(provider => provider.enabled)
      .map(provider => provider.id);
    
    // Build feature flags for frontend
    const features = {
      oemSearchEnabled,
      queryNormalizerEnabled
    };
    
    // Build environment flags summary (boolean only, no secrets)
    const flags = {
      MARKET_AMAZON_ENABLED: amazonEnabled,
      MARKET_EBAY_ENABLED: ebayEnabled,
      MARKET_TEMU_ENABLED: temuEnabled,
      MARKET_ALI_EXPRESS_ENABLED: aliexpressEnabled,
      MARKET_MADE_IN_CHINA_ENABLED: madeinchinaEnabled,
      MARKET_DEBUG: marketDebug
    };
    
    // Debug logging when enabled
    if (marketDebug) {
      logger.info({
        enabledProviders: enabled,
        enabledCount: enabled.length,
        totalProviders: Object.keys(providers).length,
        features,
        debugMode: true
      }, 'marketplaces-controller:capabilities:debug');
    }
    
    // Build response object
    const response = {
      enabled,
      providers,
      features,
      flags
    };
    
    const latency = Date.now() - startTime;
    
    // Log successful response
    logger.info({
      reqId,
      enabledProviders: enabled,
      enabledCount: enabled.length,
      oemSearchEnabled,
      queryNormalizerEnabled,
      latencyMs: latency
    }, 'marketplaces-controller:capabilities:success');
    
    // Return configuration (never cache this - flags can change at runtime)
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(response);
    
  } catch (error) {
    const latency = Date.now() - startTime;
    
    logger.error({
      reqId,
      error: error.message,
      latencyMs: latency
    }, 'marketplaces-controller:capabilities:error');
    
    // Return safe fallback configuration
    const fallbackResponse = {
      enabled: [],
      providers: {},
      features: {
        oemSearchEnabled: false,
        queryNormalizerEnabled: false
      },
      flags: {
        MARKET_AMAZON_ENABLED: false,
        MARKET_EBAY_ENABLED: false,
        MARKET_TEMU_ENABLED: false,
        MARKET_ALI_EXPRESS_ENABLED: false,
        MARKET_MADE_IN_CHINA_ENABLED: false,
        MARKET_DEBUG: false
      }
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
      timestamp: new Date().toISOString()
    };

    logger.info({
      healthStatus: 'healthy'
    }, 'marketplaces-controller:health:check');

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(healthStatus);
  } catch (error) {
    logger.error({
      error: error.message
    }, 'marketplaces-controller:health:error');

    next(error);
  }
}

module.exports = {
  getCapabilities,
  health
};
