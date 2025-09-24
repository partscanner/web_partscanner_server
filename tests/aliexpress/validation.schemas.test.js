/**
 * AliExpress Validation Schemas Test Suite
 * 
 * Purpose: Unit tests for Zod schemas used in AliExpress route validation
 * Scope: Schema validation logic, field transformations, error messages
 * 
 * Test Strategy:
 * - Test valid inputs produce expected normalized output
 * - Test invalid inputs produce appropriate validation errors
 * - Test edge cases and boundary conditions
 * - Test optional field handling and defaults
 */

const { 
  AliExpressSearchSchema, 
  AliExpressDetailsSchema 
} = require('../../src/schemas/aliexpress.schema');

describe('AliExpress Schema Validation', () => {
  
  describe('AliExpressSearchSchema', () => {
    
    describe('Valid inputs', () => {
      it('should accept minimal valid search', () => {
        const input = {
          searchClean: 'Honda Civic brake pads'
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(true);
        expect(result.data).toMatchObject({
          searchClean: 'Honda Civic brake pads',
          country: 'US',
          page: 1
        });
      });

      it('should accept all optional parameters', () => {
        const input = {
          searchClean: 'Honda Civic 2018 brake pads',
          oemNumbers: ['45022-S9A-000', '45022-S9A-001'],
          country: 'uk',
          page: '3',
          make: 'Honda',
          model: 'Civic',
          year: '2018',
          engine: '2.0L',
          vin: 'JHMCM56557C000123'
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(true);
        expect(result.data).toMatchObject({
          searchClean: 'Honda Civic 2018 brake pads',
          oemNumbers: ['45022-S9A-000', '45022-S9A-001'],
          country: 'UK', // Should be normalized to uppercase
          page: 3, // Should be coerced to number
          make: 'Honda',
          model: 'Civic',
          year: 2018, // Should be coerced to number
          engine: '2.0L',
          vin: 'JHMCM56557C000123'
        });
      });

      it('should handle extended country codes for AliExpress', () => {
        const supportedCountries = ['US', 'UK', 'CA', 'DE', 'AU', 'FR', 'ES', 'IT', 'NL', 'RU'];
        
        supportedCountries.forEach(country => {
          const input = {
            searchClean: 'test search',
            country: country.toLowerCase()
          };

          const result = AliExpressSearchSchema.safeParse(input);
          expect(result.success).toBe(true);
          expect(result.data.country).toBe(country.toUpperCase());
        });
      });

      it('should handle optional vehicle fields when not provided', () => {
        const input = {
          searchClean: 'Honda Civic brake pads'
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(true);
        expect(result.data).toMatchObject({
          searchClean: 'Honda Civic brake pads',
          country: 'US',
          page: 1
          // Vehicle fields should not be present when not provided
        });
        // Ensure optional fields are not included when not provided
        expect(result.data).not.toHaveProperty('make');
        expect(result.data).not.toHaveProperty('model');
        expect(result.data).not.toHaveProperty('year');
        expect(result.data).not.toHaveProperty('engine');
        expect(result.data).not.toHaveProperty('vin');
      });
    });

    describe('Invalid inputs', () => {
      it('should reject missing searchClean', () => {
        const input = {};

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['searchClean'],
          message: 'Required'
        });
      });

      it('should reject searchClean too short', () => {
        const input = {
          searchClean: 'x'
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['searchClean'],
          message: 'Search query must be at least 2 characters'
        });
      });

      it('should reject searchClean too long', () => {
        const input = {
          searchClean: 'x'.repeat(201)
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['searchClean'],
          message: 'Search query must be less than 200 characters'
        });
      });

      it('should reject invalid OEM numbers', () => {
        const input = {
          searchClean: 'Honda brake pads',
          oemNumbers: ['123', 'INVALID@OEM#']
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues).toHaveLength(2);
      });

      it('should reject invalid country codes', () => {
        const input = {
          searchClean: 'Honda brake pads',
          country: 'XX'
        };

        const result = AliExpressSearchSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['country'],
          message: 'Country must be one of: US, UK, CA, DE, AU, FR, ES, IT, NL, RU'
        });
      });

      it('should reject invalid page values', () => {
        const invalidPages = [0, -1, 6, 'abc', 3.14];
        
        invalidPages.forEach(page => {
          const input = {
            searchClean: 'Honda brake pads',
            page
          };

          const result = AliExpressSearchSchema.safeParse(input);
          expect(result.success).toBe(false);
        });
      });

      it('should reject invalid year values', () => {
        const invalidYears = [1989, 2030, 'abc', 2023.5];
        
        invalidYears.forEach(year => {
          const input = {
            searchClean: 'Honda brake pads',
            year
          };

          const result = AliExpressSearchSchema.safeParse(input);
          expect(result.success).toBe(false);
        });
      });

      it('should reject invalid VIN format', () => {
        const invalidVins = [
          '12345', // Too short
          'JHMCM56557C000123456789', // Too long
          'JHMCM56557I000123', // Contains invalid character 'I'
          'JHMCM56557O000123', // Contains invalid character 'O'
          'JHMCM56557Q000123'  // Contains invalid character 'Q'
        ];

        invalidVins.forEach(vin => {
          const input = {
            searchClean: 'Honda brake pads',
            vin
          };

          const result = AliExpressSearchSchema.safeParse(input);
          expect(result.success).toBe(false);
        });
      });
    });
  });

  describe('AliExpressDetailsSchema', () => {
    
    describe('Valid inputs', () => {
      it('should accept valid itemId', () => {
        const input = {
          itemId: '1234567890'
        };

        const result = AliExpressDetailsSchema.safeParse(input);
        expect(result.success).toBe(true);
        expect(result.data).toMatchObject({
          itemId: '1234567890',
          country: 'US'
        });
      });

      it('should accept itemId with hyphens and underscores', () => {
        const input = {
          itemId: 'ALI-ITEM_123-456',
          country: 'de'
        };

        const result = AliExpressDetailsSchema.safeParse(input);
        expect(result.success).toBe(true);
        expect(result.data).toMatchObject({
          itemId: 'ALI-ITEM_123-456',
          country: 'DE'
        });
      });
    });

    describe('Invalid inputs', () => {
      it('should reject missing itemId', () => {
        const input = {};

        const result = AliExpressDetailsSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['itemId'],
          message: 'Required'
        });
      });

      it('should reject itemId too short', () => {
        const input = {
          itemId: '1234'
        };

        const result = AliExpressDetailsSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['itemId'],
          message: 'Item ID must be at least 5 characters'
        });
      });

      it('should reject itemId with invalid characters', () => {
        const input = {
          itemId: '12345@item!'
        };

        const result = AliExpressDetailsSchema.safeParse(input);
        expect(result.success).toBe(false);
        expect(result.error.issues[0]).toMatchObject({
          path: ['itemId'],
          message: 'Item ID must contain only alphanumeric characters, hyphens, and underscores'
        });
      });
    });
  });
});
