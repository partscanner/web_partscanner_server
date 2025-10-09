/**
 * Parts-Catalogs.com API configuration (SCAFFOLDED - NOT ENABLED)
 *
 * This is a placeholder configuration for future Parts-Catalogs.com integration.
 * Currently disabled by default for safe scaffolding.
 *
 * Environment variables:
 * - PARTS_CATALOGS_ENABLED (default: false) - Enable/disable Parts-Catalogs API
 * - PARTS_CATALOGS_BASE_URL (default: https://www.parts-catalogs.com/eu) - API base URL
 * - PARTS_CATALOGS_TIMEOUT (default: 10000) - Request timeout in milliseconds
 *
 * @module config/partsCatalogs.config
 */

const { logger } = require('../utils/logger');

// Parse environment variables (disabled by default for safety)
const enabled = process.env.PARTS_CATALOGS_ENABLED === 'true'; // Explicitly false unless set
const baseURL = process.env.PARTS_CATALOGS_BASE_URL || 'https://www.parts-catalogs.com/eu';
const timeoutMs = Number(process.env.PARTS_CATALOGS_TIMEOUT) || 10000;

// Log configuration (scaffold status)
logger.info(
  {
    enabled,
    baseURL: enabled ? baseURL : '(scaffolded but disabled)',
    timeoutMs,
    scaffolded: true,
  },
  'parts-catalogs:config:scaffolded'
);

module.exports = {
  enabled,
  baseURL,
  timeoutMs,

  // Service identification
  serviceName: 'parts-catalogs-scaffold',
  version: '0.1.0-scaffold',
};
