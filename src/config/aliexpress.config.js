/**
 * AliExpress API configuration with environment validation
 * 
 * Responsibilities:
 * - Load and validate AliExpress-specific environment variables
 * - Provide fail-fast behavior on missing required configuration
 * - Export configuration object for services and controllers
 * - No hardcoded secrets or fallback API keys
 * 
 * Layer: Config (environment-driven behavior)
 * Used by: Services (AliExpressService)
 * 
 * @module config/aliexpress.config
 */

const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');

/**
 * Load and validate AliExpress configuration from environment
 */
function loadAliExpressConfig() {
  const config = {
    // Required - fail fast if missing
    apiKey: process.env.MARKET_ALI_EXPRESS_API_KEY,
    
    // Optional with defaults
    enabled: String(process.env.MARKET_ALI_EXPRESS_ENABLED || 'true') === 'true',
    baseURL: process.env.ALI_EXPRESS_RAPIDAPI_BASE_URL || 'https://aliexpress-datahub.p.rapidapi.com',
    host: process.env.ALI_EXPRESS_RAPIDAPI_HOST || 'aliexpress-datahub.p.rapidapi.com',
    
    // Timeout configuration
    timeoutMs: Number(process.env.ALI_EXPRESS_TIMEOUT_MS || 10000),
    
    // Retry configuration  
    retries: Number(process.env.ALI_EXPRESS_RETRIES || 2),
    baseDelayMs: Number(process.env.ALI_EXPRESS_BASE_DELAY_MS || 200)
  };

  // Validate required configuration when enabled
  if (config.enabled && !config.apiKey) {
    logger.error('MARKET_ALI_EXPRESS_API_KEY is required when AliExpress is enabled');
    throw new AppError('INTERNAL_SERVER_ERROR', 500, 'MARKET_ALI_EXPRESS_API_KEY environment variable is required when AliExpress is enabled', {
      context: 'AliExpressConfig'
    });
  }

  // Validate numeric values
  if (isNaN(config.timeoutMs) || config.timeoutMs <= 0) {
    logger.warn({ timeoutMs: config.timeoutMs }, 'Invalid AliExpress timeout, using default');
    config.timeoutMs = 10000;
  }

  if (isNaN(config.retries) || config.retries < 0) {
    logger.warn({ retries: config.retries }, 'Invalid AliExpress retries, using default');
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
      }, 'AliExpress host mismatch, using explicit host header');
    }
  } catch (error) {
    logger.error({ baseURL: config.baseURL, error: error.message }, 'Invalid AliExpress baseURL');
    throw new AppError('INTERNAL_SERVER_ERROR', 500, 'Invalid ALI_EXPRESS_RAPIDAPI_BASE_URL', {
      context: 'AliExpressConfig'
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
  }, 'aliexpress:config:loaded');

  return config;
}

// Export singleton configuration
const aliexpressConfig = loadAliExpressConfig();

module.exports = aliexpressConfig;
