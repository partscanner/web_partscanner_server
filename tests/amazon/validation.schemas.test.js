/**
 * Validation Schemas Test Suite
 * 
 * Purpose: Ensure Zod schemas enforce normalization and limits correctly
 * Scope: schemas/amazon.schema.js - AmazonSearchSchema, AmazonDetailsSchema
 */

const { AmazonSearchSchema, AmazonDetailsSchema } = require('../../src/schemas/amazon.schema');

describe('Amazon Validation Schemas', () => {
  describe('AmazonSearchSchema', () => {
    test('should validate and transform valid search parameters', () => {
      const validInputs = [
        {
          input: { searchClean: 'brake pads honda civic' },
          expected: { 
            searchClean: 'brake pads honda civic',
            country: 'US',
            page: 1
          }
        },
        {
          input: { 
            searchClean: '  oil filter  ',  // Test trimming
            country: 'uk',                  // Test case normalization  
            page: '3',                      // Test coercion
            oemNumbers: ['45022-S9A-000']   // Test OEM format
          },
          expected: {
            searchClean: 'oil filter',
            country: 'UK', 
            page: 3,
            oemNumbers: ['45022-S9A-000']
          }
        }
      ];

      validInputs.forEach(({ input, expected }) => {
        const result = AmazonSearchSchema.safeParse(input);
        
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toMatchObject(expected);
        }
      });
    });

    test('should apply default values for optional parameters', () => {
      const minimalInput = { searchClean: 'test query' };
      
      const result = AmazonSearchSchema.safeParse(minimalInput);
      
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.searchClean).toBe('test query');
        expect(result.data.country).toBe('US'); // Default
        expect(result.data.page).toBe(1); // Default
        expect(result.data.oemNumbers).toBeUndefined(); // Optional
      }
    });
    
    test('should reject invalid search parameters', () => {
      const invalidInputs = [
        // Missing required field
        { input: {}, expectedError: 'required' },
        // searchClean too short
        { input: { searchClean: 'x' }, expectedError: 'at least 2' },
        // searchClean too long
        { input: { searchClean: 'a'.repeat(201) }, expectedError: 'less than 200' },
        // Invalid page range
        { input: { searchClean: 'valid', page: 0 }, expectedError: 'at least 1' },
        { input: { searchClean: 'valid', page: 6 }, expectedError: 'at most 5' },
        // Invalid oemNumbers format
        { input: { searchClean: 'valid', oemNumbers: 'not-array' }, expectedError: 'array' },
        { input: { searchClean: 'valid', oemNumbers: ['abc'] }, expectedError: '5-20' }
      ];

      invalidInputs.forEach(({ input, expectedError }) => {
        const result = AmazonSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        if (!result.success) {
          const errorMessages = result.error.errors.map(e => e.message).join(' ').toLowerCase();
          expect(errorMessages).toContain(expectedError.toLowerCase());
        }
      });
    });

    test('should normalize string inputs correctly', () => {
      const testCases = [
        { input: '  trim spaces  ', expected: 'trim spaces' },
        { input: 'UPPERCASE', expected: 'UPPERCASE' },
        { input: 'MiXeD cAsE', expected: 'MiXeD cAsE' }
      ];

      testCases.forEach(({ input, expected }) => {
        const result = AmazonSearchSchema.safeParse({ searchClean: input });
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.searchClean).toBe(expected);
        }
      });
    });
  });

  describe('AmazonDetailsSchema', () => {
    test('should validate valid ASIN parameters', () => {
      const validInputs = [
        { input: { asin: 'B001EXACTM' }, expected: { asin: 'B001EXACTM', country: 'US' }},
        { input: { asin: 'B001TEST12', country: 'uk' }, expected: { asin: 'B001TEST12', country: 'UK' }}
      ];

      validInputs.forEach(({ input, expected }) => {
        const result = AmazonDetailsSchema.safeParse(input);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toMatchObject(expected);
        }
      });
    });

    test('should reject invalid ASIN parameters', () => {
      const invalidInputs = [
        { input: {}, expectedError: 'required' },
        { input: { asin: 'abc' }, expectedError: '10 uppercase' },
        { input: { asin: 'toolong123' }, expectedError: '10 uppercase' },
        { input: { asin: 'b001test12' }, expectedError: '10 uppercase' } // lowercase
      ];

      invalidInputs.forEach(({ input, expectedError }) => {
        const result = AmazonDetailsSchema.safeParse(input);
        expect(result.success).toBe(false);
        if (!result.success) {
          const errorMessages = result.error.errors.map(e => e.message).join(' ').toLowerCase();
          expect(errorMessages).toContain(expectedError.toLowerCase());
        }
      });
    });
  });
});