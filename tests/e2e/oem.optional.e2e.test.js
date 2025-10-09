// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Optional Feature E2E Tests
 * Tests for OEM_REQUIRED flag behavior across OEM extract and marketplace search endpoints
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

describe('OEM Optional Feature E2E Tests', () => {
  describe('OEM Extract with OEM_REQUIRED=false', () => {
    beforeEach(() => {
      // Set OEM as optional
      process.env.OEM_REQUIRED = 'false';
      process.env.OPENAI_MODE = 'mock'; // Use mock mode for consistent testing
    });

    afterEach(() => {
      // Clean up environment
      delete process.env.OEM_REQUIRED;
      delete process.env.OPENAI_MODE;
    });

    test('should return valid cleanSearch when OEM extraction fails', async () => {
      const payload = {
        manufacturer: 'Honda',
        model: 'Civic',
        year: 2020,
        userQuery: 'brake pads for front wheels'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200);

      // Validate response structure
      expect(response.body).toHaveProperty('partNumber');
      expect(response.body).toHaveProperty('cleanSearch');
      expect(response.body).toHaveProperty('translated');
      expect(response.body).toHaveProperty('confidence');

      // Even if partNumber is null, cleanSearch should be valid
      expect(response.body.cleanSearch).toBeTruthy();
      expect(typeof response.body.cleanSearch).toBe('string');
      expect(response.body.cleanSearch.length).toBeGreaterThan(2);
      
      // cleanSearch should contain meaningful terms
      const cleanSearch = response.body.cleanSearch.toLowerCase();
      expect(
        cleanSearch.includes('honda') || 
        cleanSearch.includes('civic') || 
        cleanSearch.includes('brake')
      ).toBeTruthy();
    });

    test('should handle timeout/error gracefully with fallback cleanSearch', async () => {
      // Force an error scenario by using invalid configuration
      process.env.OPENAI_MODE = 'live'; // This might cause timeout in test environment
      process.env.OPENAI_API_KEY = 'invalid-key';

      const payload = {
        manufacturer: 'Toyota',
        model: 'Camry',
        year: 2019,
        userQuery: 'oil filter replacement'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200); // Should still succeed with fallback

      expect(response.body.partNumber).toBeNull();
      expect(response.body.cleanSearch).toBeTruthy();
      expect(response.body.confidence).toBe(0.0);
      
      // Fallback cleanSearch should contain vehicle info and query terms
      const cleanSearch = response.body.cleanSearch.toLowerCase();
      expect(
        cleanSearch.includes('toyota') || 
        cleanSearch.includes('camry') || 
        cleanSearch.includes('oil') ||
        cleanSearch.includes('filter')
      ).toBeTruthy();
    });
  });

  describe('Marketplace Search without OEM numbers', () => {
    beforeEach(() => {
      process.env.OEM_REQUIRED = 'false';
      process.env.OPENAI_MODE = 'mock';
    });

    afterEach(() => {
      delete process.env.OEM_REQUIRED;
      delete process.env.OPENAI_MODE;
    });

    test('Amazon search should return items with null vetting fields when no OEM', async () => {
      const response = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: 'Honda Civic 2020 brake pads genuine parts',
          // No oemNumbers provided
          make: 'Honda',
          model: 'Civic',
          year: 2020
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBeTruthy();
      
      if (response.body.length > 0) {
        const item = response.body[0];
        
        // Vetting fields should be null when no OEM numbers provided
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
        
        // But core item fields should exist
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('price');
        expect(item).toHaveProperty('url');
      }
    });

    test('eBay search should return items with null vetting fields when no OEM', async () => {
      const response = await request(app)
        .get('/api/ebay/search')
        .query({
          searchClean: 'Toyota Camry 2019 oil filter genuine parts',
          make: 'Toyota',
          model: 'Camry',
          year: 2019
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBeTruthy();
      
      if (response.body.length > 0) {
        const item = response.body[0];
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
      }
    });

    test('Temu search should return items with null vetting fields when no OEM', async () => {
      const response = await request(app)
        .get('/api/temu/search')
        .query({
          searchClean: 'Ford Focus 2018 spark plugs genuine parts',
          make: 'Ford',
          model: 'Focus', 
          year: 2018
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBeTruthy();
      
      if (response.body.length > 0) {
        const item = response.body[0];
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
      }
    });
  });

  describe('OEM_REQUIRED=true (strict mode)', () => {
    beforeEach(() => {
      process.env.OEM_REQUIRED = 'true';
      process.env.OPENAI_MODE = 'mock';
    });

    afterEach(() => {
      delete process.env.OEM_REQUIRED;
      delete process.env.OPENAI_MODE;
    });

    test('should maintain existing strict behavior', async () => {
      const payload = {
        manufacturer: 'BMW',
        model: 'X5',
        year: 2021,
        userQuery: 'air filter'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payload)
        .expect(200);

      // In strict mode, behavior should be unchanged
      expect(response.body).toHaveProperty('partNumber');
      expect(response.body).toHaveProperty('cleanSearch');
      expect(response.body).toHaveProperty('confidence');
    });
  });

  describe('Full Integration Flow: OEM Extract → Marketplace Search', () => {
    beforeEach(() => {
      process.env.OEM_REQUIRED = 'false';
      process.env.OPENAI_MODE = 'mock';
    });

    afterEach(() => {
      delete process.env.OEM_REQUIRED;
      delete process.env.OPENAI_MODE;
    });

    test('should allow complete flow even when OEM extraction returns no partNumber', async () => {
      // Step 1: Extract OEM (might return null partNumber)
      const oemResponse = await request(app)
        .post('/api/oem/extract')
        .send({
          manufacturer: 'Mazda',
          model: 'CX-5',
          year: 2020,
          userQuery: 'cabin air filter'
        })
        .expect(200);

      expect(oemResponse.body.cleanSearch).toBeTruthy();

      // Step 2: Use cleanSearch for marketplace search (without oemNumbers)
      const searchResponse = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: oemResponse.body.cleanSearch,
          make: 'Mazda',
          model: 'CX-5',
          year: 2020
        })
        .expect(200);

      // Should return items even without OEM numbers
      expect(Array.isArray(searchResponse.body)).toBeTruthy();
      
      // Vetting should be skipped (null values) but items should exist
      if (searchResponse.body.length > 0) {
        const item = searchResponse.body[0];
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
        expect(item).toHaveProperty('title');
      }
    });
  });
});
