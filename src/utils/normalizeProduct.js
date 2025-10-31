/**
 * Product DTO Normalizer Utility
 * 
 * Purpose: Standardize product data from different marketplace sources
 * Phase: 6 - Utility Modules Integration
 * 
 * @module utils/normalizeProduct
 */

import { logger } from './logger.js';
import { convertCurrency } from './currency.js';

/**
 * Standard product DTO schema
 * @typedef {Object} NormalizedProduct
 * @property {string} url - Product URL
 * @property {string} title - Product title (English)
 * @property {string} titleHebrew - Product title (Hebrew translation)
 * @property {string|null} image - Product image URL
 * @property {number|null} price - Product price (original currency)
 * @property {string} currency - Price currency code (USD, ILS, etc.)
 * @property {number|null} priceILS - Price converted to ILS
 * @property {string} id - Product ID or ASIN
 * @property {string} source - Marketplace source (amazon, ebay, etc.)
 * @property {string} deliveryCountry - Delivery country code
 * @property {string|null} condition - Product condition (new, used, refurbished, open-box, for-parts, or null)
 * @property {Object} [metadata] - Additional marketplace-specific data
 */

/**
 * Normalize Amazon Rainforest API product
 * 
 * @param {Object} rawItem - Raw product data from Rainforest API
 * @param {Object} options - Normalization options
 * @param {string} options.titleHebrew - Hebrew translation of title
 * @param {string} options.deliveryCountry - Delivery country (default: 'IL')
 * @returns {NormalizedProduct|null} Normalized product or null if invalid
 */
export function normalizeAmazonProduct(rawItem, options = {}) {
  if (!rawItem || typeof rawItem !== 'object') {
    return null;
  }

  try {
    // Extract core fields
    const url = rawItem.link || null;
    const title = rawItem.title || '';
    const image = rawItem.image || null;
    const price = rawItem.price?.value || null;
    const currency = rawItem.price?.currency || 'USD';
    const asin = rawItem.asin || null;

    // Validate required fields
    if (!url || !title) {
      logger.debug(
        { asin, hasUrl: !!url, hasTitle: !!title },
        'normalize:amazon:missing-required-fields'
      );
      return null;
    }

    // Convert price to ILS if needed
    let priceILS = null;
    if (price && typeof price === 'number') {
      if (currency === 'ILS') {
        priceILS = price;
      } else {
        priceILS = convertCurrency(price, currency, 'ILS');
      }
    }

    return {
      url,
      title,
      titleHebrew: options.titleHebrew || title,
      image,
      price,
      currency,
      priceILS,
      id: asin,
      asin,  // NEW: Explicitly include ASIN for enrichment
      source: 'amazon',
      deliveryCountry: options.deliveryCountry || 'IL',
      condition: options.condition || null,
      metadata: {
        asin,  // NEW: Also store in metadata for redundancy
      },
    };
  } catch (error) {
    logger.warn(
      {
        error: error.message,
        asin: rawItem?.asin,
      },
      'normalize:amazon:error'
    );
    return null;
  }
}

/**
 * Normalize eBay Official API product
 * 
 * @param {Object} rawItem - Raw product data from eBay Buy API
 * @param {Object} options - Normalization options
 * @param {string} options.titleHebrew - Hebrew translation of title
 * @param {string} options.deliveryCountry - Delivery country (default: 'IL')
 * @returns {NormalizedProduct|null} Normalized product or null if invalid
 */
export function normalizeEbayProduct(rawItem, options = {}) {
  if (!rawItem || typeof rawItem !== 'object') {
    return null;
  }

  try {
    const url = rawItem.itemWebUrl || rawItem.itemAffiliateWebUrl || null;
    const title = rawItem.title || '';
    const image = rawItem.image?.imageUrl || rawItem.thumbnailImages?.[0]?.imageUrl || null;
    const price = rawItem.price?.value ? parseFloat(rawItem.price.value) : null;
    const currency = rawItem.price?.currency || 'USD';
    const itemId = rawItem.itemId || rawItem.legacyItemId || null;

    if (!url || !title) {
      logger.debug(
        { itemId, hasUrl: !!url, hasTitle: !!title },
        'normalize:ebay:missing-required-fields'
      );
      return null;
    }

    // Convert price to ILS
    let priceILS = null;
    if (price && typeof price === 'number') {
      if (currency === 'ILS') {
        priceILS = price;
      } else {
        priceILS = convertCurrency(price, currency, 'ILS');
      }
    }

    return {
      url,
      title,
      titleHebrew: options.titleHebrew || title,
      image,
      price,
      currency,
      priceILS,
      id: itemId,
      source: 'ebay',
      deliveryCountry: options.deliveryCountry || 'IL',
      condition: rawItem.condition || null,
      metadata: {
        condition: rawItem.condition, // DEPRECATED: Use top-level condition instead
        seller: rawItem.seller?.username,
        shippingIncluded: rawItem.shippingOptions?.length > 0,
      },
    };
  } catch (error) {
    logger.warn(
      {
        error: error.message,
        itemId: rawItem?.itemId,
      },
      'normalize:ebay:error'
    );
    return null;
  }
}

