/**
 * Feature flags configuration with environment validation
 *
 * Responsibilities:
 * - Load and validate feature flag environment variables
 * - Provide typed getters for feature flags
 * - Export configuration object for controllers and services
 * - Handle default behavior based on NODE_ENV
 *
 * Layer: Config (environment-driven behavior)
 * Used by: Controllers, Services, Managers
 *
 * @module config/flags.config
 */

const { logger } = require('../utils/logger');

/**
 * Load and validate feature flags from environment
 */
function loadFlagsConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';

  const config = {
    // OEM Required Flag
    // Default: true in production, false in development
    get isOemRequired() {
      const oemRequired = process.env.OEM_REQUIRED;

      if (oemRequired !== undefined) {
        return String(oemRequired).toLowerCase() === 'true';
      }

      // Default behavior based on NODE_ENV
      return isProduction;
    },

    // OpenAI Enabled Flag (existing behavior)
    get isOpenAiEnabled() {
      return process.env.OPENAI_ENABLED !== 'false';
    },

    // OpenAI Vetting Enabled Flag (existing behavior)
    get isOpenAiVettingEnabled() {
      return process.env.OPENAI_VETTING_ENABLED !== 'false';
    },

    // Environment info
    nodeEnv,
    isProduction,
  };

  // Log configuration on load
  logger.info(
    {
      nodeEnv,
      isProduction,
      isOemRequired: config.isOemRequired,
      isOpenAiEnabled: config.isOpenAiEnabled,
      isOpenAiVettingEnabled: config.isOpenAiVettingEnabled,
    },
    'flags:config:loaded'
  );

  return config;
}

// Export singleton configuration
const flagsConfig = loadFlagsConfig();

module.exports = flagsConfig;
