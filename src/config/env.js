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

  // eBay Official API configuration  
  ebay: {
    enabled: bool(process.env.MARKET_EBAY_ENABLED, true),
    // OAuth Client Credentials
    clientId: optional(process.env.EBAY_CLIENT_ID, '').trim(),
    clientSecret: optional(process.env.EBAY_CLIENT_SECRET, '').trim(),
    // Official API endpoints
    baseUrl: 'https://api.ebay.com',
    tokenUrl: 'https://api.ebay.com/identity/v1/oauth2/token',
    scope: 'https://api.ebay.com/oauth/api_scope',
    // Localization & marketplace settings
    marketplaceId: optional(process.env.EBAY_MARKETPLACE_ID, 'EBAY_US').trim(),
    deliveryCountry: optional(process.env.EBAY_DELIVERY_COUNTRY, 'IL').trim(),
    language: optional(process.env.EBAY_LANGUAGE, 'he-IL').trim(),
    // EPN Affiliate tracking (optional)
    epnCampaignId: optional(process.env.EPN_CAMPAIGN_ID, '').trim(),
    epnCustomId: optional(process.env.EPN_CUSTOM_ID, '').trim(),
    // Network configuration
    timeoutMs: Number(process.env.EBAY_TIMEOUT_MS) || 10000,
    retries: Number(process.env.EBAY_RETRIES) || 2,
    targetItems: Number(process.env.EBAY_TARGET_ITEMS) || 15,
    maxConcurrent: Number(process.env.EBAY_MAX_CONCURRENT) || 10,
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
    amazonConditionEnrichment: bool(process.env.AMAZON_CONDITION_ENRICHMENT, true),
  },

  // Amazon enrichment configuration
  amazonEnrichment: {
    enabled: bool(process.env.AMAZON_CONDITION_ENRICHMENT, true),
    topN: Number(process.env.AMZ_ENRICH_TOP_N) || 6,
    concurrency: Number(process.env.AMZ_ENRICH_CONCURRENCY) || 4,
    timeout: Number(process.env.AMZ_ENRICH_TIMEOUT_MS) || 8000, // Increased from 2000ms to 8000ms for Rainforest API
    cacheTTL: Number(process.env.AMZ_ENRICH_TTL_MS) || 86400000, // 24 hours
  },

  // Firebase configuration (optional)
  firebase: {
    projectId: optional(process.env.FIREBASE_PROJECT_ID, ''),
    clientEmail: optional(process.env.FIREBASE_CLIENT_EMAIL, ''),
    privateKey: optional(process.env.FIREBASE_PRIVATE_KEY, ''),
    enabled: Boolean(
      process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY
    ),
  },

  // MongoDB configuration
  mongo: {
    uri: optional(process.env.MONGODB_URI, ''),
    dbName: optional(process.env.MONGODB_DB_NAME, 'partscanner_logs'),
    enabled: Boolean(process.env.MONGODB_URI),
  },

  // Logging configuration
  logs: {
    enabled: process.env.LOGS_ENABLED === 'true',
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

// Diagnostic logging for eBay Official API configuration
console.log('[CONFIG] eBay Official API Configuration:');
console.log(`  MARKET_EBAY_ENABLED: ${process.env.MARKET_EBAY_ENABLED}`);
console.log(`  EBAY_CLIENT_ID: ${config.ebay.clientId ? 'SET (***' + config.ebay.clientId.slice(-4) + ')' : 'NOT SET'}`);
console.log(`  EBAY_CLIENT_SECRET: ${config.ebay.clientSecret ? 'SET (***' + config.ebay.clientSecret.slice(-4) + ')' : 'NOT SET'}`);
console.log(`  EBAY_MARKETPLACE_ID: ${config.ebay.marketplaceId}`);
console.log(`  EBAY_DELIVERY_COUNTRY: ${config.ebay.deliveryCountry}`);
console.log(`  EBAY_LANGUAGE: ${config.ebay.language}`);
console.log(`  config.ebay.enabled (before): ${config.ebay.enabled}`);

// Validate Official eBay API credentials
if (config.ebay.clientId && config.ebay.clientSecret) {
  // Official eBay API credentials available - keep enabled  
  console.log(`[CONFIG] ✅ eBay Official API service enabled`);
  console.log(`  OAuth Token URL: ${config.ebay.tokenUrl}`);
  console.log(`  Browse API Base: ${config.ebay.baseUrl}`);
  console.log(`  OAuth Scope: ${config.ebay.scope}`);
  console.log(`  config.ebay.enabled (after): ${config.ebay.enabled}`);
} else {
  config.ebay.enabled = false;
  console.warn('[CONFIG] ❌ eBay Official API credentials (EBAY_CLIENT_ID/EBAY_CLIENT_SECRET) not configured - eBay service disabled');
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

// MongoDB configuration logging
console.log('[CONFIG] MongoDB Configuration:');
if (config.mongo.enabled) {
  console.log(`  MONGODB_URI: ${config.mongo.uri ? 'SET (***' + config.mongo.uri.substring(config.mongo.uri.lastIndexOf('/') + 1, Math.min(config.mongo.uri.lastIndexOf('/') + 10, config.mongo.uri.length)) + '...)' : 'NOT SET'}`);
  console.log(`  MONGODB_DB_NAME: ${config.mongo.dbName}`);
  console.log(`  LOGS_ENABLED: ${config.logs.enabled}`);
  
  if (config.logs.enabled) {
    console.log(`[CONFIG] ✅ MongoDB search logging ENABLED`);
  } else {
    console.log(`[CONFIG] ⚠️  MongoDB configured but LOGS_ENABLED=false, search logging DISABLED`);
  }
} else {
  console.log(`[CONFIG] ⚠️  MongoDB NOT configured, search logging DISABLED`);
}

// Firebase configuration logging (DEPRECATED - replaced by MongoDB)
console.log('[CONFIG] Firebase Configuration (DEPRECATED):');
if (config.firebase.enabled) {
  console.log(`  FIREBASE_PROJECT_ID: ${config.firebase.projectId}`);
  console.log(`  FIREBASE_CLIENT_EMAIL: ${config.firebase.clientEmail}`);
  console.log(`  FIREBASE_PRIVATE_KEY: ${config.firebase.privateKey ? 'SET (***' + config.firebase.privateKey.substring(0, 20) + '...)' : 'NOT SET'}`);
  console.log(`[CONFIG] ⚠️  Firebase is deprecated, use MongoDB for logging`);
} else {
  console.log(`[CONFIG] ℹ️  Firebase NOT configured (MongoDB is the current logging backend)`);
}

// Validate host/baseURL consistency for RapidAPI providers only
// Note: eBay uses Official API endpoints, no host validation needed
const providers = ['amazon', 'temu', 'aliexpress', 'madeInChina'];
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
  console.log('  eBay Official API:', {
    enabled: config.ebay.enabled,
    baseUrl: config.ebay.baseUrl,
    tokenUrl: config.ebay.tokenUrl,
    marketplaceId: config.ebay.marketplaceId,
    deliveryCountry: config.ebay.deliveryCountry,
    language: config.ebay.language,
    clientIdLast4: maskKey(config.ebay.clientId),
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
