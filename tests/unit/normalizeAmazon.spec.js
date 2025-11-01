/**
 * Unit Tests - Amazon Normalizers
 * Tests condition field extraction and normalization across Amazon touchpoints
 * 
 * @module tests/unit/normalizeAmazon
 */

import { jest } from '@jest/globals';

// Mock dependencies
jest.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
}));

jest.mock('../../src/utils/currency.js', () => ({
  convertCurrency: jest.fn((amount, from, to) => {
    // Simple mock: assume 1 USD = 3.5 ILS
    if (from === 'USD' && to === 'ILS') return amount * 3.5;
    return amount;
  })
}));

// Import after mocking
const { normalizeAmazonProduct } = await import('../../src/utils/normalizeProduct.js');

describe('Amazon Utility - normalizeAmazonProduct()', () => {
  
  describe('Condition field presence', () => {
    test('should include top-level condition when provided', () => {
      const amazonItem = {
        asin: 'B08N5WRWNW',
        title: 'Test Product',
        link: 'https://amazon.com/dp/B08N5WRWNW',
        main_image: { link: 'https://example.com/image.jpg' },
        buybox_winner: {
          price: { value: 29.99, currency: 'USD' }
        }
      };

      const result = normalizeAmazonProduct(amazonItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL',
        condition: 'new'
      });

      expect(result).toHaveProperty('condition');
      expect(result.condition).toBe('new');
    });

    test('should set condition to null when not provided', () => {
      const amazonItem = {
        asin: 'B08N5WRWNW',
        title: 'Test Product',
        link: 'https://amazon.com/dp/B08N5WRWNW',
        main_image: { link: 'https://example.com/image.jpg' },
        buybox_winner: {
          price: { value: 29.99, currency: 'USD' }
        }
      };

      const result = normalizeAmazonProduct(amazonItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result).toHaveProperty('condition');
      expect(result.condition).toBe(null);
    });

    test('should override null condition with explicit null option', () => {
      const amazonItem = {
        asin: 'B08N5WRWNW',
        title: 'Test Product',
        link: 'https://amazon.com/dp/B08N5WRWNW',
        main_image: { link: 'https://example.com/image.jpg' },
        buybox_winner: {
          price: { value: 29.99, currency: 'USD' }
        }
      };

      const result = normalizeAmazonProduct(amazonItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL',
        condition: null
      });

      expect(result).toHaveProperty('condition');
      expect(result.condition).toBe(null);
    });
  });

  describe('Condition normalization integration', () => {
    test('should accept already normalized condition', () => {
      const amazonItem = {
        asin: 'B08N5WRWNW',
        title: 'Test Product',
        link: 'https://amazon.com/dp/B08N5WRWNW',
        main_image: { link: 'https://example.com/image.jpg' },
        buybox_winner: {
          price: { value: 29.99, currency: 'USD' }
        }
      };

      const validConditions = ['new', 'used', 'refurbished', 'open-box', 'for-parts'];
      
      validConditions.forEach(condition => {
        const result = normalizeAmazonProduct(amazonItem, {
          titleHebrew: 'מוצר מבחן',
          deliveryCountry: 'IL',
          condition
        });

        expect(result.condition).toBe(condition);
      });
    });
  });

  describe('DTO structure invariants', () => {
    test('should maintain complete DTO structure with condition', () => {
      const amazonItem = {
        asin: 'B08N5WRWNW',
        title: 'Test Product',
        link: 'https://amazon.com/dp/B08N5WRWNW',
        main_image: { link: 'https://example.com/image.jpg' },
        buybox_winner: {
          price: { value: 29.99, currency: 'USD' }
        }
      };

      const result = normalizeAmazonProduct(amazonItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL',
        condition: 'refurbished'
      });

      // Verify all required fields (price, priceILS, image can be null if not provided)
      expect(result).toMatchObject({
        url: expect.any(String),
        title: expect.any(String),
        titleHebrew: expect.any(String),
        currency: expect.any(String),
        id: expect.any(String),
        source: 'amazon',
        deliveryCountry: expect.any(String),
        condition: 'refurbished'
      });
      
      // Verify these fields exist (can be null)
      expect(result).toHaveProperty('image');
      expect(result).toHaveProperty('price');
      expect(result).toHaveProperty('priceILS');
    });

    test('should not include metadata for Amazon products', () => {
      const amazonItem = {
        asin: 'B08N5WRWNW',
        title: 'Test Product',
        link: 'https://amazon.com/dp/B08N5WRWNW',
        main_image: { link: 'https://example.com/image.jpg' },
        buybox_winner: {
          price: { value: 29.99, currency: 'USD' }
        }
      };

      const result = normalizeAmazonProduct(amazonItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL',
        condition: 'new'
      });

      expect(result).not.toHaveProperty('metadata');
    });
  });
});

