/**
 * Centralized Environment Configuration
 *
 * Responsibilities:
 * - Load dotenv before any config reads
 * - Export single config object with typed fields for all providers and features
 * - Provide bool() and must() helpers for consistent parsing
 * - Validate required environment variables with clear error messages
 * - Support graceful degradation for missing optional variables
 *
 * Architecture: Config (environment-driven behavior)
 * Dependencies: dotenv
 * Used by: All services, managers, controllers
 *
 * @module config/env
 */

import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables first
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * Parse boolean environment variable with flexible input support
 * @param {string|undefined} envValue - Environment variable value
 * @param {boolean} defaultValue - Default value if undefined
 * @returns {boolean} Parsed boolean value
 */
function bool(envValue, defaultValue = false) {
  if (envValue === undefined || envValue === null) {
    return defaultValue;
  }

  const normalized = String(envValue).toLowerCase().trim();

  // True values
  if (['true', '1', 'yes', 'on', 'enabled'].includes(normalized)) {
    return true;
  }

  // False values
  if (['false', '0', 'no', 'off', 'disabled'].includes(normalized)) {
    return false;
  }

  // Default for unknown values
  return defaultValue;
}

/**
 * Require environment variable with clear error message
 * @param {string|undefined} envValue - Environment variable value
 * @param {string} varName - Variable name for error message
 * @returns {string} Required environment variable value
 * @throws {Error} If environment variable is missing
 */
function must(envValue, varName) {
  if (!envValue || typeof envValue !== 'string' || envValue.trim() === '') {
    throw new Error(`${varName} environment variable is required but not set`);
  }
  return envValue.trim();
}

/**
 * Optional environment variable with fallback
 * @param {string|undefined} envValue - Environment variable value
 * @param {string} fallback - Fallback value
 * @returns {string} Environment variable or fallback value
 */
function optional(envValue, fallback) {
  return envValue && typeof envValue === 'string' && envValue.trim() ? envValue.trim() : fallback;
}

/**
 * Mask API key for safe logging (show only last 4 characters)
 * @param {string} key - API key to mask
 * @returns {string} Masked key
 */
function maskKey(key) {
  if (!key || typeof key !== 'string' || key.length < 4) {
    return '***';
  }
  return `***${key.slice(-4)}`;
}

/**
 * Validate that x-rapidapi-host matches the hostname of the base URL
 * @param {string} host - RapidAPI host header value
 * @param {string} baseUrl - Base URL for API calls
 * @param {string} provider - Provider name for error messages
 * @throws {Error} If host/baseURL mismatch detected
 */
function assertHostMatchesBaseURL(host, baseUrl, provider) {
  if (!host || !baseUrl) {
    return; // Skip validation if either is missing
  }

  try {
    const urlHost = new URL(baseUrl).hostname;
    if (host !== urlHost) {
      throw new Error(
        `[${provider}] Host/BaseURL mismatch: x-rapidapi-host=${host} vs baseUrl host=${urlHost}`
      );
    }
  } catch (error) {
    if (error.message.includes('Host/BaseURL mismatch')) {
      throw error;
    }
    throw new Error(`[${provider}] Invalid baseURL: ${baseUrl}`);
  }
}

