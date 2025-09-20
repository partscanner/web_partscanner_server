/**
 * GOV Validation Schema Test Suite
 * 
 * Purpose: Input validation correctness using Zod schemas
 * Scope: schemas/gov.schema.js - GovVehicleSchema
 */

const { GovVehicleSchema } = require('../../src/schemas/gov.schema');

describe('GOV Validation Schemas', () => {
  describe('GovVehicleSchema', () => {
    describe('Valid inputs', () => {
      test('should accept valid 7-digit license number', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '1234567' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '1234567' });
      });

      test('should accept valid 8-digit license number', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '12345678' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '12345678' });
      });

      test('should trim whitespace from license number', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '  1234567  ' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '1234567' });
      });

      test('should accept minimum length (7 digits)', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '1000000' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '1000000' });
      });

      test('should accept maximum length (8 digits)', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '99999999' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '99999999' });
      });
    });

    describe('Invalid inputs', () => {
      test('should reject license number with letters', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: 'ABC1234' });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'invalid_string',
            message: 'Car number must contain only digits (7-8 characters)',
            path: ['carNumber']
          })
        );
      });

      test('should reject license number with special characters', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '123-4567' });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'invalid_string',
            message: 'Car number must contain only digits (7-8 characters)',
            path: ['carNumber']
          })
        );
      });

      test('should reject license number with spaces', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '123 4567' });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'invalid_string',
            message: 'Car number must contain only digits (7-8 characters)',
            path: ['carNumber']
          })
        );
      });

      test('should reject license number too short (6 digits)', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '123456' });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'too_small',
            message: 'Car number must be at least 7 digits',
            path: ['carNumber']
          })
        );
      });

      test('should reject license number too long (9 digits)', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '123456789' });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'too_big',
            message: 'Car number must be at most 8 digits',
            path: ['carNumber']
          })
        );
      });

      test('should reject empty string', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '' });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'too_small',
            message: 'Car number must be at least 7 digits',
            path: ['carNumber']
          })
        );
      });

      test('should reject undefined carNumber', () => {
        // Act
        const result = GovVehicleSchema.safeParse({});

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'invalid_type',
            message: 'Required',
            path: ['carNumber']
          })
        );
      });

      test('should reject null carNumber', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: null });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'invalid_type',
            expected: 'string',
            received: 'null',
            path: ['carNumber']
          })
        );
      });

      test('should reject non-string carNumber', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: 1234567 });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'invalid_type',
            expected: 'string',
            received: 'number',
            path: ['carNumber']
          })
        );
      });
    });

    describe('Edge cases and data normalization', () => {
      test('should handle leading zeros correctly', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '0001234' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '0001234' });
      });

      test('should handle all zeros', () => {
        // Act
        const result = GovVehicleSchema.safeParse({ carNumber: '0000000' });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({ carNumber: '0000000' });
      });

      test('should handle maximum numeric value in range', () => {
        // Act - Test both 7 and 8 digit maximum values
        const result7 = GovVehicleSchema.safeParse({ carNumber: '9999999' });
        const result8 = GovVehicleSchema.safeParse({ carNumber: '99999999' });

        // Assert
        expect(result7.success).toBe(true);
        expect(result7.data).toEqual({ carNumber: '9999999' });
        
        expect(result8.success).toBe(true);
        expect(result8.data).toEqual({ carNumber: '99999999' });
      });

      test('should reject mixed alphanumeric patterns', () => {
        const invalidPatterns = [
          '123ABC4',
          'A1234567',
          '1234567A',
          '123A567',
          '1A23456'
        ];

        invalidPatterns.forEach(pattern => {
          const result = GovVehicleSchema.safeParse({ carNumber: pattern });
          
          expect(result.success).toBe(false);
          expect(result.error.errors).toContainEqual(
            expect.objectContaining({
              message: 'Car number must contain only digits (7-8 characters)',
              path: ['carNumber']
            })
          );
        });
      });

      test('should reject various whitespace and special character combinations', () => {
        const invalidFormats = [
          '123 4567',    // space in middle
          '123-4567',    // dash
          '123_4567',    // underscore
          '123.4567',    // period
          '123/4567',    // slash
          '123\\4567',   // backslash
          '123+4567',    // plus
          '(1234567)',   // parentheses
          '[1234567]',   // brackets
          '{1234567}',   // braces
        ];

        invalidFormats.forEach(format => {
          const result = GovVehicleSchema.safeParse({ carNumber: format });
          
          expect(result.success).toBe(false);
          expect(result.error.errors).toContainEqual(
            expect.objectContaining({
              message: 'Car number must contain only digits (7-8 characters)',
              path: ['carNumber']
            })
          );
        });
      });
    });

    describe('Security considerations', () => {
      test('should handle potential injection attempts', () => {
        const maliciousInputs = [
          "'; DROP TABLE vehicles; --",
          "<script>alert('xss')</script>",
          "../../../etc/passwd",
          "${process.env.SECRET}",
          "{{constructor.constructor('return process')()}}"
        ];

        maliciousInputs.forEach(input => {
          const result = GovVehicleSchema.safeParse({ carNumber: input });
          
          // All should fail validation due to non-numeric characters
          expect(result.success).toBe(false);
          expect(result.error.errors).toContainEqual(
            expect.objectContaining({
              message: 'Car number must contain only digits (7-8 characters)',
              path: ['carNumber']
            })
          );
        });
      });

      test('should prevent excessively long inputs', () => {
        // Act - Test very long string (potential DoS)
        const veryLongInput = '1'.repeat(1000);
        const result = GovVehicleSchema.safeParse({ carNumber: veryLongInput });

        // Assert - Should fail due to length constraint
        expect(result.success).toBe(false);
        expect(result.error.errors).toContainEqual(
          expect.objectContaining({
            code: 'too_big',
            message: 'Car number must be at most 8 digits',
            path: ['carNumber']
          })
        );
      });
    });

    describe('Israeli license number format compliance', () => {
      test('should accept realistic Israeli license numbers', () => {
        const realisticNumbers = [
          '1234567',   // Old format
          '12345678',  // New format
          '9876543',   // Old format
          '98765432',  // New format
          '1000000',   // Edge case minimum
          '99999999'   // Edge case maximum
        ];

        realisticNumbers.forEach(number => {
          const result = GovVehicleSchema.safeParse({ carNumber: number });
          
          expect(result.success).toBe(true);
          expect(result.data).toEqual({ carNumber: number });
        });
      });
    });
  });
});
