// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Manager - Stage 1 (resolveOEM) Stub Tests
 * Tests deterministic behavior in mock/disabled modes
 * 
 * @jest-environment node
 */

const { resolveOEM } = require('../../src/managers/OpenAIManager');

describe('OpenAIManager.resolveOEM - Phase 2 Stubs', () => {
  let originalEnv;
  
  beforeAll(() => {
    // Preserve original environment
    originalEnv = { ...process.env };
  });

  afterAll(() => {
    // Restore original environment
    process.env = originalEnv;
  });

  beforeEach(() => {
    // Reset to mock mode for each test
    process.env.OPENAI_MODE = 'mock';
    process.env.OPENAI_ENABLED = 'true';
  });

  describe('OPENAI_ENABLED=false (fallback mode)', () => {
    beforeEach(() => {
      process.env.OPENAI_ENABLED = 'false';
    });

    test('should return deterministic fallback DTO', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const result = await resolveOEM(payload);

      expect(result).toEqual({
        partNumber: null,
        cleanSearch: 'Honda Civic 2018 OEM genuine',
        translated: '',
        confidence: 0.00
      });
    });

    test('should handle missing vehicle data gracefully', async () => {
      const payload = {
        vehicle: {},
        userQuery: 'oil filter'
      };

      const result = await resolveOEM(payload);

      expect(result).toEqual({
        partNumber: null,
        cleanSearch: 'unknown unknown unknown OEM genuine',
        translated: '',
        confidence: 0.00
      });
    });
  });

  describe('OPENAI_MODE=mock (mock responses)', () => {
    beforeEach(() => {
      process.env.OPENAI_MODE = 'mock';
      process.env.OPENAI_ENABLED = 'true';
    });

    test('should return schema-valid object without VIN', async () => {
      const payload = {
        vehicle: { make: 'Toyota', model: 'Camry', year: 2020 },
        userQuery: 'air filter'
      };

      const result = await resolveOEM(payload);

      // Schema validation
      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');
      expect(result).toHaveProperty('translated');
      expect(result).toHaveProperty('confidence');
      
      expect(typeof result.cleanSearch).toBe('string');
      expect(result.cleanSearch.length).toBeGreaterThan(3);
      expect(typeof result.confidence).toBe('number');
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);

      // Mock behavior: conservative OEM (null)
      expect(result.partNumber).toBe(null);
      
      // Vehicle context included
      expect(result.cleanSearch).toContain('Toyota');
      expect(result.cleanSearch).toContain('Camry');
      expect(result.cleanSearch).toContain('2020');
    });

    test('should never expose raw VIN in output', async () => {
      const sensitiveVin = '1HGBH41JXMN109186';
      
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Accord', 
          year: 2021, 
          vin: sensitiveVin 
        },
        userQuery: 'transmission filter'
      };

      const result = await resolveOEM(payload);

      // Ensure VIN is never exposed in any output field
      const resultJson = JSON.stringify(result);
      expect(resultJson).not.toContain(sensitiveVin);
      expect(result.partNumber).not.toContain(sensitiveVin);
      expect(result.cleanSearch).not.toContain(sensitiveVin);
      expect(result.translated).not.toContain(sensitiveVin);
      
      // Should have higher confidence with VIN available
      expect(result.confidence).toBeGreaterThan(0.5);
    });

    test('should handle Hebrew text detection', async () => {
      const payload = {
        vehicle: { make: 'Kia', model: 'Sportage', year: 2019 },
        userQuery: 'בלמים קדמיים brake pads'
      };

      const result = await resolveOEM(payload);

      // Should detect Hebrew and include translation
      expect(result.translated).toBeTruthy();
      expect(result.translated.length).toBeGreaterThan(0);
    });
  });

  describe('Error handling', () => {
    test('should handle missing userQuery', async () => {
      const payload = {
        vehicle: { make: 'Ford', model: 'Focus', year: 2017 }
        // Missing userQuery
      };

      // Should not throw - handle gracefully
      await expect(resolveOEM(payload)).resolves.toBeDefined();
    });

    test('should handle malformed vehicle object', async () => {
      const payload = {
        vehicle: null,
        userQuery: 'spark plugs'
      };

      // Should not throw - handle gracefully
      await expect(resolveOEM(payload)).resolves.toBeDefined();
    });
  });
});