// Build centralized configuration object
const config = {
  // Node environment
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3001,

  // OpenAI removed - feature deprecated (Phase 10)
  // Translation now uses Google Translate service (see tools/BackendArchitecture.md)

  // Amazon configuration
  amazon: {
    enabled: bool(process.env.MARKET_AMAZON_ENABLED, true),
    apiKey: optional(process.env.MARKET_AMAZON_API_KEY, ''),
    host: optional(process.env.AMAZON_RAPIDAPI_HOST, 'real-time-amazon-data.p.rapidapi.com'),
    baseUrl: optional(
      process.env.AMAZON_RAPIDAPI_BASE_URL,
      'https://real-time-amazon-data.p.rapidapi.com'
    ),
    timeoutMs: Number(process.env.AMAZON_TIMEOUT_MS) || 10000,
    retries: Number(process.env.AMAZON_RETRIES) || 2,
    // Configurable paths and parameters
    searchPath: optional(process.env.AMAZON_SEARCH_PATH, '/search'),
    queryParam: optional(process.env.AMAZON_QUERY_PARAM, 'query'),
    countryParam: optional(process.env.AMAZON_COUNTRY_PARAM, 'country'),
    pageParam: optional(process.env.AMAZON_PAGE_PARAM, 'page'),
    sortParam: optional(process.env.AMAZON_SORT_PARAM, 'sort'),
    conditionParam: optional(process.env.AMAZON_CONDITION_PARAM, 'condition'),
    sortDefault: optional(process.env.AMAZON_SORT_DEFAULT, 'RELEVANCE'),
    conditionDefault: optional(process.env.AMAZON_CONDITION_DEFAULT, 'ALL'),
  },

  // eBay configuration
  ebay: {
    enabled: bool(process.env.MARKET_EBAY_ENABLED, true),
    apiKey: optional(process.env.EBAY_RAPIDAPI_KEY, ''),
    host: optional(process.env.EBAY_RAPIDAPI_HOST, 'real-time-ebay-data.p.rapidapi.com'),
    baseUrl: optional(
      process.env.EBAY_RAPIDAPI_BASE_URL,
      'https://real-time-ebay-data.p.rapidapi.com'
    ),
    timeoutMs: Number(process.env.EBAY_TIMEOUT_MS) || 10000,
    retries: 0, // Disabled for eBay to prevent burst requests
    // Rate limiting configuration
    rateGapMs: Number(process.env.EBAY_RATELIMIT_MIN_GAP_MS) || 750,
    maxConcurrency: Number(process.env.EBAY_MAX_CONCURRENCY) || 1,
    // Single endpoint configuration
    searchPath: optional(process.env.EBAY_SEARCH_PATH, '/ebay_search'),
    searchQueryParam: optional(process.env.EBAY_SEARCH_QUERY_PARAM, 'q'),
    searchLimitParam: optional(process.env.EBAY_SEARCH_LIMIT_PARAM, 'limit'),
  },

  // Temu configuration
  temu: {
    enabled: bool(process.env.MARKET_TEMU_ENABLED, false), // Default disabled
    apiKey: optional(process.env.TEMU_RAPIDAPI_KEY, ''),
    host: optional(process.env.TEMU_RAPIDAPI_HOST, 'temu.p.rapidapi.com'),
    baseUrl: optional(process.env.TEMU_RAPIDAPI_BASE_URL, 'https://temu.p.rapidapi.com'),
    timeoutMs: Number(process.env.TEMU_TIMEOUT_MS) || 10000,
    retries: Number(process.env.TEMU_RETRIES) || 2,
  },

  // AliExpress configuration
  aliexpress: {
    enabled: bool(process.env.MARKET_ALI_EXPRESS_ENABLED, false), // Default disabled
    apiKey: optional(process.env.MARKET_ALI_EXPRESS_API_KEY, ''),
    host: optional(process.env.ALI_EXPRESS_RAPIDAPI_HOST, 'aliexpress-datahub.p.rapidapi.com'),
    baseUrl: optional(
      process.env.ALI_EXPRESS_RAPIDAPI_BASE_URL,
      'https://aliexpress-datahub.p.rapidapi.com'
    ),
    timeoutMs: Number(process.env.ALI_EXPRESS_TIMEOUT_MS) || 10000,
    retries: Number(process.env.ALI_EXPRESS_RETRIES) || 2,
  },

  // Made-in-China configuration
  madeInChina: {
    enabled: bool(process.env.MARKET_MADE_IN_CHINA_ENABLED, true),
    apiKey: optional(process.env.MARKET_MADE_IN_CHINA_API_KEY, ''),
    host: optional(
      process.env.MADE_IN_CHINA_RAPIDAPI_HOST,
      'made-in-china-ecommerce.p.rapidapi.com'
    ),
    baseUrl: optional(
      process.env.MADE_IN_CHINA_RAPIDAPI_BASE_URL,
      'https://made-in-china-ecommerce.p.rapidapi.com'
    ),
    timeoutMs: Number(process.env.MADE_IN_CHINA_TIMEOUT_MS) || 10000,
    retries: Number(process.env.MADE_IN_CHINA_RETRIES) || 2,
    // Configurable paths and parameters
    searchPath: optional(process.env.MIC_SEARCH_PATH, '/api/v1/made-in-china/search'),
    queryParam: optional(process.env.MIC_QUERY_PARAM, 'search'),
    countryParam: optional(process.env.MIC_COUNTRY_PARAM, 'country'),
    sortParam: optional(process.env.MIC_SORT_PARAM, 'sort'),
    categoryParam: optional(process.env.MIC_CATEGORY_PARAM, 'category'),
    countryDefault: optional(process.env.MIC_COUNTRY_DEFAULT, 'us'),
    sortDefault: optional(process.env.MIC_SORT_DEFAULT, 'relevance'),
    categoryDefault: optional(process.env.MIC_CATEGORY_DEFAULT, 'auto'),
  },

  // Feature flags
  features: {
    marketDebug: bool(process.env.MARKET_DEBUG, false),
    oemSearchEnabled: bool(process.env.OEM_SEARCH_ENABLED, false), // DEPRECATED (Phase 10) - OEM feature removed
    queryNormalizerEnabled: bool(process.env.QUERY_NORMALIZER_ENABLED, true),
    ebayHealthCheckEnabled: bool(process.env.EBAY_HEALTHCHECK_ENABLED, false),
  },

  // CORS configuration
  cors: {
    allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  },
};

// Disable providers without API keys (graceful degradation)
// Check for Rainforest API key (new integration) first
const rainforestKey = process.env.RAINFOREST_API_KEY;

