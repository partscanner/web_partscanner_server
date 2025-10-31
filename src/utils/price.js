/**
 * Shared price parsing utilities for marketplace items
 *
 * Responsibilities:
 * - Parse various price formats to standardized { priceValue, currency, priceDisplay }
 * - Handle common provider-specific price field variations
 * - Never invent values - return null for unparseable data
 * - Preserve original display strings when available
 *
 * @module utils/price
 */

import { logger } from './logger.js';

/**
 * Parse price information from various upstream formats
 * @param {any} input - Price data from provider API (object, string, or number)
 * @returns {Object} Parsed price information
 * @returns {number|null} return.priceValue - Numeric price for calculations/sorting
 * @returns {string|null} return.currency - ISO currency code (USD, EUR, GBP, etc.)
 * @returns {string|null} return.priceDisplay - Human-readable price string (optional)
 */
function parsePrice(input) {
  if (!input) {
    return { priceValue: null, currency: null, priceDisplay: null };
  }

  // Handle object format (e.g., { amount: 123.45, currency: 'USD', display: '$123.45' })
  if (typeof input === 'object' && input !== null) {
    // Handle nested price objects (eBay format: { currentPrice: { value: X, currency: Y }})
    const amount = input.amount || input.value || input.price || 
                  input.price_amount || input.min_price_amount ||
                  parseNumericValue(input.product_price) || 
                  parseNumericValue(input.price_str) ||
                  parseNumericValue(input.min_price) ||
                  (input.currentPrice && input.currentPrice.value) ||
                  (input.buyItNowPrice && parseNumericValue(input.buyItNowPrice));
    
    const currency = input.currency || input.currencyCode || input.curr ||
                    (input.currentPrice && input.currentPrice.currency) ||
                    (input.price && input.price.currency) || null;
                    
    const display = input.display || input.formatted || input.displayPrice ||
                   input.price_display || input.formatted_price ||
                   input.price_str || null;

    return {
      priceValue: parseNumericValue(amount),
      currency: currency,
      priceDisplay: display
    };
  }

  // Handle string format (e.g., "$123.45", "£99.99", "€150.00")
  if (typeof input === 'string') {
    const priceValue = parseNumericValue(input);
    const currency = extractCurrency(input);
    
    return {
      priceValue,
      currency,
      priceDisplay: priceValue !== null ? input.trim() : null
    };
  }

  // Handle numeric format
  if (typeof input === 'number') {
    return {
      priceValue: input,
      currency: null, // Cannot infer currency from number alone
      priceDisplay: null
    };
  }

  // Unknown format
  logger.warn({ 
    input: typeof input === 'object' ? Object.keys(input) : input,
    type: typeof input 
  }, 'price-utils:parse:unknown_format');

  return { priceValue: null, currency: null, priceDisplay: null };
}

/**
 * Extract numeric value from various formats
 * @param {any} value - Value to parse as number
 * @returns {number|null} Numeric value or null if unparseable
 */
function parseNumericValue(value) {
  if (typeof value === 'number') {
    return isNaN(value) ? null : value;
  }

  if (typeof value === 'string') {
    // Remove currency symbols, commas, spaces, and other non-numeric chars except decimal point
    const cleaned = value.replace(/[^0-9.-]/g, '');
    
    if (!cleaned) return null;
    
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? null : parsed;
  }

  return null;
}

/**
 * Extract currency code from price string
 * @param {string} priceString - Price string with potential currency symbols
 * @returns {string|null} Currency code or null if not detectable
 */
function extractCurrency(priceString) {
  if (!priceString || typeof priceString !== 'string') return null;

  const str = priceString.trim().toLowerCase();

  // Common currency symbols and codes
  const currencyMap = {
    '$': 'USD',
    '£': 'GBP', 
    '€': 'EUR',
    '¥': 'JPY',
    'usd': 'USD',
    'eur': 'EUR',
    'gbp': 'GBP',
    'cad': 'CAD',
    'jpy': 'JPY'
  };

  // Check for explicit currency codes first
  for (const [key, code] of Object.entries(currencyMap)) {
    if (str.includes(key)) {
      return code;
    }
  }

  return null;
}

/**
 * Parse seller rating from various formats
 * @param {any} rating - Rating data from provider
 * @returns {number|null} Numeric rating or null
 */
function parseRating(rating) {
  if (typeof rating === 'number') {
    return isNaN(rating) ? null : rating;
  }

  if (typeof rating === 'string') {
    // Extract numeric rating (e.g., "4.5 stars", "98%", "4.5/5")
    const match = rating.match(/(\d+\.?\d*)/);
    if (match) {
      const parsed = parseFloat(match[1]);
      return isNaN(parsed) ? null : parsed;
    }
  }

  return null;
}

/**
 * Normalize item condition to standard values
 * Canonical outputs: 'new', 'used', 'refurbished', 'open-box', 'for-parts', or null
 * @param {string} condition - Raw condition string from provider
 * @returns {string|null} Standardized condition or null
 */
function normalizeCondition(condition) {
  if (!condition || typeof condition !== 'string') return null;

  // Preprocessing: lowercase, trim, collapse whitespace to single spaces
  let lower = condition.toLowerCase().replace(/\s+/g, ' ').trim();

  // Strip single trailing punctuation if present: ! . , ; :
  lower = lower.replace(/[!.,;:]$/, '');

  // Precedence order (most specific to least specific):
  
  // 1. for-parts: Check for parts/non-functional keywords
  if (lower.includes('parts') || lower.includes('not working') || lower.includes('spares')) {
    return 'for-parts';
  }

  // 2. open-box: Check for open box or "new other" patterns
  if ((lower.includes('open') && lower.includes('box')) || lower.includes('new other') || lower.includes('new with defects')) {
    return 'open-box';
  }

  // 3. refurbished: Check for refurb/renewed patterns
  if (lower.includes('refurb') || lower.includes('renewed')) {
    return 'refurbished';
  }

  // 4. new: Exact match for "new" or "brand new" after preprocessing
  if (lower === 'new' || lower === 'brand new') {
    return 'new';
  }

  // 5. used: Check for used/pre-owned and common condition grades
  // Includes: "used", "pre-owned", "preowned", "very good", "good", "acceptable", "grade a/b/c"
  // Note: "fair" is considered too ambiguous and returns null
  if (lower.includes('used') || 
      lower.includes('pre-owned') || lower.includes('pre owned') || lower.includes('preowned') ||
      lower === 'very good' || lower === 'good' || lower === 'acceptable' ||
      lower.includes('grade')) {
    return 'used';
  }
  
  // 6. ambiguous → null: Everything else (like new, excellent, mint, non-English, etc.)
  // Never return "unknown" string
  logger.debug({ rawCondition: condition }, 'Unknown condition value, returning null');
  return null;
}

/**
 * Format numeric price for display
 * @param {number} priceValue - Numeric price
 * @param {string} currency - Currency code
 * @returns {string|null} Formatted price display
 */
function formatPrice(priceValue, currency) {
  if (priceValue === null || priceValue === undefined) return null;
  if (!currency) return priceValue.toString();

  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency
    }).format(priceValue);
  } catch (error) {
    // Fallback for invalid currency codes
    return `${priceValue} ${currency}`;
  }
}

// TODO: Provider-specific parsing nuances:
// - Amazon: May use { amount: 123.45, currency: 'USD' } or "$123.45" format
// - eBay: May use currentPrice/buyItNowPrice fields, various currency formats
// - Temu: May use price_str, min_price, currency fields separately

export {
  parsePrice,
  parseNumericValue,
  extractCurrency,
  parseRating,
  normalizeCondition,
  formatPrice
};
