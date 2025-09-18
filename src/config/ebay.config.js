/**
 * Centralized configuration for eBay module, loading and validating environment variables with fail-fast behavior.
 *
 * Responsibilities:
 * - Load eBay-specific environment variables
 * - Validate required configuration (fail-fast on missing API key)
 * - Provide default values for optional settings
 * - Derive additional config (host from baseURL)
 * - Export consistent config object for eBay services
 *
 * Layer: Config (environment validation)
 * Used by: Services (EbayService)
 * Dependencies: None (process.env only)
 *
 * Environment Variables:
 * - MARKET_EBAY_API_KEY (required) - RapidAPI key for eBay
 * - MARKET_EBAY_ENABLED (optional, default: true) - Feature flag
 * - MARKET_EBAY_BASE_URL (optional, default: RapidAPI eBay endpoint)
 * - EBAY_TIMEOUT_MS (optional, default: 10000)
 * - EBAY_RETRIES (optional, default: 2) 
 * - EBAY_BASE_DELAY_MS (optional, default: 200)
 *
 * @module config/ebay.config
 */

const { AppError } = require('../errors/AppError');

// Load environment variables
const API_KEY = process.env.MARKET_EBAY_API_KEY;
const ENABLED = process.env.MARKET_EBAY_ENABLED !== 'false'; // Default true
const BASE_URL = process.env.MARKET_EBAY_BASE_URL || 'https://ebay-data-scraper.p.rapidapi.com';

// Fail-fast validation
if (!API_KEY) {
  throw new AppError('INTERNAL_SERVER_ERROR', 500, 'Missing MARKET_EBAY_API_KEY environment variable', {
    context: 'EbayConfig'
  });
}

// Derive host from BASE_URL
const host = new URL(BASE_URL).host;

// Export configuration object
module.exports = {
  apiKey: API_KEY,
  enabled: ENABLED,
  baseURL: BASE_URL,
  host: host,
  timeoutMs: Number(process.env.EBAY_TIMEOUT_MS || 10000),
  retries: Number(process.env.EBAY_RETRIES || 2),
  baseDelayMs: Number(process.env.EBAY_BASE_DELAY_MS || 200)
};
