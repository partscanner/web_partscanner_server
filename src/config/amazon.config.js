/**
 * Amazon API configuration with environment validation
 * 
 * Responsibilities:
 * - Load and validate Amazon-specific environment variables
 * - Provide fail-fast behavior on missing required configuration
 * - Export configuration object for services and controllers
 * - No hardcoded secrets or fallback API keys
 * 
 * Layer: Config (environment-driven behavior)
 * Used by: Services (AmazonService)
 * 
 * @module config/amazon.config
 */

const { logger } = require('../utils/logger');

/**
 * Load and validate Amazon configuration from environment
 */
function loadAmazonConfig() {
  const config = {
    // Required - fail fast if missing
    apiKey: process.env.MARKET_AMAZON_API_KEY,
    
    // Optional with defaults
    enabled: String(process.env.MARKET_AMAZON_ENABLED || 'true') === 'true',
    baseURL: process.env.MARKET_AMAZON_BASE_URL || 'https://real-time-amazon-data.p.rapidapi.com',
    
    // Derived from base URL for RapidAPI host header
    get host() {
      try {
        return new URL(this.baseURL).hostname;
      } catch {
        return 'real-time-amazon-data.p.rapidapi.com';
      }
    },
    
    // Timeout configuration
    timeoutMs: Number(process.env.AMAZON_TIMEOUT_MS || 10000),
    
    // Retry configuration  
    retries: Number(process.env.AMAZON_RETRIES || 2),
    baseDelayMs: Number(process.env.AMAZON_BASE_DELAY_MS || 200)
  };

  // Validate required configuration
  if (!config.apiKey) {
    logger.error('MARKET_AMAZON_API_KEY is required but not set');
    throw new Error('MARKET_AMAZON_API_KEY environment variable is required');
  }

  // Validate numeric values
  if (isNaN(config.timeoutMs) || config.timeoutMs <= 0) {
    logger.warn({ timeoutMs: config.timeoutMs }, 'Invalid timeout, using default');
    config.timeoutMs = 10000;
  }

  if (isNaN(config.retries) || config.retries < 0) {
    logger.warn({ retries: config.retries }, 'Invalid retries, using default');
    config.retries = 2;
  }

  // Log configuration (without secrets)
  logger.info({
    enabled: config.enabled,
    baseURL: config.baseURL,
    host: config.host,
    timeoutMs: config.timeoutMs,
    retries: config.retries,
    hasApiKey: Boolean(config.apiKey)
  }, 'amazon:config:loaded');

  return config;
}

// Export singleton configuration
const amazonConfig = loadAmazonConfig();

module.exports = amazonConfig;
