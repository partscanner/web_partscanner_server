/**
 * Tests for utils/price - Price parsing utilities
 *
 * Test coverage:
 * - parsePrice() with various input formats (object, string, number)
 * - Provider-specific price field variations
 * - Currency extraction and normalization
 * - Rating and condition parsing
 * - Error handling for unparseable data
 */

const { parsePrice, parseRating, normalizeCondition, formatPrice } = require('../../src/utils/price');

describe('Price Utilities', () => {
  
  describe('parsePrice()', () => {
    
    it('should parse object format with amount and currency', () => {
      const input = { amount: 45.99, currency: 'USD', display: '$45.99' };
      const result = parsePrice(input);
      
      expect(result).toEqual({
        priceValue: 45.99,
        currency: 'USD',
        priceDisplay: '$45.99'
      });
    });
    
    it('should parse string prices with currency symbols', () => {
      const testCases = [
        { input: '$45.99', expected: { priceValue: 45.99, currency: 'USD', priceDisplay: '$45.99' }},
        { input: '£29.99', expected: { priceValue: 29.99, currency: 'GBP', priceDisplay: '£29.99' }},
        { input: '€150.00', expected: { priceValue: 150.00, currency: 'EUR', priceDisplay: '€150.00' }},
        { input: '¥500', expected: { priceValue: 500, currency: 'JPY', priceDisplay: '¥500' }}
      ];
      
      testCases.forEach(({ input, expected }) => {
        const result = parsePrice(input);
        expect(result).toEqual(expected);
      });
    });
    
    it('should handle Amazon-specific price formats', () => {
      const amazonFormats = [
        // Direct string format
        '$123.45',
        // Object with nested structure
        { price_amount: 123.45, currency: 'USD', price_display: '$123.45' },
        // Product price variations
        { product_price: '$123.45', currency: 'USD' }
      ];
      
      amazonFormats.forEach(input => {
        const result = parsePrice(input);
        expect(result.priceValue).toBe(123.45);
        expect(result.currency).toBeTruthy();
      });
    });
    
    it('should handle eBay-specific price formats', () => {
      const ebayFormats = [
        // eBay API nested price object
        { value: 89.99, currency: 'USD' },
        // Current price format
        { currentPrice: { value: 89.99, currency: 'USD' }},
        // Buy it now format
        { buyItNowPrice: '$89.99' }
      ];
      
      ebayFormats.forEach(input => {
        const result = parsePrice(input);
        expect(result.priceValue).toBe(89.99);
      });
    });
    
    it('should handle Temu-specific price formats', () => {
      const temuFormats = [
        // Price string format
        { price_str: '$67.99', currency: 'USD' },
        // Min price format  
        { min_price: 67.99, currency: 'USD' },
        // Formatted price
        { price_amount: 67.99, currency: 'USD', formatted_price: '$67.99' }
      ];
      
      temuFormats.forEach(input => {
        const result = parsePrice(input);
        expect(result.priceValue).toBe(67.99);
      });
    });
    
    it('should handle numeric input without currency', () => {
      const result = parsePrice(99.99);
      expect(result).toEqual({
        priceValue: 99.99,
        currency: null,
        priceDisplay: null
      });
    });
    
    it('should return nulls for unparseable input', () => {
      const invalidInputs = [null, undefined, '', 'invalid', {}, { invalid: true }];
      
      invalidInputs.forEach(input => {
        const result = parsePrice(input);
        expect(result).toEqual({
          priceValue: null,
          currency: null,
          priceDisplay: null
        });
      });
    });
    
    it('should handle prices with commas and spaces', () => {
      const result = parsePrice('$1,234.56');
      expect(result.priceValue).toBe(1234.56);
      expect(result.currency).toBe('USD');
    });
    
  });
  
  describe('parseRating()', () => {
    
    it('should parse numeric ratings', () => {
      expect(parseRating(4.5)).toBe(4.5);
      expect(parseRating(98)).toBe(98);
    });
    
    it('should extract ratings from strings', () => {
      expect(parseRating('4.5 stars')).toBe(4.5);
      expect(parseRating('98%')).toBe(98);
      expect(parseRating('Rating: 4.7/5')).toBe(4.7);
    });
    
    it('should return null for invalid ratings', () => {
      expect(parseRating('')).toBe(null);
      expect(parseRating('no rating')).toBe(null);
      expect(parseRating(null)).toBe(null);
    });
    
  });
  
  describe('normalizeCondition()', () => {
    
    it('should normalize to standard conditions', () => {
      expect(normalizeCondition('New')).toBe('new');
      expect(normalizeCondition('Brand New')).toBe('new');
      expect(normalizeCondition('Used - Good')).toBe('used');
      expect(normalizeCondition('Refurbished')).toBe('refurbished');
      expect(normalizeCondition('Renewed')).toBe('refurbished');
    });
    
    it('should preserve non-standard conditions', () => {
      expect(normalizeCondition('Like New')).toBe('Like New');
      expect(normalizeCondition('Open Box')).toBe('Open Box');
    });
    
    it('should return null for invalid input', () => {
      expect(normalizeCondition('')).toBe(null);
      expect(normalizeCondition(null)).toBe(null);
      expect(normalizeCondition(undefined)).toBe(null);
    });
    
  });
  
  describe('formatPrice()', () => {
    
    it('should format prices with currency', () => {
      expect(formatPrice(45.99, 'USD')).toBe('$45.99');
      expect(formatPrice(29.99, 'GBP')).toBe('£29.99');
      expect(formatPrice(150.00, 'EUR')).toBe('€150.00');
    });
    
    it('should handle null prices', () => {
      expect(formatPrice(null, 'USD')).toBe(null);
      expect(formatPrice(undefined, 'USD')).toBe(null);
    });
    
    it('should fallback for invalid currency codes', () => {
      const result = formatPrice(99.99, 'INVALID');
      expect(result).toBe('99.99 INVALID');
    });
    
  });
  
});
