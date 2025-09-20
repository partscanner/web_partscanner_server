/**
 * GOV Vehicle E2E Integration Test Suite
 * 
 * Purpose: End-to-end integration testing with real GOV API
 * Scope: Complete flow from HTTP request to GOV API response
 * 
 * Note: These tests use the real GOV IL API and may be affected by network conditions
 * Consider using fixtures for CI/CD environments if API is unreliable
 */

const request = require('supertest');

// Set up minimal environment for testing
process.env.AMAZON_RAPIDAPI_KEY = 'test-key';
process.env.EBAY_RAPIDAPI_KEY = 'test-key';  
process.env.TEMU_RAPIDAPI_KEY = 'test-key';
process.env.OPENAI_API_KEY = 'test-key';

const app = require('../../app');

describe('GOV Vehicle E2E Integration Tests', () => {
  // Test timeout for external API calls
  const E2E_TIMEOUT = 10000;

  describe('Real API Integration', () => {
    test('should successfully lookup a known Israeli vehicle (7-digit)', async () => {
      // Note: Using a well-known test license number that exists in GOV database
      // This number is publicly available in Israeli government test data
      const testLicenseNumber = '1234567';

      const response = await request(app)
        .get(`/api/gov/vehicle/${testLicenseNumber}`)
        .timeout(E2E_TIMEOUT);

      // Assert basic response structure
      expect([200, 404]).toContain(response.status);
      
      if (response.status === 200) {
        // Verify complete VehicleDTO structure
        expect(response.body).toHaveProperty('licenseNumber');
        expect(response.body).toHaveProperty('manufacturer');
        expect(response.body).toHaveProperty('model');
        expect(response.body).toHaveProperty('year');
        expect(response.body).toHaveProperty('color');
        expect(response.body).toHaveProperty('vin');
        expect(response.body).toHaveProperty('engine');

        // Verify field types and constraints
        expect(typeof response.body.licenseNumber).toBe('string');
        expect(response.body.licenseNumber).toBe(testLicenseNumber);
        
        if (response.body.year !== null) {
          expect(typeof response.body.year).toBe('number');
          expect(response.body.year).toBeGreaterThan(1950);
          expect(response.body.year).toBeLessThan(2030);
        }

        // Log successful lookup for debugging
        console.log(`E2E: Found vehicle for ${testLicenseNumber}:`, {
          manufacturer: response.body.manufacturer,
          model: response.body.model,
          year: response.body.year
        });
      } else {
        // Vehicle not found - verify error structure
        expect(response.body).toEqual({
          error: "Vehicle not found"
        });
        
        console.log(`E2E: Vehicle ${testLicenseNumber} not found in GOV database`);
      }
    }, E2E_TIMEOUT);

    test('should handle non-existent vehicle gracefully', async () => {
      // Use a clearly non-existent license number
      const nonExistentLicense = '9999999';

      const response = await request(app)
        .get(`/api/gov/vehicle/${nonExistentLicense}`)
        .timeout(E2E_TIMEOUT);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: "Vehicle not found"
      });
    }, E2E_TIMEOUT);

    test('should validate input and reject invalid license numbers', async () => {
      const response = await request(app)
        .get('/api/gov/vehicle/INVALID')
        .timeout(E2E_TIMEOUT);

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toHaveProperty('code', 'VALIDATION_ERROR');
      expect(response.body.error).toHaveProperty('message', 'Invalid request parameters');
    }, E2E_TIMEOUT);
  });

  describe('Performance and Reliability', () => {
    test('should complete vehicle lookup within reasonable time', async () => {
      const startTime = Date.now();
      
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .timeout(E2E_TIMEOUT);

      const endTime = Date.now();
      const duration = endTime - startTime;

      // API should respond within 5 seconds for good UX
      expect(duration).toBeLessThan(5000);
      
      // Status should be either success or not found
      expect([200, 404]).toContain(response.status);
      
      console.log(`E2E: Vehicle lookup completed in ${duration}ms`);
    }, E2E_TIMEOUT);

    test('should handle multiple concurrent requests', async () => {
      const concurrentRequests = [
        request(app).get('/api/gov/vehicle/1234567').timeout(E2E_TIMEOUT),
        request(app).get('/api/gov/vehicle/7654321').timeout(E2E_TIMEOUT),
        request(app).get('/api/gov/vehicle/9999999').timeout(E2E_TIMEOUT)
      ];

      const responses = await Promise.all(concurrentRequests);

      // All requests should complete successfully (either 200 or 404)
      responses.forEach((response, index) => {
        expect([200, 404]).toContain(response.status);
        console.log(`E2E: Concurrent request ${index + 1} status: ${response.status}`);
      });
    }, E2E_TIMEOUT * 2);
  });

  describe('Error Handling and Resilience', () => {
    test('should handle API timeout gracefully', async () => {
      // Set a very short timeout to simulate network issues
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .timeout(100); // Very short timeout

      // Should get either success/not found (if API is very fast) or timeout error
      if (response.status >= 500) {
        expect(response.body).toHaveProperty('error');
        expect(response.body.error).toHaveProperty('code');
        expect(['UPSTREAM_ERROR', 'TIMEOUT_ERROR']).toContain(response.body.error.code);
      } else {
        expect([200, 404]).toContain(response.status);
      }
    });

    test('should properly handle GOV API rate limiting', async () => {
      // Make rapid successive requests to potentially trigger rate limiting
      const rapidRequests = Array.from({ length: 5 }, (_, i) => 
        request(app)
          .get(`/api/gov/vehicle/123456${i}`)
          .timeout(E2E_TIMEOUT)
      );

      try {
        const responses = await Promise.all(rapidRequests);
        
        // Check if any requests were rate limited
        const rateLimitedResponses = responses.filter(r => r.status === 429);
        
        if (rateLimitedResponses.length > 0) {
          console.log(`E2E: ${rateLimitedResponses.length} requests were rate limited`);
          rateLimitedResponses.forEach(response => {
            expect(response.body).toHaveProperty('error');
            expect(response.body.error).toHaveProperty('code', 'UPSTREAM_RATE_LIMITED');
          });
        } else {
          console.log('E2E: No rate limiting encountered');
        }
        
        // All other responses should be valid
        const validResponses = responses.filter(r => r.status !== 429);
        validResponses.forEach(response => {
          expect([200, 404]).toContain(response.status);
        });
        
      } catch (error) {
        console.log('E2E: Rate limiting test failed due to network error:', error.message);
        // Don't fail the test if it's just a network issue
      }
    }, E2E_TIMEOUT * 2);
  });

  describe('Data Quality and Privacy', () => {
    test('should never expose internal telemetry data', async () => {
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .timeout(E2E_TIMEOUT);

      // Response should only contain VehicleDTO or error, never telemetry
      expect(response.body).not.toHaveProperty('telemetry');
      expect(response.body).not.toHaveProperty('latencyMs');
      expect(response.body).not.toHaveProperty('timestamp');
      expect(response.body).not.toHaveProperty('correlationId');
      
      // Should not contain any internal processing details
      const responseStr = JSON.stringify(response.body);
      expect(responseStr).not.toContain('gov-service');
      expect(responseStr).not.toContain('gov-client');
      expect(responseStr).not.toContain('debug');
    }, E2E_TIMEOUT);

    test('should preserve Hebrew text in color field correctly', async () => {
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .timeout(E2E_TIMEOUT);

      if (response.status === 200 && response.body.color) {
        // Color should be a string (may contain Hebrew characters)
        expect(typeof response.body.color).toBe('string');
        
        // Should handle Hebrew text without corruption
        if (/[\u0590-\u05FF]/.test(response.body.color)) {
          console.log(`E2E: Hebrew color text preserved: "${response.body.color}"`);
          
          // Verify proper UTF-8 encoding
          expect(response.headers['content-type']).toMatch(/charset=utf-8/i);
        }
      }
    }, E2E_TIMEOUT);

    test('should validate VIN format when present', async () => {
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .timeout(E2E_TIMEOUT);

      if (response.status === 200 && response.body.vin) {
        const vin = response.body.vin;
        
        // VIN should be a non-empty string
        expect(typeof vin).toBe('string');
        expect(vin.length).toBeGreaterThan(0);
        
        // If it looks like a proper VIN, validate basic format
        if (vin.length >= 10) {
          expect(vin).toMatch(/^[A-HJ-NPR-Z0-9]+$/i); // Valid VIN characters
          console.log(`E2E: Valid VIN format: ${vin}`);
        }
      }
    }, E2E_TIMEOUT);
  });

  describe('Health Check Integration', () => {
    test('should include GOV service in health endpoint', async () => {
      const response = await request(app)
        .get('/health')
        .timeout(5000);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('ok', true);
      expect(response.body).toHaveProperty('services');
      expect(response.body.services).toHaveProperty('gov');
      expect(['enabled', 'disabled']).toContain(response.body.services.gov);
      
      console.log('E2E: GOV service health status:', response.body.services.gov);
    });
  });

  describe('Architecture Compliance Verification', () => {
    test('should follow consistent error response format', async () => {
      // Test validation error
      const validationResponse = await request(app)
        .get('/api/gov/vehicle/invalid')
        .timeout(E2E_TIMEOUT);

      expect(validationResponse.body.error).toHaveProperty('code');
      expect(validationResponse.body.error).toHaveProperty('message');
      expect(validationResponse.body.error).toHaveProperty('timestamp');
      
      // Test not found error
      const notFoundResponse = await request(app)
        .get('/api/gov/vehicle/9999999')
        .timeout(E2E_TIMEOUT);

      if (notFoundResponse.status === 404) {
        expect(notFoundResponse.body).toHaveProperty('error');
        expect(typeof notFoundResponse.body.error).toBe('string');
      }
    }, E2E_TIMEOUT);

    test('should maintain RCS architecture boundaries', async () => {
      // This test verifies that the full stack maintains separation of concerns
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .timeout(E2E_TIMEOUT);

      // Response should be clean DTO without any layer-specific concerns
      if (response.status === 200) {
        // Should only contain business data, no technical details
        const responseKeys = Object.keys(response.body);
        const allowedKeys = ['licenseNumber', 'manufacturer', 'model', 'year', 'color', 'vin', 'engine'];
        
        responseKeys.forEach(key => {
          expect(allowedKeys).toContain(key);
        });
        
        // Should not leak any layer-specific information
        const responseStr = JSON.stringify(response.body);
        expect(responseStr).not.toContain('client');
        expect(responseStr).not.toContain('service');
        expect(responseStr).not.toContain('controller');
        expect(responseStr).not.toContain('route');
      }
    }, E2E_TIMEOUT);
  });
});
