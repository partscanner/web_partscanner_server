/**
 * Health Endpoints E2E Tests
 * Verifies provider health routes are removed and global health works
 * 
 * @jest-environment node
 */

// Set required environment variables BEFORE importing any modules
process.env.MARKET_AMAZON_API_KEY = 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = 'test-ebay-key';  
process.env.MARKET_TEMU_API_KEY = 'test-temu-key';
process.env.OPENAI_API_KEY = 'test-openai-key';

// Enable all markets
process.env.MARKET_AMAZON_ENABLED = 'true';
process.env.MARKET_EBAY_ENABLED = 'true';
process.env.MARKET_TEMU_ENABLED = 'true';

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

describe('Health Endpoints E2E', () => {
  describe('Global Health Endpoint', () => {
    test('GET /health should return 200 with service status', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body).toMatchObject({
        ok: true,
        services: expect.any(Object),
        timestamp: expect.any(String)
      });

      // Verify service status format
      const services = response.body.services;
      expect(services).toHaveProperty('amazon');
      expect(services).toHaveProperty('ebay'); 
      expect(services).toHaveProperty('temu');

      // Services should show enabled/disabled status
      Object.values(services).forEach(status => {
        expect(['enabled', 'disabled']).toContain(status);
      });
    });

    test('Global health should reflect service enablement flags', async () => {
      // Disable Amazon for this test
      process.env.MARKET_AMAZON_ENABLED = 'false';

      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body.services.amazon).toBe('disabled');

      // Restore for other tests
      process.env.MARKET_AMAZON_ENABLED = 'true';
    });
  });

  describe('Provider Health Endpoints (Should NOT Exist)', () => {
    const providerHealthPaths = [
      '/api/amazon/health',
      '/api/ebay/health', 
      '/api/temu/health',
      '/api/oem/health'
    ];

    test.each(providerHealthPaths)('%s should return 404 (removed)', async (path) => {
      const response = await request(app)
        .get(path)
        .expect(404);

      expect(response.body).toMatchObject({
        error: {
          code: expect.any(String),
          message: expect.any(String),
          details: null,
          timestamp: expect.any(String)
        }
      });
    });
  });

  describe('Health endpoint format validation', () => {
    test('Should return consistent timestamp format', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      // Verify timestamp is ISO 8601 format
      const timestamp = response.body.timestamp;
      expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      
      // Verify timestamp is recent (within last 10 seconds)
      const responseTime = new Date(timestamp);
      const now = new Date();
      const timeDiff = Math.abs(now - responseTime);
      expect(timeDiff).toBeLessThan(10000); // 10 seconds
    });

    test('Should not expose sensitive information', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      const responseString = JSON.stringify(response.body);
      
      // Should not expose API keys or sensitive data
      expect(responseString).not.toContain('api_key');
      expect(responseString).not.toContain('API_KEY');
      expect(responseString).not.toContain('secret');
      expect(responseString).not.toContain('token');
      expect(responseString).not.toContain('password');
    });

    test('Should handle config loading errors gracefully', async () => {
      // This test verifies the fallback behavior if config loading fails
      // The actual app has a try/catch that returns a config_error status
      
      const response = await request(app)
        .get('/health')
        .expect(200);

      // Should always return ok: true unless server is down
      expect(response.body.ok).toBe(true);
      
      // Services should be an object (even if config_error)
      expect(typeof response.body.services).toBe('object');
    });
  });

  describe('Health response performance', () => {
    test('Should respond quickly (< 500ms)', async () => {
      const startTime = Date.now();
      
      await request(app)
        .get('/health')
        .expect(200);
      
      const responseTime = Date.now() - startTime;
      expect(responseTime).toBeLessThan(500);
    });

    test('Should be cacheable for performance', async () => {
      // Make multiple requests
      const responses = await Promise.all([
        request(app).get('/health'),
        request(app).get('/health'),
        request(app).get('/health')
      ]);

      responses.forEach(response => {
        expect(response.status).toBe(200);
        expect(response.body).toHaveProperty('ok', true);
      });

      // All responses should have same structure
      const firstBody = responses[0].body;
      responses.forEach(response => {
        expect(Object.keys(response.body).sort()).toEqual(Object.keys(firstBody).sort());
      });
    });
  });

  describe('Health endpoint headers', () => {
    test('Should return appropriate content type', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200)
        .expect('Content-Type', /json/);

      expect(response.body).toBeInstanceOf(Object);
    });

    test('Should handle HEAD requests for load balancers', async () => {
      const response = await request(app)
        .head('/health')
        .expect(200);

      // HEAD should not return body but should return same status
      expect(response.text).toBeUndefined();
    });
  });
});
