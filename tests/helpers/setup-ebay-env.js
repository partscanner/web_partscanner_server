/**
 * Test Environment Setup for eBay Tests
 * 
 * IMPORTANT: This file must be imported FIRST in any test file that uses EbayService.
 * 
 * Reason: ESM modules are evaluated at import time. The service configuration
 * in src/config/env.js reads environment variables during module initialization.
 * Setting env vars in beforeEach() is too late.
 * 
 * Usage:
 *   import './tests/helpers/setup-ebay-env.js'; // FIRST import
 *   import * as EbayService from '../src/services/EbayService.official.js';
 */

// Set eBay service environment variables BEFORE any imports
process.env.MARKET_EBAY_ENABLED = 'true';

// Official eBay API credentials
process.env.EBAY_CLIENT_ID = 'test_client_id_mock';
process.env.EBAY_CLIENT_SECRET = 'test_client_secret_mock';
process.env.EBAY_MARKETPLACE_ID = 'EBAY_US';
process.env.EBAY_DELIVERY_COUNTRY = 'IL';
process.env.EBAY_LANGUAGE = 'he-IL';
process.env.EBAY_TIMEOUT_MS = '5000';
process.env.EBAY_RETRIES = '1';

// Legacy RapidAPI key (still checked by env.js for enable flag)
// This is a mock value for testing purposes
process.env.EBAY_RAPIDAPI_KEY = 'mock_rapidapi_key_for_tests';

// Disable Google Translate for unit tests (faster, deterministic)
process.env.GOOGLE_TRANSLATE_ENABLED = 'false';

// Ensure this is treated as an ES module
export {};

