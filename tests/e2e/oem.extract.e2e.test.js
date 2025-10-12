// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Extract E2E Tests
 * Tests for /api/oem/extract endpoint with flag behavior and VIN privacy
 * 
 * @jest-environment node
 */

// Set required environment variables BEFORE importing any modules
process.env.MARKET_AMAZON_API_KEY = 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = 'test-ebay-key';  
process.env.MARKET_TEMU_API_KEY = 'test-temu-key';
process.env.OPENAI_API_KEY = 'test-openai-key';

const request = require('supertest');

// Store original env for cleanup
const originalEnv = { ...process.env };

afterAll(() => {
  // Restore original environment
  Object.keys(process.env).forEach(key => {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  });
  Object.assign(process.env, originalEnv);
});

// Import app after environment setup
const app = require('../../app');

describe('POST /api/oem/extract - E2E Flag Matrix', () => {
  const validPayload = {
    manufacturer: 'Honda',
    model: 'Civic',
    year: 2018,
    userQuery: 'brake pads OEM'
  };

  const validPayloadWithVin = {
    ...validPayload,
    vin: 'JH4DC5380PS123456'
  };

  describe('Flag ON scenarios', () => {
    beforeEach(() => {
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_MODE = 'mock';
      process.env.OPENAI_USE_WEB_SEARCH = 'true';
    });

    test('should extract OEM without VIN', async () => {
      const response = await request(app)
        .post('/api/oem/extract')
        .send(validPayload)
        .expect(200);

      // Verify DTO structure (partNumber is null in mock mode)
      expect(response.body).toMatchObject({
        partNumber: null, // Always null in mock mode
        cleanSearch: expect.stringContaining('Honda'),
        translated: expect.any(String),
        confidence: expect.any(Number)
      });

      // Verify confidence is reasonable
      expect(response.body.confidence).toBeGreaterThanOrEqual(0);
      expect(response.body.confidence).toBeLessThanOrEqual(1);

      // Verify no VIN in response
      expect(JSON.stringify(response.body)).not.toContain('JH4DC5380PS123456');
    });

    test('should extract OEM with VIN (privacy protected)', async () => {
      const response = await request(app)
        .post('/api/oem/extract')
        .send(validPayloadWithVin)
        .expect(200);

      // Verify DTO structure is same as without VIN (partNumber null in mock mode)
      expect(response.body).toMatchObject({
        partNumber: null, // Always null in mock mode
        cleanSearch: expect.stringContaining('Honda'),
        translated: expect.any(String),
        confidence: expect.any(Number)
      });

      // Critical: Verify VIN never exposed
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('JH4DC5380PS123456');
      expect(responseString).not.toContain('vin');
      expect(responseString).not.toContain('VIN');

      // Verify no additional fields that might leak VIN
      expect(response.body).not.toHaveProperty('vin');
      expect(response.body).not.toHaveProperty('vehicle');
    });

    test('should detect Hebrew and provide translation', async () => {
      const hebrewPayload = {
        manufacturer: 'הונדה', // Honda in Hebrew
        model: 'Civic',
        year: 2018,
        userQuery: 'רפידי בלמים' // Brake pads in Hebrew
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(hebrewPayload)
        .expect(200);

      expect(response.body.translated).toBeTruthy();
      expect(response.body.translated.length).toBeGreaterThan(0);
    });
  });

  describe('Flag OFF scenarios', () => {
    beforeEach(() => {
      process.env.OPENAI_ENABLED = 'false';
      process.env.OPENAI_MODE = 'mock';
    });

    test('should handle OPENAI_ENABLED=false gracefully', async () => {
      const response = await request(app)
        .post('/api/oem/extract')
        .send(validPayload)
        .expect(200);

      // Should still return valid DTO structure
      expect(response.body).toMatchObject({
        partNumber: null, // Expected to be null when disabled
        cleanSearch: expect.stringContaining('Honda'),
        translated: expect.any(String),
        confidence: 0.00 // Expected to be 0 when disabled
      });
    });

    test('should handle disabled flags with VIN privacy maintained', async () => {
      const response = await request(app)
        .post('/api/oem/extract')  
        .send(validPayloadWithVin)
        .expect(200);

      // VIN privacy must be maintained even when flags are off
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('JH4DC5380PS123456');
    });
  });

  describe('Input validation', () => {
    test('should validate required fields', async () => {
      const invalidPayload = {
        manufacturer: '',
        model: 'Civic',
        year: 2018,
        userQuery: 'brake pads'
      };

      await request(app)
        .post('/api/oem/extract')
        .send(invalidPayload)
        .expect(400);
    });

    test('should validate VIN format', async () => {
      const invalidVinPayload = {
        ...validPayload,
        vin: 'INVALID-VIN-FORMAT'
      };

      await request(app)
        .post('/api/oem/extract')
        .send(invalidVinPayload)
        .expect(400);
    });

    test('should validate year range', async () => {
      const invalidYearPayload = {
        ...validPayload,
        year: 1800 // Too old
      };

      await request(app)
        .post('/api/oem/extract')
        .send(invalidYearPayload)
        .expect(400);
    });
  });

  describe('Error handling', () => {
    test('should handle malformed JSON', async () => {
      await request(app)
        .post('/api/oem/extract')
        .set('Content-Type', 'application/json')
        .send('{ invalid json')
        .expect(400);
    });

    test('should handle missing content type', async () => {
      await request(app)
        .post('/api/oem/extract')
        .send('not-json')
        .expect(400);
    });
  });

  describe('Response consistency', () => {
    test('should return consistent DTO shape across multiple requests', async () => {
      const responses = await Promise.all([
        request(app).post('/api/oem/extract').send(validPayload),
        request(app).post('/api/oem/extract').send(validPayloadWithVin),
        request(app).post('/api/oem/extract').send({ ...validPayload, engine: '2.0L' })
      ]);

      responses.forEach(response => {
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
          partNumber: null, // Always null in mock mode
          cleanSearch: expect.any(String),
          translated: expect.any(String),
          confidence: expect.any(Number)
        });
      });

      // Verify all responses have exactly the same structure
      const keys = Object.keys(responses[0].body).sort();
      responses.forEach(response => {
        expect(Object.keys(response.body).sort()).toEqual(keys);
      });
    });
  });
});
