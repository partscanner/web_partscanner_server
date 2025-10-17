/**
 * Jest ESM Setup - Environment Variable Loading
 * 
 * Loads environment variables for eBay Official API testing.
 * Provides graceful degradation when credentials are missing.
 * 
 * Required for: OAuth Client Credentials, Browse API, route integration tests
 * Used by: All eBay test suites via Jest setupFiles
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment files in precedence order
try {
  // 1. Load main .env file
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  
  // 2. Load test-specific overrides (if exists)  
  dotenv.config({ path: path.resolve(__dirname, '../../.env.test.local') });
  
  console.log('[SETUP] Environment files loaded successfully');
} catch (error) {
  console.warn('[SETUP] Could not load dotenv, using system environment:', error.message);
}

/**
 * Mask sensitive environment variable for safe logging
 * @param {string} value - Environment variable value  
 * @returns {string} Masked value (last 4 chars only)
 */
function maskEnvVar(value) {
  if (!value || typeof value !== 'string' || value.length < 4) {
    return 'NOT_SET';
  }
  return `***${value.slice(-4)}`;
}

/**
 * Validate required eBay environment variables
 * @returns {Object} Validation results and status
 */
function validateEbayEnvironment() {
  const requiredVars = [
    'MARKET_EBAY_ENABLED',
    'EBAY_CLIENT_ID', 
    'EBAY_CLIENT_SECRET',
    'EBAY_MARKETPLACE_ID',
    'EBAY_DELIVERY_COUNTRY',
    'EBAY_LANGUAGE'
  ];
  
  const optionalVars = [
    'EBAY_TIMEOUT_MS',
    'EBAY_RETRIES', 
    'EBAY_TARGET_ITEMS',
    'EBAY_MAX_CONCURRENT'
  ];

  const status = {
    hasCredentials: Boolean(process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET),
    hasConfig: Boolean(process.env.EBAY_MARKETPLACE_ID && process.env.EBAY_DELIVERY_COUNTRY),
    missingVars: [],
    warnings: []
  };

  console.log('[SETUP] eBay Official API Environment Validation:');
  
  // Check required variables
  requiredVars.forEach(varName => {
    const value = process.env[varName];
    const isSensitive = varName.includes('CLIENT_ID') || varName.includes('CLIENT_SECRET');
    const displayValue = isSensitive ? maskEnvVar(value) : (value || 'NOT_SET');
    
    console.log(`  ${varName}: ${displayValue}`);
    
    if (!value) {
      status.missingVars.push(varName);
      
      if (isSensitive) {
        status.warnings.push(`${varName} missing - OAuth will fail`);
      }
    }
  });

  // Check optional variables with defaults
  optionalVars.forEach(varName => {
    const value = process.env[varName];
    const displayValue = value || 'DEFAULT';
    console.log(`  ${varName}: ${displayValue}`);
  });

  // Overall status
  console.log(`[SETUP] Credential Status: ${status.hasCredentials ? '✅ Available' : '❌ Missing'}`);
  console.log(`[SETUP] Configuration Status: ${status.hasConfig ? '✅ Complete' : '⚠️  Incomplete'}`);
  
  if (!status.hasCredentials) {
    console.warn('[SETUP] ⚠️  EBAY_CLIENT_ID/EBAY_CLIENT_SECRET missing - live OAuth tests will be skipped');
  }
  
  if (status.missingVars.length > 0) {
    console.warn(`[SETUP] Missing variables: ${status.missingVars.join(', ')}`);
  }

  return status;
}

// Validate environment and set global test utilities
const envStatus = validateEbayEnvironment();

// Set global utilities for test access
global.EBAY_TEST_ENV = {
  hasCredentials: envStatus.hasCredentials,
  hasConfig: envStatus.hasConfig,
  maskValue: maskEnvVar,
  shouldSkipLiveTests: !envStatus.hasCredentials,
  warnings: envStatus.warnings
};

// Set test defaults for missing optional variables
if (!process.env.EBAY_TIMEOUT_MS) {
  process.env.EBAY_TIMEOUT_MS = '15000'; // 15 seconds for tests
}
if (!process.env.EBAY_RETRIES) {
  process.env.EBAY_RETRIES = '1'; // Reduced retries for faster test feedback
}
if (!process.env.EBAY_TARGET_ITEMS) {
  process.env.EBAY_TARGET_ITEMS = '5'; // Small test batches
}
if (!process.env.EBAY_MAX_CONCURRENT) {
  process.env.EBAY_MAX_CONCURRENT = '3'; // Conservative for tests
}

console.log('[SETUP] eBay environment loaded successfully');
console.log(`[SETUP] Live tests will be: ${envStatus.hasCredentials ? 'EXECUTED' : 'SKIPPED'}`);

export { validateEbayEnvironment, maskEnvVar };
