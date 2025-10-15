/**
 * Live eBay Official API Tests
 * 
 * IMPORTANT: These tests make REAL API calls to eBay and Google Translate.
 * Only run when LIVE_EBAY_TESTS=1 is set.
 * 
 * Purpose:
 * - Validate production readiness with live APIs
 * - Test OAuth authentication flow
 * - Verify shipping-to-Israel filter with real data
 * - Validate Hebrew translation with Google Translate
 * - Measure real-world latency
 * 
 * @requires LIVE_EBAY_TESTS=1
 * @requires EBAY_CLIENT_ID
 * @requires EBAY_CLIENT_SECRET
 * @requires GOOGLE_TRANSLATE_ENABLED=true
 */

import { describe, test, expect, beforeAll } from '@jest/globals';
import * as EbayService from '../../../src/services/EbayService.official.js';
import { writeFile } from 'fs/promises';
import { join } from 'path';

// Only run if explicitly enabled
const LIVE_TESTS_ENABLED = process.env.LIVE_EBAY_TESTS === '1';
const describeOrSkip = LIVE_TESTS_ENABLED ? describe : describe.skip;

// Test queries
const TEST_QUERIES = [
  {
    name: 'Honda Civic Brake Pads',
    maker: 'HONDA',
    model: 'CIVIC',
    year: '2018',
    engine: 'R18Z1',
    userQuery: 'brake pads',
    cleanSearch: 'HONDA CIVIC 2018 brake pads R18Z1'
  },
  {
    name: 'Kia Sportage Sensor',
    maker: 'KIA',
    model: 'SPORTAGE',
    year: '2017',
    engine: 'G4FJ',
    userQuery: 'sensor',
    cleanSearch: 'KIA SPORTAGE 2017 sensor G4FJ'
  },
  {
    name: 'Toyota Corolla Air Filter',
    maker: 'TOYOTA',
    model: 'COROLLA',
    year: '2016',
    engine: '1ZR',
    userQuery: 'air filter',
    cleanSearch: 'TOYOTA COROLLA 2016 air filter 1ZR'
  }
];

// Results storage
const testResults = [];