/**
 * Normalize generic marketplace product
 * Use this for marketplaces without specific normalizers
 * 
 * @param {Object} rawItem - Raw product data
 * @param {string} source - Marketplace source name
 * @param {Object} options - Normalization options
 * @returns {NormalizedProduct|null} Normalized product or null if invalid
 */
export function normalizeGenericProduct(rawItem, source, options = {}) {
  if (!rawItem || typeof rawItem !== 'object') {
    return null;
  }

  try {
    const url = rawItem.url || rawItem.link || rawItem.productUrl || null;
    const title = rawItem.title || rawItem.name || rawItem.productName || '';
    const image = rawItem.image || rawItem.imageUrl || rawItem.thumbnail || null;
    const price = rawItem.price || rawItem.amount || null;
    const currency = rawItem.currency || 'USD';
    const id = rawItem.id || rawItem.productId || rawItem.sku || null;

    if (!url || !title) {
      logger.debug(
        { source, id, hasUrl: !!url, hasTitle: !!title },
        'normalize:generic:missing-required-fields'
      );
      return null;
    }

    let priceILS = null;
    if (price && typeof price === 'number') {
      if (currency === 'ILS') {
        priceILS = price;
      } else {
        priceILS = convertCurrency(price, currency, 'ILS');
      }
    }

    return {
      url,
      title,
      titleHebrew: options.titleHebrew || title,
      image,
      price,
      currency,
      priceILS,
      id,
      source,
      deliveryCountry: options.deliveryCountry || 'IL',
      condition: rawItem.condition || null,
    };
  } catch (error) {
    logger.warn(
      {
        error: error.message,
        source,
        id: rawItem?.id,
      },
      'normalize:generic:error'
    );
    return null;
  }
}

/**
 * Batch normalize products from a specific marketplace
 * 
 * @param {Array} rawItems - Array of raw product data
 * @param {string} source - Marketplace source ('amazon', 'ebay', etc.)
 * @param {Object} options - Normalization options
 * @param {Function} options.translateFn - Async function to translate titles
 * @param {string} options.deliveryCountry - Delivery country
 * @returns {Promise<Array>} Array of normalized products (nulls filtered out)
 */
export async function batchNormalizeProducts(rawItems, source, options = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return [];
  }

  const normalizer = getNormalizerForSource(source);

  // If translation function provided, translate all titles first
  let translations = [];
  if (options.translateFn && typeof options.translateFn === 'function') {
    const titles = rawItems.map(item => item.title || '').filter(Boolean);
    if (titles.length > 0) {
      translations = await options.translateFn(titles);
    }
  }

  // Normalize each product
  const normalized = rawItems.map((item, index) => {
    const translatedTitle = translations[index] || null;
    return normalizer(item, { ...options, titleHebrew: translatedTitle });
  });

  // Filter out null values
  return normalized.filter(item => item !== null);
}

/**
 * Get the appropriate normalizer function for a marketplace source
 * 
 * @param {string} source - Marketplace source name
 * @returns {Function} Normalizer function
 */
function getNormalizerForSource(source) {
  switch (source.toLowerCase()) {
    case 'amazon':
      return normalizeAmazonProduct;
    case 'ebay':
      return normalizeEbayProduct;
    default:
      return (item, options) => normalizeGenericProduct(item, source, options);
  }
}

/**
 * Validate normalized product has all required fields
 * 
 * @param {Object} product - Normalized product to validate
 * @returns {boolean} True if valid, false otherwise
 */
export function isValidProduct(product) {
  if (!product || typeof product !== 'object') {
    return false;
  }

  const requiredFields = ['url', 'title', 'source'];
  return requiredFields.every(field => product[field]);
}

/**
 * Remove null/undefined fields from product object
 * 
 * @param {Object} product - Product object to clean
 * @returns {Object} Cleaned product object
 */
export function cleanProduct(product) {
  if (!product || typeof product !== 'object') {
    return {};
  }

  const cleaned = {};
  for (const [key, value] of Object.entries(product)) {
    if (value !== null && value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export default {
  normalizeAmazonProduct,
  normalizeEbayProduct,
  normalizeGenericProduct,
  batchNormalizeProducts,
  getNormalizerForSource,
  isValidProduct,
  cleanProduct,
};

