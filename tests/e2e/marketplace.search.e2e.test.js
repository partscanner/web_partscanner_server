/**
 * Marketplace Search E2E Tests
 * Tests for /api/{amazon|ebay|temu}/search endpoints with vetting flag behavior
 * 
 * @jest-environment node
 */

// Set required environment variables BEFORE importing any modules
process.env.MARKET_AMAZON_API_KEY = 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = 'test-ebay-key';  
process.env.MARKET_TEMU_API_KEY = 'test-temu-key';
process.env.OPENAI_API_KEY = 'test-openai-key';

// Enable all markets for testing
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

describe('Marketplace Search E2E - Flag Matrix', () => {
  const searchParams = {
    searchClean: 'Honda Civic brake pads',
    country: 'US',
    page: 1
  };

  const searchParamsWithVehicle = {
    ...searchParams,
    make: 'Honda',
    model: 'Civic', 
    year: 2018
  };

  const searchParamsWithVin = {
    ...searchParamsWithVehicle,
    vin: 'JH4DC5380PS123456'
  };

  // Test all three marketplace providers
  const providers = [
    { name: 'Amazon', endpoint: '/api/amazon/search' },
    { name: 'eBay', endpoint: '/api/ebay/search' },
    { name: 'Temu', endpoint: '/api/temu/search' }
  ];

  describe.each(providers)('$name Search Endpoint', ({ name, endpoint }) => {
    describe('Vetting Flag ON scenarios', () => {
      beforeEach(() => {
        process.env.OPENAI_ENABLED = 'true';
        process.env.OPENAI_VETTING_ENABLED = 'true';
        process.env.OPENAI_MODE = 'mock';
      });

      test('should return items with null vetting fields when no vehicle context', async () => {
        const response = await request(app)
          .get(endpoint)
          .query(searchParams)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        
        // When no vehicle context, vetting should not run
        response.body.forEach(item => {
          expect(item).toMatchObject({
            title: expect.any(String),
            priceValue: expect.anything(), // Can be number or null
            currency: expect.anything(), // Can be string or null  
            source: name.toLowerCase(),
            
            // Vetting fields should be null (no vehicle context)
            isMatch: null,
            confidence: null,
            matchedOEM: null
          });
        });
      });

      test('should return items with vetting fields when vehicle context provided', async () => {
        const response = await request(app)
          .get(endpoint)
          .query(searchParamsWithVehicle)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        
        // With vehicle context and flags ON, vetting should run
        response.body.forEach(item => {
          expect(item).toMatchObject({
            title: expect.any(String),
            priceValue: expect.anything(),
            currency: expect.anything(),
            source: name.toLowerCase(),
            
            // Vetting fields should be populated (boolean/number or null if no match)
            isMatch: expect.any(Boolean),
            confidence: expect.any(Number),
            matchedOEM: expect.anything() // String or null
          });

          // Confidence should be in valid range
          expect(item.confidence).toBeGreaterThanOrEqual(0);
          expect(item.confidence).toBeLessThanOrEqual(1);
        });
      });

      test('should maintain VIN privacy with vehicle context', async () => {
        const response = await request(app)
          .get(endpoint)
          .query(searchParamsWithVin)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        
        // Critical: VIN must never be exposed
        const responseString = JSON.stringify(response.body);
        expect(responseString).not.toContain('JH4DC5380PS123456');
        expect(responseString).not.toContain('vin');
        expect(responseString).not.toContain('VIN');

        // Verify vetting ran (vehicle context available)
        response.body.forEach(item => {
          expect(item.isMatch).toEqual(expect.any(Boolean));
          expect(item.confidence).toEqual(expect.any(Number));
        });
      });
    });

    describe('Vetting Flag OFF scenarios', () => {
      beforeEach(() => {
        process.env.OPENAI_ENABLED = 'false';
        process.env.OPENAI_VETTING_ENABLED = 'false';
        process.env.OPENAI_MODE = 'mock';
      });

      test('should return null vetting fields when OPENAI_ENABLED=false', async () => {
        const response = await request(app)
          .get(endpoint)
          .query(searchParamsWithVehicle)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        
        // Even with vehicle context, vetting should not run when disabled
        response.body.forEach(item => {
          expect(item).toMatchObject({
            title: expect.any(String),
            source: name.toLowerCase(),
            
            // Vetting fields should be null (disabled)
            isMatch: null,
            confidence: null, 
            matchedOEM: null
          });
        });
      });

      test('should return null vetting fields when OPENAI_VETTING_ENABLED=false', async () => {
        process.env.OPENAI_ENABLED = 'true'; // Master enabled
        process.env.OPENAI_VETTING_ENABLED = 'false'; // Vetting disabled

        const response = await request(app)
          .get(endpoint)
          .query(searchParamsWithVehicle)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        
        response.body.forEach(item => {
          expect(item.isMatch).toBeNull();
          expect(item.confidence).toBeNull();
          expect(item.matchedOEM).toBeNull();
        });
      });
    });

    describe('DTO consistency and validation', () => {
      beforeEach(() => {
        process.env.OPENAI_ENABLED = 'true';
        process.env.OPENAI_VETTING_ENABLED = 'true';
        process.env.OPENAI_MODE = 'mock';
      });

      test('should return consistent DTO structure', async () => {
        const response = await request(app)
          .get(endpoint)
          .query(searchParams)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        expect(response.body.length).toBeGreaterThan(0);

        // Check first item has all required fields
        const item = response.body[0];
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('priceValue');
        expect(item).toHaveProperty('currency');
        expect(item).toHaveProperty('image');
        expect(item).toHaveProperty('link');
        expect(item).toHaveProperty('source');
        expect(item).toHaveProperty('isMatch');
        expect(item).toHaveProperty('confidence');
        expect(item).toHaveProperty('matchedOEM');
        expect(item).toHaveProperty('priceDisplay');
        expect(item).toHaveProperty('sellerName');
        expect(item).toHaveProperty('sellerRating');
        expect(item).toHaveProperty('condition');
        expect(item).toHaveProperty('shippingCost');
        expect(item).toHaveProperty('deliveryEstimate');

        // Verify source is correct
        expect(item.source).toBe(name.toLowerCase());
      });

      test('should maintain stable ordering across requests', async () => {
        const [response1, response2] = await Promise.all([
          request(app).get(endpoint).query(searchParams),
          request(app).get(endpoint).query(searchParams)
        ]);

        expect(response1.status).toBe(200);
        expect(response2.status).toBe(200);

        // Results should be deterministic (same titles in same order)
        expect(response1.body.length).toBe(response2.body.length);
        
        for (let i = 0; i < response1.body.length; i++) {
          expect(response1.body[i].title).toBe(response2.body[i].title);
          expect(response1.body[i].source).toBe(response2.body[i].source);
        }
      });

      test('should validate required search parameters', async () => {
        // Missing searchClean should return 400
        await request(app)
          .get(endpoint)
          .query({ country: 'US', page: 1 })
          .expect(400);
      });

      test('should validate page parameter ranges', async () => {
        // Page too high should return 400
        await request(app)
          .get(endpoint)
          .query({ ...searchParams, page: 10 })
          .expect(400);

        // Page too low should return 400
        await request(app)
          .get(endpoint)
          .query({ ...searchParams, page: 0 })
          .expect(400);
      });

      test('should handle optional OEM numbers parameter', async () => {
        const paramsWithOem = {
          ...searchParamsWithVehicle,
          oemNumbers: ['45022-S9A-000', '45022-S9A-001']
        };

        const response = await request(app)
          .get(endpoint)
          .query(paramsWithOem)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        
        // Should process successfully with OEM numbers
        response.body.forEach(item => {
          expect(item).toHaveProperty('matchedOEM');
        });
      });
    });

    describe('Market enablement flags', () => {
      test('should return 503 when market disabled', async () => {
        const marketEnvKey = `MARKET_${name.toUpperCase()}_ENABLED`;
        process.env[marketEnvKey] = 'false';

        const response = await request(app)
          .get(endpoint)
          .query(searchParams)
          .expect(503);

        expect(response.body).toMatchObject({
          error: expect.any(String),
          code: expect.any(String)
        });

        // Restore for other tests
        process.env[marketEnvKey] = 'true';
      });
    });
  });

  describe('Cross-provider consistency', () => {
    beforeEach(() => {
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_VETTING_ENABLED = 'true';
      process.env.OPENAI_MODE = 'mock';
    });

    test('should return same DTO structure across all providers', async () => {
      const responses = await Promise.all(
        providers.map(provider => 
          request(app)
            .get(provider.endpoint)
            .query(searchParamsWithVehicle)
        )
      );

      responses.forEach((response, index) => {
        expect(response.status).toBe(200);
        expect(Array.isArray(response.body)).toBe(true);
        
        if (response.body.length > 0) {
          const item = response.body[0];
          const expectedKeys = [
            'title', 'priceValue', 'currency', 'image', 'link', 'source',
            'isMatch', 'confidence', 'matchedOEM', 'priceDisplay',
            'sellerName', 'sellerRating', 'condition', 'shippingCost', 'deliveryEstimate'
          ];
          
          expectedKeys.forEach(key => {
            expect(item).toHaveProperty(key);
          });
          
          // Verify correct source attribution
          expect(item.source).toBe(providers[index].name.toLowerCase());
        }
      });
    });

    test('should handle VIN privacy consistently across all providers', async () => {
      const responses = await Promise.all(
        providers.map(provider => 
          request(app)
            .get(provider.endpoint)
            .query(searchParamsWithVin)
        )
      );

      responses.forEach(response => {
        const responseString = JSON.stringify(response.body);
        expect(responseString).not.toContain('JH4DC5380PS123456');
        expect(responseString).not.toContain('vin');
        expect(responseString).not.toContain('VIN');
      });
    });
  });
});
