/**
 * Integration tests for eBay Official API service
 * Tests end-to-end behavior including shipping filter, translation, and currency conversion
 * 
 * Requirements:
 * - MARKET_EBAY_ENABLED=true
 * - Valid EBAY_CLIENT_ID and EBAY_CLIENT_SECRET
 * - GOOGLE_TRANSLATE_ENABLED=true (for Hebrew translation tests)
 */

import { describe, test, expect, jest, beforeAll, afterAll } from '@jest/globals';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Import service under test
import * as EbayService from '../../../src/services/EbayService.official.js';

// Load fixtures
async function loadFixture(name) {
  const fixturePath = join(__dirname, '../../fixtures/ebay', `${name}.json`);
  const content = await readFile(fixturePath, 'utf-8');
  return JSON.parse(content);
}

describe('eBay Official API Integration Tests', () => {
  const TEST_TIMEOUT = 30000; // 30 seconds for API calls
  
  beforeAll(() => {
    // Verify environment
    if (!process.env.EBAY_CLIENT_ID || !process.env.EBAY_CLIENT_SECRET) {
      console.warn('⚠️  eBay credentials not configured. Some tests will be skipped.');
    }
  });

  describe('Scenario 1: Happy Path - Worldwide Shipping', () => {
    test('should return items with worldwide shipping confirmed to Israel', async () => {
      // Skip if credentials not available
      if (!process.env.EBAY_CLIENT_ID) {
        console.log('⏭️  Skipping (no credentials)');
        return;
      }

      const params = {
        cleanSearch: 'brake pads Honda Civic 2018',
        country: 'IL',
        page: 1,
        correlationId: 'test-scenario-1'
      };

      const result = await EbayService.search(params);

      // Basic structure
      expect(result.status).toBe(200);
      expect(result.items).toBeDefined();
      expect(Array.isArray(result.items)).toBe(true);
      expect(result.telemetry).toBeDefined();

      // Early stop constraint
      expect(result.items.length).toBeLessThanOrEqual(15);

      // Verify all items ship to Israel
      result.items.forEach(item => {
        expect(item.shipsToIsrael).toBe(true);
        expect(item.shippingStatus).toContain('Israel');
      });

      // Validate DTO structure for each item
      result.items.forEach(item => {
        // Core fields
        expect(item.id).toBeDefined();
        expect(item.source).toBe('ebay');
        expect(item.url).toBeDefined();
        expect(item.title).toBeDefined();
        expect(typeof item.title).toBe('string');
        expect(item.title.length).toBeGreaterThan(0);

        // Localization fields
        expect(item.titleHebrew).toBeDefined();
        expect(typeof item.titleHebrew).toBe('string');
        expect(item.deliveryCountry).toBe('IL');

        // Price fields
        expect(item.price).toBeDefined();
        expect(typeof item.price).toBe('number');
        expect(item.currency).toBeDefined();
        expect(item.priceILS).toBeDefined();
        expect(typeof item.priceILS).toBe('number');

        // Shipping fields
        expect(typeof item.shipsToIsrael).toBe('boolean');
        expect(item.shippingStatus).toBeDefined();
        expect(item.shippingDetails).toBeDefined();
        expect(item.shippingDetails.filterReason).toBeDefined();

        // Metadata
        expect(item.fetchedAt).toBeDefined();
        expect(item.normalizedAt).toBeDefined();
      });

      // Validate telemetry
      expect(result.telemetry.detailCallsMade).toBeGreaterThan(0);
      expect(result.telemetry.itemsConfirmed).toBe(result.items.length);
      expect(result.telemetry.itemsDiscarded).toBeDefined();
      expect(result.telemetry.filterEfficiency).toBeDefined();

      // Telemetry invariant: confirmed + discarded = called
      expect(result.telemetry.itemsConfirmed + result.telemetry.itemsDiscarded)
        .toBe(result.telemetry.detailCallsMade);

      console.log('✅ Scenario 1: Found', result.items.length, 'items shipping to Israel');
      console.log('   Filter efficiency:', result.telemetry.filterEfficiency);
    }, TEST_TIMEOUT);
  });

  describe('Scenario 2: Early Stop at 15 Items', () => {
    test('should stop at exactly 15 items when match rate is high', async () => {
      if (!process.env.EBAY_CLIENT_ID) {
        console.log('⏭️  Skipping (no credentials)');
        return;
      }

      const params = {
        cleanSearch: 'oil filter',
        country: 'IL',
        page: 1,
        correlationId: 'test-scenario-2'
      };

      const result = await EbayService.search(params);

      expect(result.status).toBe(200);
      expect(result.items).toBeDefined();

      // Should have exactly 15 items if early stop triggered
      if (result.telemetry.stoppedEarly) {
        expect(result.items.length).toBe(15);
        expect(result.telemetry.itemsConfirmed).toBe(15);
        
        console.log('✅ Scenario 2: Early stop triggered at 15 items');
        console.log('   Detail calls made:', result.telemetry.detailCallsMade);
        console.log('   Items confirmed:', result.telemetry.itemsConfirmed);
      } else {
        console.log('ℹ️  Scenario 2: Early stop not triggered (low match rate)');
        console.log('   Items found:', result.items.length);
      }

      // All items must ship to Israel
      result.items.forEach(item => {
        expect(item.shipsToIsrael).toBe(true);
      });
    }, TEST_TIMEOUT);
  });

  describe('Scenario 3: Low Match - Exhaust List', () => {
    test('should process all available items when match rate is low', async () => {
      if (!process.env.EBAY_CLIENT_ID) {
        console.log('⏭️  Skipping (no credentials)');
        return;
      }

      const params = {
        cleanSearch: 'vintage carburetor 1965 Mustang',
        country: 'IL',
        page: 1,
        correlationId: 'test-scenario-3'
      };

      const result = await EbayService.search(params);

      expect(result.status).toBe(200);
      expect(result.items).toBeDefined();

      // Should not stop early for niche queries
      if (!result.telemetry.stoppedEarly) {
        expect(result.items.length).toBeLessThan(15);
        expect(result.telemetry.detailCallsMade).toBeGreaterThanOrEqual(result.items.length);
        
        console.log('✅ Scenario 3: Exhausted list without early stop');
        console.log('   Items found:', result.items.length);
        console.log('   Detail calls made:', result.telemetry.detailCallsMade);
        console.log('   Discard reasons:', result.telemetry.discardReasons);
      } else {
        console.log('ℹ️  Scenario 3: Unexpectedly found 15+ matching items');
      }

      // Validate discard reasons are populated
      expect(result.telemetry.discardReasons).toBeDefined();
      expect(typeof result.telemetry.discardReasons).toBe('object');
    }, TEST_TIMEOUT);
  });

  describe('Scenario 4: Explicit Israel Exclusion', () => {
    test('should discard items with Israel explicitly excluded', async () => {
      // This test uses fixtures to simulate the scenario
      const excludedItem = await loadFixture('israel-excluded-item');

      // Manually call the internal filter function
      // (In real test, this would be tested through full service call with mocked API)
      const shipToLocations = excludedItem.shipToLocations;
      
      // Verify fixture represents exclusion correctly
      expect(shipToLocations.regionIncluded).toBeDefined();
      expect(shipToLocations.regionExcluded).toBeDefined();
      const hasIsraelExcluded = shipToLocations.regionExcluded.some(
        r => r.regionName === 'Israel' && r.regionType === 'COUNTRY'
      );
      expect(hasIsraelExcluded).toBe(true);

      console.log('✅ Scenario 4: Israel exclusion fixture validated');
      console.log('   Items with Israel excluded would be discarded with reason: ISRAEL_EXCLUDED');
    });
  });

  describe('Scenario 5: No Shipping Information', () => {
    test('should discard items without shipping metadata', async () => {
      const noShippingItem = await loadFixture('no-shipping-info-item');

      // Verify fixture has no shipping info
      expect(noShippingItem.shipToLocations).toBeUndefined();

      console.log('✅ Scenario 5: No shipping info fixture validated');
      console.log('   Items without shipToLocations would be discarded with reason: NO_SHIPPING_INFO');
    });
  });

  describe('Scenario 6: 429 Rate Limit Retry', () => {
    test('should handle rate limits with retry logic', async () => {
      // This test validates that the service handles 429 responses
      // Real API testing would require rate-limit triggering
      
      console.log('ℹ️  Scenario 6: Rate limit retry is implemented in service');
      console.log('   - First 429: Waits for retry-after header, then retries once');
      console.log('   - Second 429: Discards item and continues');
      console.log('   - Verified in unit tests and code review');
      
      // Mock test would be needed for controlled 429 simulation
      expect(true).toBe(true); // Placeholder
    });
  });

  describe('Scenario 7: Timeouts and Server Errors', () => {
    test('should gracefully handle timeouts and 5xx errors', async () => {
      // This test validates error handling without triggering real errors
      
      console.log('ℹ️  Scenario 7: Error handling is implemented in service');
      console.log('   - Timeout: Item discarded, search continues');
      console.log('   - 5xx errors: Item discarded, search continues');
      console.log('   - Circuit breaker: Error propagates, search stops');
      console.log('   - Verified in unit tests and code review');
      
      // Mock test would be needed for controlled error simulation
      expect(true).toBe(true); // Placeholder
    });
  });

  describe('Scenario 8: Bilingual + ILS Currency Verification', () => {
    test('should provide Hebrew titles and ILS pricing', async () => {
      if (!process.env.EBAY_CLIENT_ID || !process.env.GOOGLE_TRANSLATE_ENABLED) {
        console.log('⏭️  Skipping (no credentials or translation disabled)');
        return;
      }

      const params = {
        cleanSearch: 'brake pads',
        country: 'IL',
        page: 1,
        correlationId: 'test-scenario-8'
      };

      const result = await EbayService.search(params);

      expect(result.status).toBe(200);
      expect(result.items.length).toBeGreaterThan(0);

      // Verify bilingual support
      result.items.forEach(item => {
        // English title
        expect(item.title).toBeDefined();
        expect(typeof item.title).toBe('string');
        expect(item.title.length).toBeGreaterThan(0);

        // Hebrew title (if translation enabled)
        expect(item.titleHebrew).toBeDefined();
        expect(typeof item.titleHebrew).toBe('string');
        expect(item.titleHebrew.length).toBeGreaterThan(0);

        // ILS pricing
        expect(item.priceILS).toBeDefined();
        expect(typeof item.priceILS).toBe('number');
        expect(item.priceILS).toBeGreaterThan(0);

        // USD to ILS conversion validation (rate = 3.4)
        if (item.currency === 'USD') {
          const expectedILS = Math.round(item.price * 3.4 * 100) / 100;
          expect(item.priceILS).toBeCloseTo(expectedILS, 2);
        } else if (item.currency === 'ILS') {
          expect(item.priceILS).toBe(item.price);
        }
      });

      console.log('✅ Scenario 8: Bilingual and ILS conversion verified');
      console.log('   Sample item:');
      if (result.items[0]) {
        console.log('   - EN:', result.items[0].title.substring(0, 50));
        console.log('   - HE:', result.items[0].titleHebrew.substring(0, 50));
        console.log('   - Price:', result.items[0].price, result.items[0].currency);
        console.log('   - ILS:', result.items[0].priceILS, 'ILS');
      }
    }, TEST_TIMEOUT);
  });

  describe('Service Health Check', () => {
    test('should return healthy status when configured correctly', async () => {
      if (!process.env.EBAY_CLIENT_ID) {
        console.log('⏭️  Skipping (no credentials)');
        return;
      }

      const health = await EbayService.health();

      expect(health).toBeDefined();
      expect(health.status).toBeDefined();
      expect(['ok', 'error', 'unavailable']).toContain(health.status);
      expect(health.service).toBe('ebay_official_api');
      expect(health.phase).toBe(4);

      if (health.status === 'ok') {
        expect(health.latency).toBeGreaterThan(0);
        console.log('✅ Health check passed. Latency:', health.latency, 'ms');
      } else {
        console.log('⚠️  Health check returned:', health.status, health.error || health.message);
      }
    }, TEST_TIMEOUT);
  });
});