// Diagnostic logging for Amazon configuration
console.log('[CONFIG] Amazon Configuration Check:');
console.log(`  RAINFOREST_API_KEY: ${rainforestKey ? '***' + rainforestKey.slice(-4) : 'NOT SET'}`);
console.log(`  MARKET_AMAZON_API_KEY: ${process.env.MARKET_AMAZON_API_KEY ? '***' + process.env.MARKET_AMAZON_API_KEY.slice(-4) : 'NOT SET'}`);
console.log(`  MARKET_AMAZON_ENABLED: ${process.env.MARKET_AMAZON_ENABLED}`);
console.log(`  config.amazon.apiKey (before): ${config.amazon.apiKey ? '***' + config.amazon.apiKey.slice(-4) : 'NOT SET'}`);
console.log(`  config.amazon.enabled (before): ${config.amazon.enabled}`);

if (rainforestKey) {
  config.amazon.apiKey = rainforestKey;
  config.amazon.enabled = bool(process.env.MARKET_AMAZON_ENABLED, true);
  console.log(`[CONFIG] ✅ Amazon service enabled with Rainforest API key`);
  console.log(`  config.amazon.apiKey (after): ***${config.amazon.apiKey.slice(-4)}`);
  console.log(`  config.amazon.enabled (after): ${config.amazon.enabled}`);
} else if (!config.amazon.apiKey) {
  config.amazon.enabled = false;
  console.warn('[CONFIG] ❌ Neither RAINFOREST_API_KEY nor MARKET_AMAZON_API_KEY set - Amazon service disabled');
}

if (!config.ebay.apiKey) {
  config.ebay.enabled = false;
  console.warn('EBAY_RAPIDAPI_KEY not set - eBay service disabled');
}

if (!config.temu.apiKey) {
  config.temu.enabled = false;
  // Temu is disabled by default, so only warn if explicitly enabled
  if (bool(process.env.MARKET_TEMU_ENABLED, false)) {
    console.warn('TEMU_RAPIDAPI_KEY not set - Temu service disabled');
  }
}

if (!config.aliexpress.apiKey) {
  config.aliexpress.enabled = false;
  // AliExpress is disabled by default, so only warn if explicitly enabled
  if (bool(process.env.MARKET_ALI_EXPRESS_ENABLED, false)) {
    console.warn('MARKET_ALI_EXPRESS_API_KEY not set - AliExpress service disabled');
  }
}

if (!config.madeInChina.apiKey) {
  config.madeInChina.enabled = false;
  console.warn('MARKET_MADE_IN_CHINA_API_KEY not set - Made-in-China service disabled');
}

// Validate host/baseURL consistency for all providers
const providers = ['amazon', 'ebay', 'temu', 'aliexpress', 'madeInChina'];
for (const providerName of providers) {
  const provider = config[providerName];
  if (provider && provider.enabled) {
    try {
      assertHostMatchesBaseURL(provider.host, provider.baseUrl, providerName.toUpperCase());
    } catch (error) {
      console.error(`[CONFIG ERROR] ${error.message}`);
      provider.enabled = false;
      console.warn(`${providerName.toUpperCase()} service disabled due to configuration error`);
    }
  }
}

// Startup configuration logging
if (config.features.marketDebug) {
  console.log('[CONFIG] Startup Configuration:');
  console.log('  Node Environment:', config.nodeEnv);
  // OpenAI config removed - feature deprecated (Phase 10)
  console.log('  Amazon:', {
    enabled: config.amazon.enabled,
    host: config.amazon.host,
    baseUrl: config.amazon.baseUrl,
    keyLast4: maskKey(config.amazon.apiKey),
  });
  console.log('  eBay:', {
    enabled: config.ebay.enabled,
    host: config.ebay.host,
    baseUrl: config.ebay.baseUrl,
    keyLast4: maskKey(config.ebay.apiKey),
  });
  console.log('  Temu:', {
    enabled: config.temu.enabled,
    host: config.temu.host,
    baseUrl: config.temu.baseUrl,
    keyLast4: maskKey(config.temu.apiKey),
  });
  console.log('  AliExpress:', {
    enabled: config.aliexpress.enabled,
    host: config.aliexpress.host,
    baseUrl: config.aliexpress.baseUrl,
    keyLast4: maskKey(config.aliexpress.apiKey),
  });
  console.log('  Made-in-China:', {
    enabled: config.madeInChina.enabled,
    host: config.madeInChina.host,
    baseUrl: config.madeInChina.baseUrl,
    keyLast4: maskKey(config.madeInChina.apiKey),
  });
  console.log('  Features:', config.features);
}

// Export configuration and helpers
// Named exports for services
const { amazon, ebay, madeinchina, temu, aliexpress, partsCatalogs, gov } = config;

export { 
  config, 
  bool, 
  must, 
  optional, 
  maskKey, 
  assertHostMatchesBaseURL,
  // Service-specific exports
  amazon,
  ebay,
  madeinchina,
  temu,
  aliexpress,
  partsCatalogs,
  gov
};

export default config;
