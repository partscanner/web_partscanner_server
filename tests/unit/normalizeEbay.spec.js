/**
 * Unit Tests - eBay Normalizers
 * Tests condition field extraction, top-level promotion, and backward compatibility
 * 
 * @module tests/unit/normalizeEbay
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
const { normalizeEbayProduct } = await import('../../src/utils/normalizeProduct.js');

describe('eBay Utility - normalizeEbayProduct()', () => {
  
  describe('Top-level condition field', () => {
    test('should promote condition to top-level when present in raw item', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' },
        condition: 'Used'
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result).toHaveProperty('condition');
      expect(result.condition).toBe('Used');
    });

    test('should set condition to null when not present in raw item', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' }
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result).toHaveProperty('condition');
      expect(result.condition).toBe(null);
    });
  });

  describe('Backward compatibility - metadata.condition', () => {
    test('should retain condition in metadata for backward compatibility', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' },
        condition: 'Used'
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result).toHaveProperty('metadata');
      expect(result.metadata).toHaveProperty('condition');
      expect(result.metadata.condition).toBe('Used');
    });

    test('should maintain metadata.condition even when top-level is null', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' }
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result).toHaveProperty('metadata');
      expect(result.metadata).toHaveProperty('condition');
      expect(result.metadata.condition).toBeUndefined();
    });

    test('should keep both top-level and metadata condition in sync', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' },
        condition: 'Refurbished'
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result.condition).toBe('Refurbished');
      expect(result.metadata.condition).toBe('Refurbished');
    });
  });

  describe('DTO structure invariants', () => {
    test('should maintain complete DTO structure with condition', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' },
        condition: 'New',
        seller: { username: 'testseller' },
        shippingOptions: [{ shippingCost: { value: '0.00', currency: 'USD' } }]
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      // Verify all required fields
      expect(result).toMatchObject({
        url: expect.any(String),
        title: expect.any(String),
        titleHebrew: expect.any(String),
        image: expect.any(String),
        price: expect.any(Number),
        currency: expect.any(String),
        priceILS: expect.any(Number),
        id: expect.any(String),
        source: 'ebay',
        deliveryCountry: expect.any(String),
        condition: 'New',
        metadata: expect.objectContaining({
          condition: 'New',
          seller: 'testseller',
          shippingIncluded: true
        })
      });
    });
  });

  describe('Metadata structure', () => {
    test('should preserve other metadata fields alongside condition', () => {
      const ebayItem = {
        itemId: '123456789',
        title: 'Test Product',
        itemWebUrl: 'https://ebay.com/itm/123456789',
        image: { imageUrl: 'https://example.com/image.jpg' },
        price: { value: '29.99', currency: 'USD' },
        condition: 'Used',
        seller: { username: 'testseller' },
        shippingOptions: [{ shippingCost: { value: '5.00', currency: 'USD' } }]
      };

      const result = normalizeEbayProduct(ebayItem, {
        titleHebrew: 'מוצר מבחן',
        deliveryCountry: 'IL'
      });

      expect(result.metadata).toMatchObject({
        condition: 'Used',
        seller: 'testseller',
        shippingIncluded: true
      });
    });
  });
});

