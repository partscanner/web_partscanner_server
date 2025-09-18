/**
 * Centralized configuration for Temu module, loading and validating environment variables with fail-fast behavior.
 *
 * Responsibilities:
 * - Load Temu-specific environment variables
 * - Validate required configuration (fail-fast on missing API key)
 * - Provide default values for optional settings
 * - Derive additional config (host from baseURL)
 * - Export consistent config object for Temu services
 *
 * Layer: Config (environment validation)
 * Used by: Services (TemuService)
 * Dependencies: None (process.env only)
 *
 * Environment Variables:
 * - MARKET_TEMU_API_KEY (required) - RapidAPI key for Temu
 * - MARKET_TEMU_ENABLED (optional, default: true) - Feature flag
 * - MARKET_TEMU_BASE_URL (optional, default: RapidAPI Temu endpoint)
 * - TEMU_TIMEOUT_MS (optional, default: 10000)
 * - TEMU_RETRIES (optional, default: 2) 
 * - TEMU_BASE_DELAY_MS (optional, default: 200)
 *
 * @module config/temu.config
 */

const { AppError } = require('../errors/AppError');

// Load environment variables
const API_KEY = process.env.MARKET_TEMU_API_KEY;
const ENABLED = process.env.MARKET_TEMU_ENABLED !== 'false'; // Default true
const BASE_URL = process.env.MARKET_TEMU_BASE_URL || 'https://temu.p.rapidapi.com';

// Fail-fast validation
if (!API_KEY) {
  throw new AppError('INTERNAL_SERVER_ERROR', 500, 'Missing MARKET_TEMU_API_KEY environment variable', {
    context: 'TemuConfig'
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
  timeoutMs: Number(process.env.TEMU_TIMEOUT_MS || 10000),
  retries: Number(process.env.TEMU_RETRIES || 2),
  baseDelayMs: Number(process.env.TEMU_BASE_DELAY_MS || 200)
};
