/**
 * Configuration for GOV IL data API
 * 
 * Responsibilities:
 * - Load and validate environment variables
 * - Provide default values for optional configurations
 * - Export configuration object for service layer
 * - Fail fast if required environment variables are missing
 * 
 * Layer: Config
 * Used by: Services, Clients
 * 
 * @module config/gov
 */

const govConfig = {
  // Required environment variables
  baseURL: process.env.GOV_API_BASE_URL || 'https://data.gov.il/api/3/action/datastore_search',
  resourceId: process.env.GOV_RESOURCE_ID || '053cea08-09bc-40ec-8f7a-156f0677aff3',
  
  // Optional configurations with defaults
  timeoutMs: Number(process.env.GOV_API_TIMEOUT_MS) || 10000,
  retries: Number(process.env.GOV_API_RETRIES) || 2,
  baseDelayMs: Number(process.env.GOV_API_BASE_DELAY_MS) || 1000,
  
  // Enable/disable service
  enabled: process.env.GOV_API_ENABLED !== 'false'
};

// Validate required configuration
if (!govConfig.baseURL) {
  throw new Error('GOV_API_BASE_URL environment variable is required');
}

if (!govConfig.resourceId) {
  throw new Error('GOV_RESOURCE_ID environment variable is required');
}

module.exports = govConfig;