describeOrSkip('eBay Official API - Live Tests', () => {
  
  beforeAll(() => {
    if (!LIVE_TESTS_ENABLED) {
      console.log('⏭️  Skipping live tests (LIVE_EBAY_TESTS not set)');
      return;
    }
    
    // Verify required environment variables
    const requiredVars = [
      'EBAY_CLIENT_ID',
      'EBAY_CLIENT_SECRET',
      'EBAY_MARKETPLACE_ID',
      'EBAY_DELIVERY_COUNTRY'
    ];
    
    const missing = requiredVars.filter(v => !process.env[v]);
    if (missing.length > 0) {
      throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }
    
    console.log('\n🚀 Starting Live eBay API Tests...');
    console.log('⚠️  WARNING: Making real API calls');
    console.log(`   Client ID: ${process.env.EBAY_CLIENT_ID?.substring(0, 8)}...`);
    console.log(`   Marketplace: ${process.env.EBAY_MARKETPLACE_ID}`);
    console.log(`   Delivery Country: ${process.env.EBAY_DELIVERY_COUNTRY}`);
    console.log(`   Google Translate: ${process.env.GOOGLE_TRANSLATE_ENABLED === 'true' ? 'ENABLED' : 'DISABLED'}\n`);
  });
  
  TEST_QUERIES.forEach((query, index) => {
    test(`Live Query ${index + 1}: ${query.name}`, async () => {
      const startTime = Date.now();
      
      console.log(`\n📍 Testing: ${query.name}`);
      console.log(`   Query: ${query.cleanSearch}`);
      
      try {
        // Make real API call
        const result = await EbayService.search({
          cleanSearch: query.cleanSearch,
          country: 'IL',
          page: 1
        });
        
        const endTime = Date.now();
        const latency = endTime - startTime;
        
        console.log(`   ✅ Response received (${latency}ms)`);
        console.log(`   Items returned: ${result.items?.length || 0}`);
        console.log(`   Filter efficiency: ${result.telemetry?.filterEfficiency || 'N/A'}`);
        
        // Store results
        testResults.push({
          query: query.name,
          cleanSearch: query.cleanSearch,
          latency,
          itemCount: result.items?.length || 0,
          telemetry: result.telemetry,
          items: result.items?.slice(0, 3) || [], // Store first 3 items
          timestamp: new Date().toISOString()
        });
        
        // Assertions
        expect(result).toBeDefined();
        expect(result.status).toBe(200);
        expect(result.items).toBeDefined();
        expect(Array.isArray(result.items)).toBe(true);
        
        // Max 15 items
        expect(result.items.length).toBeLessThanOrEqual(15);
        
        // Telemetry present
        expect(result.telemetry).toBeDefined();
        expect(result.telemetry.detailCallsMade).toBeGreaterThanOrEqual(0);
        expect(result.telemetry.itemsConfirmed).toBe(result.items.length);
        
        // Latency check
        expect(latency).toBeLessThan(15000); // 15 seconds max
        if (latency > 8000) {
          console.warn(`   ⚠️  Latency > 8s: ${latency}ms`);
        }
        
        // Validate each returned item
        result.items.forEach((item, idx) => {
          // Ships to Israel
          expect(item.shipsToIsrael).toBe(true);
          expect(item.shippingStatus).toContain('Israel');
          
          // Required fields
          expect(item.id).toBeDefined();
          expect(item.source).toBe('ebay');
          expect(item.url).toBeDefined();
          expect(item.title).toBeDefined();
          expect(item.deliveryCountry).toBe('IL');
          
          // Bilingual (if translate enabled)
          expect(item.titleHebrew).toBeDefined();
          
          // Currency
          if (item.price) {
            expect(item.priceILS).toBeDefined();
            expect(typeof item.priceILS).toBe('number');
          }
          
          // Shipping details
          expect(item.shippingDetails).toBeDefined();
          expect(item.shippingDetails.filterReason).toBeDefined();
          
          if (idx === 0) {
            console.log(`   First item: "${item.title.substring(0, 50)}..."`);
            if (item.titleHebrew !== item.title) {
              console.log(`   Hebrew: "${item.titleHebrew.substring(0, 50)}..."`);
            }
            console.log(`   Price: ${item.currency} ${item.price} → ILS ${item.priceILS}`);
          }
        });
        
      } catch (error) {
        const endTime = Date.now();
        const latency = endTime - startTime;
        
        console.error(`   ❌ Error: ${error.message}`);
        
        // Store error result
        testResults.push({
          query: query.name,
          cleanSearch: query.cleanSearch,
          latency,
          error: error.message,
          errorCode: error.code,
          timestamp: new Date().toISOString()
        });
        
        throw error;
      }
    }, 20000); // 20 second timeout per test
  });
  
  // Save results after all tests
  test('Save live test results', async () => {
    if (testResults.length === 0) {
      console.log('⏭️  No results to save');
      return;
    }
    
    const resultsPath = join(process.cwd(), 'docs', 'testing', 'live-test-results.json');
    
    const summary = {
      executionTime: new Date().toISOString(),
      totalQueries: testResults.length,
      environment: {
        marketplace: process.env.EBAY_MARKETPLACE_ID,
        deliveryCountry: process.env.EBAY_DELIVERY_COUNTRY,
        translateEnabled: process.env.GOOGLE_TRANSLATE_ENABLED === 'true'
      },
      results: testResults
    };
    
    await writeFile(resultsPath, JSON.stringify(summary, null, 2), 'utf-8');
    console.log(`\n💾 Results saved to: ${resultsPath}`);
    
    // Calculate statistics
    const successful = testResults.filter(r => !r.error);
    const avgLatency = successful.reduce((sum, r) => sum + r.latency, 0) / successful.length;
    const totalItems = successful.reduce((sum, r) => sum + r.itemCount, 0);
    
    console.log('\n📊 Live Test Summary:');
    console.log(`   Total queries: ${testResults.length}`);
    console.log(`   Successful: ${successful.length}`);
    console.log(`   Failed: ${testResults.length - successful.length}`);
    console.log(`   Total items: ${totalItems}`);
    console.log(`   Avg latency: ${Math.round(avgLatency)}ms`);
    console.log(`   Max latency: ${Math.max(...successful.map(r => r.latency))}ms`);
    console.log(`   Min latency: ${Math.min(...successful.map(r => r.latency))}ms\n`);
  });
});

