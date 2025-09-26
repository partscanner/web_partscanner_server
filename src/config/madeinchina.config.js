/**
 * Made-in-China API configuration with environment validation
 * 
 * Responsibilities:
 * - Load and validate Made-in-China-specific environment variables
 * - Provide fail-fast behavior on missing required configuration
 * - Export configuration object for services and controllers
 * - No hardcoded secrets or fallback API keys
 * 
 * Layer: Config (environment-driven behavior)
 * Used by: Services (MadeInChinaService)
 * 
 * @module config/madeinchina.config
 */

const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');

/**
 * Load and validate Made-in-China configuration from environment
 */
function loadMadeInChinaConfig() {
  const config = {
    // Required - fail fast if missing
    apiKey: process.env.MARKET_MADE_IN_CHINA_API_KEY,
    
    // Optional with defaults
    enabled: String(process.env.MARKET_MADE_IN_CHINA_ENABLED || 'true') === 'true',
    baseURL: process.env.MADE_IN_CHINA_RAPIDAPI_BASE_URL || 'https://made-in-china.p.rapidapi.com',
    host: process.env.MADE_IN_CHINA_RAPIDAPI_HOST || 'made-in-china.p.rapidapi.com',
    
    // Timeout configuration
    timeoutMs: Number(process.env.MADE_IN_CHINA_TIMEOUT_MS || 10000),
    
    // Retry configuration  
    retries: Number(process.env.MADE_IN_CHINA_RETRIES || 2),
    baseDelayMs: Number(process.env.MADE_IN_CHINA_BASE_DELAY_MS || 200)
  };

  // Validate required configuration when enabled
  if (config.enabled && !config.apiKey) {
    logger.error('MARKET_MADE_IN_CHINA_API_KEY is required when Made-in-China is enabled');
    throw new AppError('INTERNAL_SERVER_ERROR', 500, 'MARKET_MADE_IN_CHINA_API_KEY environment variable is required when Made-in-China is enabled', {
      context: 'MadeInChinaConfig'
    });
  }

  // Validate numeric values
  if (isNaN(config.timeoutMs) || config.timeoutMs <= 0) {
    logger.warn({ timeoutMs: config.timeoutMs }, 'Invalid Made-in-China timeout, using default');
    config.timeoutMs = 10000;
  }

  if (isNaN(config.retries) || config.retries < 0) {
    logger.warn({ retries: config.retries }, 'Invalid Made-in-China retries, using default');
    config.retries = 2;
  }

  // Validate baseURL and host consistency
  try {
    const urlHost = new URL(config.baseURL).hostname;
    if (urlHost !== config.host) {
      logger.warn({ 
        baseURL: config.baseURL, 
        host: config.host, 
        derivedHost: urlHost 
      }, 'Made-in-China host mismatch, using explicit host header');
    }
  } catch (error) {
    logger.error({ baseURL: config.baseURL, error: error.message }, 'Invalid Made-in-China baseURL');
    throw new AppError('INTERNAL_SERVER_ERROR', 500, 'Invalid MADE_IN_CHINA_RAPIDAPI_BASE_URL', {
      context: 'MadeInChinaConfig'
    });
  }

  // Log configuration (without secrets)
  logger.info({
    enabled: config.enabled,
    baseURL: config.baseURL,
    host: config.host,
    timeoutMs: config.timeoutMs,
    retries: config.retries,
    hasApiKey: Boolean(config.apiKey)
  }, 'madeinchina:config:loaded');

  return config;
}

// Export singleton configuration
const madeinchinaConfig = loadMadeInChinaConfig();

module.exports = madeinchinaConfig;
