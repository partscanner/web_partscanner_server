/**
 * /api/marketplaces Route Smoke Test
 * 
 * Lightweight integration test that verifies the marketplaces endpoint
 * remains stable when eBay Official API is enabled. This test ensures:
 * 
 * 1. The route doesn't crash when eBay service is enabled
 * 2. Returns proper JSON structure with results.ebay array
 * 3. Handles eBay authentication failures gracefully
 * 4. Maintains backward compatibility with existing API contract
 * 
 * Note: Does not hard-fail on zero eBay items - only tests stability.
 */

import request from 'supertest';
import { jest } from '@jest/globals';

// Import the app for testing
let app;

beforeAll(async () => {
  // Dynamically import the Express app (not the server)
  const { default: expressApp } = await import('../../app.js');
  app = expressApp;
});

describe('POST /api/marketplaces - Route Stability Smoke Test', () => {
  const validPayload = {
    maker: 'Toyota',
    model: 'Corolla',
    year: '2017',
    engine: '1ZR',
    userQuery: 'air filter'
  };

  test('should return valid JSON structure with eBay enabled', async () => {
    const response = await request(app)
      .post('/api/marketplaces')
      .send(validPayload)
      .expect('Content-Type', /json/)
      .expect(200);

    // Verify basic response structure
    expect(response.body).toHaveProperty('cleanSearch');
    expect(response.body).toHaveProperty('results');
    expect(response.body).toHaveProperty('errors');
    expect(response.body).toHaveProperty('telemetry');

    // Verify results structure
    expect(response.body.results).toBeInstanceOf(Object);
    expect(response.body.results).toHaveProperty('ebay');
    expect(Array.isArray(response.body.results.ebay)).toBe(true);

    // Verify errors structure
    expect(response.body.errors).toBeInstanceOf(Object);

    // Log the actual response for debugging
    console.log('eBay Results Count:', response.body.results.ebay.length);
    console.log('eBay Error Status:', response.body.errors.ebay || 'none');
    
    if (response.body.results.ebay.length > 0) {
      console.log('✅ eBay returned items successfully');
      
      // Verify item structure if items are present
      const firstItem = response.body.results.ebay[0];
      expect(firstItem).toHaveProperty('source', 'ebay');
      expect(firstItem).toHaveProperty('url');
      expect(firstItem).toHaveProperty('title');
    } else if (response.body.errors.ebay) {
      console.log(`ℹ️  eBay service error (expected): ${response.body.errors.ebay}`);
      // This is acceptable - we only care about stability, not success
    } else {
      console.log('ℹ️  eBay returned no items (acceptable for smoke test)');
    }
  }, 30000); // 30 second timeout for external API calls

  test('should handle missing required fields gracefully', async () => {
    const incompletePayload = {
      maker: 'Toyota',
      // missing model, year, engine, userQuery
    };

    const response = await request(app)
      .post('/api/marketplaces')
      .send(incompletePayload)
      .expect('Content-Type', /json/)
      .expect(400); // Should return 400 for validation error

    // Verify structured error response (don't change app code)
    expect(response.body).toHaveProperty('code', 'VALIDATION_ERROR');
    expect(response.body).toHaveProperty('message');
    expect(response.body).toHaveProperty('details');
    
    console.log('✅ Route properly validates required fields with structured error');
  });

  test('should maintain response structure consistency', async () => {
    const response = await request(app)
      .post('/api/marketplaces')
      .send(validPayload)
      .expect('Content-Type', /json/)
      .expect(200);

    // Verify all expected marketplace results are present
    const expectedMarketplaces = ['amazon', 'ebay', 'temu', 'aliexpress', 'madeinchina'];
    
    expectedMarketplaces.forEach(marketplace => {
      expect(response.body.results).toHaveProperty(marketplace);
      expect(Array.isArray(response.body.results[marketplace])).toBe(true);
    });

    // Verify telemetry structure
    expect(response.body.telemetry).toHaveProperty('cleanSearch');
    expect(response.body.telemetry).toHaveProperty('languageDetected');
    expect(response.body.telemetry).toHaveProperty('translatedUsed');

    console.log('✅ Response structure consistent across all marketplaces');
  });

  test('should include proper cleanSearch in response', async () => {
    const response = await request(app)
      .post('/api/marketplaces')
      .send(validPayload)
      .expect(200);

    // Verify cleanSearch format (space-delimited)
    expect(typeof response.body.cleanSearch).toBe('string');
    expect(response.body.cleanSearch.length).toBeGreaterThan(0);
    
    // Should contain vehicle info and user query
    const cleanSearch = response.body.cleanSearch.toLowerCase();
    expect(cleanSearch).toContain('toyota');
    expect(cleanSearch).toContain('corolla');
    expect(cleanSearch).toContain('2017');
    expect(cleanSearch).toContain('air filter');

    console.log(`✅ cleanSearch format: "${response.body.cleanSearch}"`);
  });

  test('should not crash with Hebrew user query', async () => {
    const hebrewPayload = {
      maker: 'Honda',
      model: 'Civic',
      year: '2020',
      engine: '1.5T',
      userQuery: 'מסנן אוויר' // Hebrew for "air filter"
    };

    const response = await request(app)
      .post('/api/marketplaces')
      .send(hebrewPayload)
      .expect('Content-Type', /json/)
      .expect(200);

    // Should handle Hebrew input without crashing
    expect(response.body).toHaveProperty('results');
    expect(response.body).toHaveProperty('telemetry');
    
    // Language detection should identify non-English
    expect(response.body.telemetry.languageDetected).toBe('non-en');
    
    console.log('✅ Hebrew input handled gracefully');
    console.log(`   Language detected: ${response.body.telemetry.languageDetected}`);
    console.log(`   Translation used: ${response.body.telemetry.translatedUsed}`);
  });

  afterAll(async () => {
    console.log('🎯 Marketplaces route smoke test completed');
    console.log('   Route stability verified with eBay enabled');
    console.log('   API contract maintained');
    console.log('   Error handling working properly');
  });
});
