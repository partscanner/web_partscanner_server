/**
 * eBay Validation Schemas Test Suite
 * 
 * Purpose: Ensure Zod schemas enforce normalization and limits correctly
 * Scope: schemas/ebay.schema.js - EbaySearchSchema, EbayDetailsSchema
 */

const { EbaySearchSchema, EbayDetailsSchema } = require('../../src/schemas/ebay.schema');

describe('eBay Validation Schemas', () => {
  describe('EbaySearchSchema', () => {
    test('should validate and transform valid search parameters', () => {
      const validInputs = [
        {
          input: { searchClean: 'honda civic parts' },
          expected: { 
            searchClean: 'honda civic parts',
            country: 'US',
            page: 1
          }
        },
        {
          input: { 
            searchClean: '  brake rotors  ',
            country: 'ca',
            page: '2',
            oemNumbers: ['45251-S9A-000']
          },
          expected: {
            searchClean: 'brake rotors',
            country: 'CA', 
            page: 2,
            oemNumbers: ['45251-S9A-000']
          }
        }
      ];

      validInputs.forEach(({ input, expected }) => {
        const result = EbaySearchSchema.safeParse(input);
        
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toMatchObject(expected);
        }
      });
    });

    test('should apply default values for optional parameters', () => {
      const minimalInput = { searchClean: 'ebay test' };
      
      const result = EbaySearchSchema.safeParse(minimalInput);
      
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.searchClean).toBe('ebay test');
        expect(result.data.country).toBe('US');
        expect(result.data.page).toBe(1);
      }
    });
    
    test('should reject invalid search parameters', () => {
      const invalidInputs = [
        { input: {}, expectedError: 'required' },
        { input: { searchClean: 'x' }, expectedError: 'at least 2' },
        { input: { searchClean: 'a'.repeat(201) }, expectedError: 'less than 200' },
        { input: { searchClean: 'valid', page: 0 }, expectedError: 'at least 1' },
        { input: { searchClean: 'valid', page: 6 }, expectedError: 'at most 5' }
      ];

      invalidInputs.forEach(({ input, expectedError }) => {
        const result = EbaySearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        if (!result.success) {
          const errorMessages = result.error.errors.map(e => e.message).join(' ').toLowerCase();
          expect(errorMessages).toContain(expectedError.toLowerCase());
        }
      });
    });
  });

  describe('EbayDetailsSchema', () => {
    test('should validate valid eBay item ID parameters', () => {
      const validInputs = [
        { input: { itemId: '123456789' }, expected: { itemId: '123456789', country: 'US' }},
        { input: { itemId: '987654321', country: 'uk' }, expected: { itemId: '987654321', country: 'UK' }}
      ];

      validInputs.forEach(({ input, expected }) => {
        const result = EbayDetailsSchema.safeParse(input);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toMatchObject(expected);
        }
      });
    });

    test('should reject invalid item ID parameters', () => {
      const invalidInputs = [
        { input: {}, expectedError: 'required' },
        { input: { itemId: 'abc' }, expectedError: 'at least 5' }
      ];

      invalidInputs.forEach(({ input, expectedError }) => {
        const result = EbayDetailsSchema.safeParse(input);
        expect(result.success).toBe(false);
        if (!result.success) {
          const errorMessages = result.error.errors.map(e => e.message).join(' ').toLowerCase();
          expect(errorMessages).toContain(expectedError.toLowerCase());
        }
      });
    });
  });
});
