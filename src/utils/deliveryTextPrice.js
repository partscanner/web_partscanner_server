/**
 * Delivery Text Price Detection & Conversion Utility
 * 
 * Purpose: Detect monetary amounts in delivery/shipping text and convert to ILS
 * Use Case: Transform "FREE delivery $12.99" to "FREE delivery ₪44.17"
 * 
 * @module utils/deliveryTextPrice
 */

import { logger } from './logger.js';
import { convertCurrency, formatCurrency } from './currency.js';

/**
 * Detect monetary amount in text with context validation
 * 
 * @param {string} text - Text to analyze (e.g., "Shipping $12.99")
 * @returns {Object|null} Detected amount or null
 * 
 * Return structure:
 * {
 *   amount: number,        // Numeric value (12.99)
 *   currency: string,      // Currency code ('USD', 'EUR', etc.)
 *   start: number,         // Start position in text
 *   end: number,           // End position in text
 *   originalText: string   // Matched substring ("$12.99")
 * }
 */
export function detectMonetaryAmount(text) {
  if (!text || typeof text !== 'string') {
    return null;
  }

  // Currency symbol to code mapping
  const currencySymbols = {
    '$': 'USD',
    '£': 'GBP',
    '€': 'EUR',
    '₪': 'ILS',
    '¥': 'JPY',
  };

  // Duration/quantity patterns to exclude (check entire text)
  const durationPatterns = /\d+\s*[-–—]\s*\d+\s*(days?|weeks?|months?)/i;
  const quantityPatterns = /\d+\s*[-–—]?\s*(pack|items?|pcs?|piece)/i;

  // Skip if text contains obvious duration or quantity patterns
  if (durationPatterns.test(text) || quantityPatterns.test(text)) {
    logger.debug({ text: text.substring(0, 50) }, 'delivery-price:excluded:duration-or-quantity');
    return null;
  }

  // Pattern: Currency symbol followed by number, or number followed by currency code
  // Matches: $12.99, 12.99 USD, USD 12.99, £15, €20.50, ₪30
  const moneyPattern = /([$£€₪¥])\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)|(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)\s*(USD|EUR|GBP|ILS|JPY|usd|eur|gbp|ils|jpy)|(USD|EUR|GBP|ILS|JPY|usd|eur|gbp|ils|jpy)\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/;

  const match = text.match(moneyPattern);
  
  if (!match) {
    return null;
  }

  let amount, currency, start, originalText;

  // Symbol prefix format: $12.99
  if (match[1] && match[2]) {
    currency = currencySymbols[match[1]] || 'USD';
    amount = parseFloat(match[2].replace(/,/g, ''));
    start = match.index;
    originalText = match[0];
  }
  // Number-currency format: 12.99 USD
  else if (match[3] && match[4]) {
    currency = match[4].toUpperCase();
    amount = parseFloat(match[3].replace(/,/g, ''));
    start = match.index;
    originalText = match[0];
  }
  // Currency-number format: USD 12.99
  else if (match[5] && match[6]) {
    currency = match[5].toUpperCase();
    amount = parseFloat(match[6].replace(/,/g, ''));
    start = match.index;
    originalText = match[0];
  }
  else {
    return null;
  }

  // Validate the amount is reasonable
  if (isNaN(amount) || amount <= 0 || amount > 10000) {
    return null;
  }

  // Additional validation: Check if the matched number is part of a date pattern
  // Look at context around the match to exclude dates like "Oct 22" where 22 has no currency
  const contextBefore = text.substring(Math.max(0, start - 20), start);
  const contextAfter = text.substring(start + originalText.length, Math.min(text.length, start + originalText.length + 20));
  const context = contextBefore + originalText + contextAfter;
  
  // Date context indicators around the match
  const dateContext = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|by|on)\b/i;
  
  // If no currency symbol in match and date context nearby, likely a date
  if (!match[1] && dateContext.test(context)) {
    logger.debug({ context: context.substring(0, 50) }, 'delivery-price:excluded:date-context');
    return null;
  }

  return {
    amount,
    currency,
    start,
    end: start + originalText.length,
    originalText,
  };
}

/**
 * Replace detected monetary amounts with ILS equivalent
 * 
 * @param {string} text - Original text with prices
 * @param {Function} convertFn - Currency conversion function (convertCurrency)
 * @returns {string} Text with prices converted to ILS
 * 
 * Example:
 * Input:  "FREE delivery $12.99 by Oct 22"
 * Output: "FREE delivery ₪44.17 by Oct 22"
 */
export function replaceMonetaryAmountWithILS(text, convertFn) {
  if (!text || typeof text !== 'string') {
    return text || '';
  }

  try {
    // Detect monetary amount
    const detected = detectMonetaryAmount(text);
    
    if (!detected) {
      // No price found, return original
      return text;
    }

    // Skip if already in ILS
    if (detected.currency === 'ILS' || text.includes('₪')) {
      logger.debug({ text: text.substring(0, 50) }, 'delivery-price:already-ils:skipped');
      return text;
    }

    // Convert to ILS
    const ilsAmount = convertFn(detected.amount, detected.currency, 'ILS');
    
    if (!ilsAmount || isNaN(ilsAmount)) {
      logger.warn(
        {
          amount: detected.amount,
          currency: detected.currency,
        },
        'delivery-price:conversion-failed'
      );
      return text;  // Keep original on conversion failure
    }

    // Format with ₪ symbol
    const ilsFormatted = formatCurrency(ilsAmount, 'ILS');

    // Replace original price with ILS version
    const before = text.substring(0, detected.start);
    const after = text.substring(detected.end);
    const result = before + ilsFormatted + after;

    logger.debug(
      {
        original: detected.originalText,
        converted: ilsFormatted,
      },
      'delivery-price:converted-to-ils'
    );

    return result;
  } catch (error) {
    logger.warn(
      {
        error: error.message,
        text: text.substring(0, 50),
      },
      'delivery-price:replace:error'
    );
    return text;  // Return original on any error
  }
}

export default {
  detectMonetaryAmount,
  replaceMonetaryAmountWithILS,
};
