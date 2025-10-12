// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Extract Responses API End-to-End Tests
 * 
 * Verifies complete OEM extraction flow with OpenAI Responses API
 * @module tests/e2e/oem.extract.responsesapi.e2e.test
 */

const request = require('supertest');
const app = require('../../app');
const { resolveOEM } = require('../../src/managers/OpenAIManager');

describe('OEM Extract Responses API E2E', () => {
  beforeEach(() => {
    // Ensure we're testing against the actual implementation
    process.env.OPENAI_MODE = 'mock';
    process.env.OPENAI_MODEL = 'gpt-5';
    process.env.OPENAI_TIMEOUT_MS = '45000';
    process.env.OPENAI_MAX_OUTPUT_TOKENS = '500';
  });

  describe('POST /api/oem/extract', () => {
    it('should return valid OEM extraction response for known vehicle+query', async () => {
      const payload = {
        manufacturer: 'BMW',
        model: 'X5',
        year: 2020,
        userQuery: 'front brakes'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200);

      // Verify response shape matches controller DTO
      expect(response.body).toHaveProperty('partNumber');
      expect(response.body).toHaveProperty('cleanSearch');
      expect(response.body).toHaveProperty('translated');
      expect(response.body).toHaveProperty('confidence');

      // Verify data types
      expect(typeof response.body.partNumber === 'string' || response.body.partNumber === null).toBe(true);
      expect(typeof response.body.cleanSearch).toBe('string');
      expect(typeof response.body.translated).toBe('string');
      expect(typeof response.body.confidence).toBe('number');

      // Verify confidence is within valid range
      expect(response.body.confidence).toBeGreaterThanOrEqual(0);
      expect(response.body.confidence).toBeLessThanOrEqual(1);
    });

    it('should handle Hebrew queries with translation', async () => {
      const payload = {
        manufacturer: 'Toyota',
        model: 'Corolla',
        year: 2017,
        userQuery: 'מצתים' // Hebrew for spark plugs
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200);

      expect(response.body).toHaveProperty('translated');
      // In mock mode, should be empty (no fake translations)
      expect(response.body.translated).toBe('');
    });

    it('should handle requests with VIN', async () => {
      const payload = {
        manufacturer: 'BMW',
        model: 'X5',
        year: 2020,
        vin: 'WBAFR1C50BC123456',
        userQuery: 'brake discs'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200);

      // Should return valid response
      expect(response.body).toHaveProperty('partNumber');
      expect(response.body).toHaveProperty('cleanSearch');
      expect(response.body).toHaveProperty('confidence');

      // VIN should never appear in response
      const responseStr = JSON.stringify(response.body);
      expect(responseStr).not.toContain('WBAFR1C50BC123456');
    });

    it('should handle requests with evidence (future use)', async () => {
      // Test direct manager call with evidence
      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: 'WBAFR1C50BC123456'
        },
        userQuery: 'brake discs',
        evidenceJson: JSON.stringify({
          vinLookup: {
            parts: [{ oem: '34116798917', component: 'brake disc' }]
          }
        })
      };

      const result = await resolveOEM(payload);

      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');
      expect(result).toHaveProperty('translated');
      expect(result).toHaveProperty('confidence');
    });

    it('should validate required fields', async () => {
      // Missing userQuery
      const invalidPayload = {
        manufacturer: 'BMW',
        model: 'X5',
        year: 2020
      };

      await request(app)
        .post('/api/oem/extract')
        .send(invalidPayload)
        .expect(400);
    });

    it('should return consistent response structure across different inputs', async () => {
      const testCases = [
        {
          manufacturer: 'BMW',
          model: 'X3',
          year: 2019,
          userQuery: 'oil filter'
        },
        {
          manufacturer: 'Audi',
          model: 'A4',
          year: 2018,
          engine: '2.0T',
          userQuery: 'air filter'
        },
        {
          manufacturer: 'Mercedes',
          model: 'C-Class',
          year: 2021,
          vin: 'WDC0G4KB0MF123456',
          userQuery: 'spark plugs'
        }
      ];

      for (const payload of testCases) {
        const response = await request(app)
          .post('/api/oem/extract')
          .send(payload)
          .expect(200);

        // All should have same response structure
        expect(response.body).toEqual({
          partNumber: expect.any(Object), // string or null
          cleanSearch: expect.any(String),
          translated: expect.any(String),
          confidence: expect.any(Number)
        });

        // Confidence should be reasonable
        expect(response.body.confidence).toBeGreaterThanOrEqual(0);
        expect(response.body.confidence).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('Error Handling', () => {
    it('should handle malformed requests gracefully', async () => {
      const invalidPayload = {
        manufacturer: '',
        model: '',
        year: 'invalid',
        userQuery: ''
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(invalidPayload)
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle missing manufacturer gracefully', async () => {
      const payload = {
        model: 'X5',
        year: 2020,
        userQuery: 'brake discs'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200);

      // Should still return valid structure
      expect(response.body).toHaveProperty('partNumber');
      expect(response.body).toHaveProperty('cleanSearch');
    });
  });
});
