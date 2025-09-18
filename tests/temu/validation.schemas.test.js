/**
 * Temu Validation Schemas Test Suite
 * 
 * Purpose: Ensure Zod schemas enforce normalization and limits correctly
 * Scope: schemas/temu.schema.js - TemuSearchSchema, TemuDetailsSchema
 */

const { TemuSearchSchema, TemuDetailsSchema } = require('../../src/schemas/temu.schema');

describe('Temu Validation Schemas', () => {
  describe('TemuSearchSchema', () => {
    test('should validate and transform valid search parameters', () => {
      const validInputs = [
        {
          input: { searchClean: 'car accessories' },
          expected: { 
            searchClean: 'car accessories',
            country: 'US',
            page: 1
          }
        },
        {
          input: { 
            searchClean: '  phone case  ',
            country: 'ca',
            page: '3',
            oemNumbers: ['12345-ABCD-678']
          },
          expected: {
            searchClean: 'phone case',
            country: 'CA', 
            page: 3,
            oemNumbers: ['12345-ABCD-678']
          }
        }
      ];

      validInputs.forEach(({ input, expected }) => {
        const result = TemuSearchSchema.safeParse(input);
        
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toMatchObject(expected);
        }
      });
    });

    test('should apply default values for optional parameters', () => {
      const minimalInput = { searchClean: 'temu test' };
      
      const result = TemuSearchSchema.safeParse(minimalInput);
      
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.searchClean).toBe('temu test');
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
        const result = TemuSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        if (!result.success) {
          const errorMessages = result.error.errors.map(e => e.message).join(' ').toLowerCase();
          expect(errorMessages).toContain(expectedError.toLowerCase());
        }
      });
    });
  });

  describe('TemuDetailsSchema', () => {
    test('should validate valid Temu item ID parameters', () => {
      const validInputs = [
        { input: { itemId: 'goods_12345' }, expected: { itemId: 'goods_12345', country: 'US' }},
        { input: { itemId: 'item_67890', country: 'uk' }, expected: { itemId: 'item_67890', country: 'UK' }}
      ];

      validInputs.forEach(({ input, expected }) => {
        const result = TemuDetailsSchema.safeParse(input);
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
        const result = TemuDetailsSchema.safeParse(input);
        expect(result.success).toBe(false);
        if (!result.success) {
          const errorMessages = result.error.errors.map(e => e.message).join(' ').toLowerCase();
          expect(errorMessages).toContain(expectedError.toLowerCase());
        }
      });
    });
  });
});
