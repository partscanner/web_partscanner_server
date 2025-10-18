/**
 * Amazon Rainforest Service - Parameter Building Tests
 * 
 * Verifies that customer_location and associate_id parameters are correctly
 * injected into Rainforest API Search requests based on environment variables.
 * 
 * Note: These tests verify the implementation uses env vars from .env file.
 * The service configuration is loaded at module import time, reflecting
 * production behavior where env vars are set before server startup.
 */

import { describe, test, expect } from '@jest/globals';
import nock from 'nock';

describe('Amazon Rainforest Service - Parameter Building', () => {
  
  test('should include customer_location and associate_id when configured in .env', async () => {
    // Mock Rainforest API to intercept the actual request
    let capturedQuery = null;
    
    const scope = nock('https://api.rainforestapi.com')
      .get('/request')
      .query((actualQuery) => {
        capturedQuery = actualQuery;
        return true;  // Accept any query
      })
      .reply(200, {
        search_results: [
          {
            asin: 'B001TEST',
            title: 'Test Toyota Filter',
            link: 'https://amazon.com/test',
            image: 'https://amazon.com/test.jpg',
            price: { value: 15.99, currency: 'USD' }
          }
        ]
      });

    // Import service (will use .env configuration)
    const { search } = await import('../../src/services/AmazonService.rainforest.js');
    
    const result = await search({
      cleanSearch: 'toyota corolla filter',
      country: 'US',
      page: 1
    });

    // Verify required baseline parameters are present
    expect(capturedQuery).toBeTruthy();
    expect(capturedQuery.type).toBe('search');
    expect(capturedQuery.amazon_domain).toBe('amazon.com');
    expect(capturedQuery.search_term).toBe('toyota corolla filter');
    expect(capturedQuery.page).toBe('1');
    expect(capturedQuery.api_key).toBeTruthy();  // From RAINFOREST_API_KEY

    // Verify optional parameters based on .env configuration
    if (process.env.RAINFOREST_CUSTOMER_LOCATION) {
      expect(capturedQuery.customer_location).toBe(process.env.RAINFOREST_CUSTOMER_LOCATION);
      console.log(`✅ customer_location parameter confirmed: ${capturedQuery.customer_location}`);
    }

    if (process.env.RAINFOREST_ASSOCIATE_ID) {
      expect(capturedQuery.associate_id).toBe(process.env.RAINFOREST_ASSOCIATE_ID);
      console.log(`✅ associate_id parameter confirmed: ${capturedQuery.associate_id}`);
    }

    // Verify customer_zipcode is NOT sent (deprecated)
    expect(capturedQuery.customer_zipcode).toBeUndefined();
    console.log('✅ customer_zipcode correctly excluded (deprecated parameter)');

    // Verify service returns proper response
    expect(result.status).toBe(200);
    expect(result.items).toBeDefined();
    expect(Array.isArray(result.items)).toBe(true);

    expect(scope.isDone()).toBe(true);
  }, 20000);

  test('should always exclude customer_zipcode from Search requests', async () => {
    // Verify that even if RAINFOREST_CUSTOMER_ZIPCODE exists in env,
    // it is NOT sent to Rainforest API (to avoid conflicts with customer_location)
    
    let capturedQuery = null;
    
    const scope = nock('https://api.rainforestapi.com')
      .get('/request')
      .query((actualQuery) => {
        capturedQuery = actualQuery;
        return true;
      })
      .reply(200, {
        search_results: []
      });

    const { search } = await import('../../src/services/AmazonService.rainforest.js');
    
    await search({
      cleanSearch: 'test query',
      country: 'US',
      page: 1
    });

    // customer_zipcode must NEVER be in the query
    expect(capturedQuery.customer_zipcode).toBeUndefined();
    console.log('✅ Confirmed customer_zipcode is never sent (avoids Rainforest mutual exclusion conflict)');

    expect(scope.isDone()).toBe(true);
  }, 15000);

  test('should include both customer_location and associate_id when both are configured', async () => {
    // Skip if neither env var is set
    if (!process.env.RAINFOREST_CUSTOMER_LOCATION && !process.env.RAINFOREST_ASSOCIATE_ID) {
      console.log('⏭️  Skipping test - no optional Rainforest params configured in .env');
      return;
    }

    let capturedQuery = null;
    
    const scope = nock('https://api.rainforestapi.com')
      .get('/request')
      .query((actualQuery) => {
        capturedQuery = actualQuery;
        return true;
      })
      .reply(200, {
        search_results: []
      });

    const { search } = await import('../../src/services/AmazonService.rainforest.js');
    
    await search({
      cleanSearch: 'brake pads honda',
      country: 'US',
      page: 1
    });

    // Verify both params are present (if configured in .env)
    if (process.env.RAINFOREST_CUSTOMER_LOCATION) {
      expect(capturedQuery.customer_location).toBe(process.env.RAINFOREST_CUSTOMER_LOCATION);
    }
    
    if (process.env.RAINFOREST_ASSOCIATE_ID) {
      expect(capturedQuery.associate_id).toBe(process.env.RAINFOREST_ASSOCIATE_ID);
    }

    console.log('✅ All configured Rainforest optional parameters are correctly included');
    console.log(`   customer_location: ${capturedQuery.customer_location || 'NOT CONFIGURED'}`);
    console.log(`   associate_id: ${capturedQuery.associate_id ? 'CONFIGURED' : 'NOT CONFIGURED'}`);

    expect(scope.isDone()).toBe(true);
  }, 15000);

  test('should maintain correct parameter precedence: location > zipcode', async () => {
    // This test documents that customer_location is preferred over customer_zipcode
    // Rainforest treats them as mutually exclusive, so we only send customer_location
    
    let capturedQuery = null;
    
    const scope = nock('https://api.rainforestapi.com')
      .get('/request')
      .query((actualQuery) => {
        capturedQuery = actualQuery;
        return true;
      })
      .reply(200, {
        search_results: []
      });

    const { search } = await import('../../src/services/AmazonService.rainforest.js');
    
    await search({
      cleanSearch: 'air filter',
      country: 'US',
      page: 1
    });

    // Document the parameter precedence
    console.log('📋 Rainforest Localization Parameter Precedence:');
    console.log('   1. customer_location (country-level, always preferred)');
    console.log('   2. customer_zipcode (region-level, DEPRECATED for Search)');
    console.log('   → Rationale: Avoids Rainforest mutual exclusion conflicts');
    console.log('   → customer_location provides sufficient Israel-targeting');

    // Verify precedence is maintained
    if (process.env.RAINFOREST_CUSTOMER_LOCATION) {
      expect(capturedQuery.customer_location).toBeTruthy();
      expect(capturedQuery.customer_zipcode).toBeUndefined();
      console.log('✅ customer_location used, customer_zipcode excluded');
    }

    expect(scope.isDone()).toBe(true);
  }, 15000);

});