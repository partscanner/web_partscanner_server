/**
 * Currency Conversion Utility
 * 
 * Purpose: Centralize currency conversion logic across marketplace services
 * Phase: 6 - Utility Modules Integration
 * 
 * @module utils/currency
 */

import { logger } from './logger.js';

// Exchange rates (static for Phase 6, can be replaced with API in future)
const EXCHANGE_RATES = {
  USD_TO_ILS: 3.4,
  EUR_TO_ILS: 3.7,
  GBP_TO_ILS: 4.3,
};

/**
 * Convert currency from one type to another
 * 
 * @param {number} value - Amount to convert
 * @param {string} from - Source currency code (default: 'USD')
 * @param {string} to - Target currency code (default: 'ILS')
 * @returns {number|null} Converted amount rounded to 2 decimals, or null if invalid
 * 
 * @example
 * convertCurrency(100, 'USD', 'ILS') // Returns 340.00
 * convertCurrency(50, 'EUR', 'ILS') // Returns 185.00
 */
export function convertCurrency(value, from = 'USD', to = 'ILS') {
  // Validate input
  if (!value || typeof value !== 'number' || isNaN(value) || value < 0) {
    logger.debug(
      { value, from, to },
      'currency:convert:invalid-input'
    );
    return null;
  }

  // If same currency, return as-is
  if (from === to) {
    return Math.round(value * 100) / 100;
  }

  // Get conversion rate
  const rateKey = `${from}_TO_${to}`;
  const rate = EXCHANGE_RATES[rateKey];

  if (!rate) {
    logger.warn(
      { from, to, rateKey },
      'currency:convert:rate-not-found'
    );
    return null;
  }

  // Convert and round to 2 decimals
  const converted = value * rate;
  return Math.round(converted * 100) / 100;
}

/**
 * Convert USD to ILS (convenience function)
 * 
 * @param {number} usdAmount - Amount in USD
 * @returns {number|null} Amount in ILS or null if invalid
 */
export function convertUSDtoILS(usdAmount) {
  return convertCurrency(usdAmount, 'USD', 'ILS');
}

/**
 * Get current exchange rate between two currencies
 * 
 * @param {string} from - Source currency code
 * @param {string} to - Target currency code
 * @returns {number|null} Exchange rate or null if not found
 */
export function getExchangeRate(from, to) {
  if (from === to) return 1.0;
  
  const rateKey = `${from}_TO_${to}`;
  return EXCHANGE_RATES[rateKey] || null;
}

/**
 * Format currency value with proper currency symbol
 * 
 * @param {number} value - Amount to format
 * @param {string} currency - Currency code (default: 'ILS')
 * @returns {string} Formatted currency string
 * 
 * @example
 * formatCurrency(340.00, 'ILS') // Returns "₪340.00"
 * formatCurrency(100, 'USD') // Returns "$100.00"
 */
export function formatCurrency(value, currency = 'ILS') {
  if (!value || typeof value !== 'number' || isNaN(value)) {
    return '—';
  }

  const symbols = {
    ILS: '₪',
    USD: '$',
    EUR: '€',
    GBP: '£',
  };

  const symbol = symbols[currency] || currency;
  const formatted = value.toFixed(2);

  return `${symbol}${formatted}`;
}

/**
 * Update exchange rates dynamically (for future API integration)
 * 
 * @param {Object} rates - Object with rate keys like 'USD_TO_ILS'
 */
export function updateExchangeRates(rates) {
  Object.assign(EXCHANGE_RATES, rates);
  logger.info(
    { updatedRates: Object.keys(rates) },
    'currency:rates:updated'
  );
}

export default {
  convertCurrency,
  convertUSDtoILS,
  getExchangeRate,
  formatCurrency,
  updateExchangeRates,
};

