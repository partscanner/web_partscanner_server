/**
 * Parts-Catalogs.com API configuration
 * 
 * Environment variables:
 * - PARTS_CATALOGS_ENABLED (default: false) - Enable/disable Parts-Catalogs API
 * - PARTS_CATALOGS_BASE_URL (default: https://www.parts-catalogs.com/eu) - API base URL
 * - PARTS_CATALOGS_TIMEOUT (default: 10000) - Request timeout in milliseconds
 * - PARTS_CATALOGS_API_KEY (optional) - API key if required
 * 
 * @module config/partsCatalogs.config
 */

const { logger } = require('../utils/logger');

// Parse environment variables
const enabled = process.env.PARTS_CATALOGS_ENABLED === 'true';
const baseURL = process.env.PARTS_CATALOGS_BASE_URL || 'https://www.parts-catalogs.com/eu';
const timeoutMs = Number(process.env.PARTS_CATALOGS_TIMEOUT) || 10000;
const apiKey = process.env.PARTS_CATALOGS_API_KEY || null;

// Validation
if (enabled && !baseURL) {
  throw new Error('PARTS_CATALOGS_BASE_URL is required when PARTS_CATALOGS_ENABLED=true');
}

if (enabled && timeoutMs <= 0) {
  throw new Error('PARTS_CATALOGS_TIMEOUT must be a positive number');
}

// Log configuration (without secrets)
logger.info({
  enabled,
  baseURL: enabled ? baseURL : '(disabled)',
  timeoutMs,
  hasApiKey: Boolean(apiKey)
}, 'parts-catalogs:config:loaded');

module.exports = {
  enabled,
  baseURL,
  timeoutMs,
  apiKey,
  
  // Service identification
  serviceName: 'parts-catalogs',
  version: '1.0.0'
};
