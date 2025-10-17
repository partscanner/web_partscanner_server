/**
 * Jest Setup - Environment Variable Loading
 * 
 * Loads environment variables from .env and .env.test.local before tests run.
 * Provides fallbacks and masking utilities for test diagnostics.
 * 
 * This setup file runs BEFORE any modules are loaded, ensuring environment
 * variables are available to all test suites.
 */

import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables in order of precedence
// 1. Load main .env file
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// 2. Load test-specific overrides (if exists)
dotenv.config({ path: path.resolve(__dirname, '../../.env.test.local') });

/**
 * Mask sensitive values for safe logging in tests
 * @param {string} value - Environment variable value
 * @returns {string} Masked value showing only last 4 characters
 */
function maskSensitiveValue(value) {
  if (!value || typeof value !== 'string' || value.length < 4) {
    return 'NOT_SET';
  }
  return `***${value.slice(-4)}`;
}

/**
 * Check if eBay credentials are available for live testing
 * @returns {Object} Credential availability status
 */
function checkEbayCredentials() {
  return {
    hasClientId: Boolean(process.env.EBAY_CLIENT_ID),
    hasClientSecret: Boolean(process.env.EBAY_CLIENT_SECRET),
    clientIdMasked: maskSensitiveValue(process.env.EBAY_CLIENT_ID),
    clientSecretMasked: maskSensitiveValue(process.env.EBAY_CLIENT_SECRET),
    marketplaceId: process.env.EBAY_MARKETPLACE_ID || 'NOT_SET',
    deliveryCountry: process.env.EBAY_DELIVERY_COUNTRY || 'NOT_SET',
    language: process.env.EBAY_LANGUAGE || 'NOT_SET',
    enabled: process.env.MARKET_EBAY_ENABLED || 'NOT_SET',
  };
}

// Log environment status for test debugging (without secrets)
const ebayStatus = checkEbayCredentials();
console.log('[TEST-SETUP] eBay Test Environment Status:');
console.log(`  MARKET_EBAY_ENABLED: ${ebayStatus.enabled}`);
console.log(`  EBAY_CLIENT_ID: ${ebayStatus.clientIdMasked}`);
console.log(`  EBAY_CLIENT_SECRET: ${ebayStatus.clientSecretMasked}`);
console.log(`  EBAY_MARKETPLACE_ID: ${ebayStatus.marketplaceId}`);
console.log(`  EBAY_DELIVERY_COUNTRY: ${ebayStatus.deliveryCountry}`);
console.log(`  EBAY_LANGUAGE: ${ebayStatus.language}`);

// Set global test utilities
global.EBAY_TEST_UTILS = {
  maskSensitiveValue,
  checkEbayCredentials,
  hasValidCredentials: ebayStatus.hasClientId && ebayStatus.hasClientSecret,
};

// Set test-specific environment defaults
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

// Ensure required timeout for eBay API tests
if (!process.env.EBAY_TIMEOUT_MS) {
  process.env.EBAY_TIMEOUT_MS = '15000'; // 15 second default for tests
}

console.log('[TEST-SETUP] Environment variables loaded successfully');
console.log(`[TEST-SETUP] eBay credentials available: ${global.EBAY_TEST_UTILS.hasValidCredentials ? 'YES' : 'NO'}`);