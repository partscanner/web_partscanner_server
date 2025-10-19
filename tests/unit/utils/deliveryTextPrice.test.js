/**
 * Delivery Text Price Detection & Conversion Tests
 * 
 * Comprehensive test suite for detecting and converting monetary amounts
 * in delivery/shipping text while avoiding false positives (dates, durations, quantities).
 */

import { describe, test, expect } from '@jest/globals';
import { detectMonetaryAmount, replaceMonetaryAmountWithILS } from '../../../src/utils/deliveryTextPrice.js';

describe('detectMonetaryAmount', () => {
  
  describe('Positive Cases - Should Detect Prices', () => {
    test('should detect $12.99 format', () => {
      const result = detectMonetaryAmount('FREE delivery $12.99');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(12.99);
      expect(result.currency).toBe('USD');
      expect(result.originalText).toBe('$12.99');
    });

    test('should detect USD 12.99 format', () => {
      const result = detectMonetaryAmount('Shipping USD 12.99');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(12.99);
      expect(result.currency).toBe('USD');
    });

    test('should detect 12.99 USD format', () => {
      const result = detectMonetaryAmount('Import fees 12.99 USD');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(12.99);
      expect(result.currency).toBe('USD');
    });

    test('should detect £15.50', () => {
      const result = detectMonetaryAmount('Delivery £15.50');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(15.50);
      expect(result.currency).toBe('GBP');
    });

    test('should detect €20.00', () => {
      const result = detectMonetaryAmount('Shipping €20.00');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(20.00);
      expect(result.currency).toBe('EUR');
    });

    test('should detect ₪30', () => {
      const result = detectMonetaryAmount('משלוח ₪30');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(30);
      expect(result.currency).toBe('ILS');
    });

    test('should detect $1,234.99 with thousands separator', () => {
      const result = detectMonetaryAmount('Delivery $1,234.99');
      expect(result).toBeTruthy();
      expect(result.amount).toBe(1234.99);
      expect(result.currency).toBe('USD');
    });
  });

  describe('Negative Cases - Should NOT Detect', () => {
    test('should NOT detect "Oct 22" as price', () => {
      const result = detectMonetaryAmount('FREE delivery by Oct 22');
      expect(result).toBeNull();
    });

    test('should NOT detect "10/22" date format', () => {
      const result = detectMonetaryAmount('Arrives 10/22');
      expect(result).toBeNull();
    });

    test('should NOT detect "22nd" ordinal', () => {
      const result = detectMonetaryAmount('Delivery by 22nd');
      expect(result).toBeNull();
    });

    test('should NOT detect "3–5 days" duration', () => {
      const result = detectMonetaryAmount('Delivery in 3–5 days');
      expect(result).toBeNull();
    });

    test('should NOT detect "2-pack" quantity', () => {
      const result = detectMonetaryAmount('Available in 2-pack');
      expect(result).toBeNull();
    });

    test('should NOT detect standalone numbers without currency', () => {
      const result = detectMonetaryAmount('Delivery in 2 days');
      expect(result).toBeNull();
    });

    test('should NOT detect weekday names', () => {
      const result = detectMonetaryAmount('Ships Mon, Oct 21');
      expect(result).toBeNull();
    });
  });

  describe('Edge Cases', () => {
    test('should handle null input', () => {
      const result = detectMonetaryAmount(null);
      expect(result).toBeNull();
    });

    test('should handle empty string', () => {
      const result = detectMonetaryAmount('');
      expect(result).toBeNull();
    });

    test('should handle text without any numbers', () => {
      const result = detectMonetaryAmount('Free shipping available');
      expect(result).toBeNull();
    });
  });
});

describe('replaceMonetaryAmountWithILS', () => {
  
  const mockConvert = (value, from, to) => {
    if (from === 'USD' && to === 'ILS') return value * 3.4;
    if (from === 'GBP' && to === 'ILS') return value * 4.3;
    if (from === 'EUR' && to === 'ILS') return value * 3.7;
    return value;
  };

  describe('Price Replacement', () => {
    test('should replace $12.99 with ₪44.17', () => {
      const input = 'FREE delivery $12.99 by Oct 22';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toBe('FREE delivery ₪44.17 by Oct 22');
    });

    test('should preserve dates and non-price numbers', () => {
      const input = 'Delivery Oct 22';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toBe('Delivery Oct 22');  // Unchanged (no price detected)
    });

    test('should return original if no price detected', () => {
      const input = 'Free shipping available';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toBe('Free shipping available');
    });

    test('should skip if already ILS', () => {
      const input = 'Shipping ₪30';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toBe('Shipping ₪30');  // Unchanged (already ILS)
    });

    test('should format with 2 decimal places', () => {
      const input = 'Delivery $10';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toContain('₪34.00');  // 10 * 3.4 = 34.00
    });
  });

  describe('Error Handling', () => {
    test('should handle null input', () => {
      const output = replaceMonetaryAmountWithILS(null, mockConvert);
      expect(output).toBe('');
    });

    test('should handle empty string', () => {
      const output = replaceMonetaryAmountWithILS('', mockConvert);
      expect(output).toBe('');
    });

    test('should handle conversion function errors gracefully', () => {
      const errorConvert = () => { throw new Error('Conversion failed'); };
      const input = 'Delivery $12.99';
      const output = replaceMonetaryAmountWithILS(input, errorConvert);
      expect(output).toBe('Delivery $12.99');  // Original preserved on error
    });
  });

  describe('Real-World Examples', () => {
    test('should handle complex Amazon delivery text', () => {
      const input = 'FREE delivery Tue, Oct 21 on $35 of items shipped by Amazon';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toContain('₪119.00');  // 35 * 3.4
      expect(output).toContain('Oct 21');   // Date preserved
    });

    test('should handle eBay shipping cost', () => {
      const input = 'Shipping: $23.33';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toBe('Shipping: ₪79.32');
    });

    test('should preserve text without prices', () => {
      const input = 'Delivery available (Israel not mentioned)';
      const output = replaceMonetaryAmountWithILS(input, mockConvert);
      expect(output).toBe('Delivery available (Israel not mentioned)');
    });
  });
});
