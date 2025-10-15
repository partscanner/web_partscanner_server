/**
 * Unit Tests for eBay Shipping-to-Israel Filter (Black-Box Approach)
 * 
 * Tests the shipping filter logic by mocking eBay API responses with nock
 * and calling the service's search() method to verify filter behavior.
 * 
 * No internal functions exported - tests through public API surface.
 */

// CRITICAL: Import environment setup BEFORE any service imports
import '../../helpers/setup-ebay-env.js';

import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import nock from 'nock';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import * as EbayService from '../../../src/services/EbayService.official.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load fixtures
async function loadFixture(name) {
  const fixturePath = join(__dirname, '../../fixtures/ebay', `${name}.json`);
  const content = await readFile(fixturePath, 'utf-8');
  return JSON.parse(content);
}

describe('eBay Shipping Filter - Black-Box Tests', () => {
  const EBAY_TOKEN_URL = 'https://api.ebay.com/identity/v1/oauth2/token';
  const EBAY_API_URL = 'https://api.ebay.com';
  
  beforeEach(() => {
    // Clear any previous mocks
    nock.cleanAll();
    
    // Environment variables are set in setup-ebay-env.js (imported at top)
    // No need to set them here - module already initialized with correct config
  });
  
  afterEach(() => {
    nock.cleanAll();
    nock.restore();
    nock.activate();
  });

  /**
   * Helper: Mock OAuth token request
   */
  function mockOAuthToken() {
    return nock(EBAY_TOKEN_URL.replace('/identity/v1/oauth2/token', ''))
      .post('/identity/v1/oauth2/token')
      .reply(200, {
        access_token: 'mock_access_token',
        expires_in: 7200,
        token_type: 'Bearer'
      });
  }

  /**
   * Helper: Mock search summary (returns limited itemSummaries)
   */
  function mockSearchSummary(itemIds) {
    const itemSummaries = itemIds.map((id, idx) => ({
      itemId: id,
      title: `Test Item ${idx + 1}`,
      price: { value: '50.00', currency: 'USD' },
      itemWebUrl: `https://www.ebay.com/itm/${id}`,
      condition: 'New',
      seller: { username: 'test_seller' }
    }));

    return nock(EBAY_API_URL)
      .get('/buy/browse/v1/item_summary/search')
      .query(true)
      .reply(200, {
        total: itemSummaries.length,
        itemSummaries
      });
  }

  /**
   * Helper: Mock item detail with custom shipToLocations
   */
  function mockItemDetail(itemId, shipToLocations, shippingOptions = []) {
    const response = {
      itemId,
      title: `Test Item ${itemId}`,
      price: { value: '50.00', currency: 'USD' },
      itemWebUrl: `https://www.ebay.com/itm/${itemId}`,
      condition: 'New',
      seller: { username: 'test_seller', feedbackPercentage: '99.0' },
      image: { imageUrl: 'https://example.com/image.jpg' }
    };

    if (shipToLocations) {
      response.shipToLocations = shipToLocations;
    }

    if (shippingOptions.length > 0) {
      response.shippingOptions = shippingOptions;
    }

    return nock(EBAY_API_URL)
      .get(`/buy/browse/v1/item/${itemId}`)
      .query(true)
      .reply(200, response);
  }

  describe('Rule 1: Explicit Israel Exclusion (Highest Priority)', () => {
    test('should discard item when Israel is explicitly excluded from worldwide shipping', async () => {
      mockOAuthToken();
      mockSearchSummary(['item1']);
      mockItemDetail('item1', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
      });

      const result = await EbayService.search({
        cleanSearch: 'brake pads',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.itemsDiscarded).toBeGreaterThan(0);
      expect(result.telemetry.discardReasons.ISRAEL_EXCLUDED).toBe(1);
    });

    test('should discard item when IL code is explicitly excluded', async () => {
      mockOAuthToken();
      mockSearchSummary(['item2']);
      mockItemDetail('item2', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: [{ regionName: 'IL', regionType: 'COUNTRY' }]
      });

      const result = await EbayService.search({
        cleanSearch: 'oil filter',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.ISRAEL_EXCLUDED).toBe(1);
    });

    test('exclusion should override Middle East region inclusion', async () => {
      mockOAuthToken();
      mockSearchSummary(['item3']);
      mockItemDetail('item3', {
        regionIncluded: [{ regionName: 'Middle East', regionType: 'WORLD_REGION' }],
        regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
      });

      const result = await EbayService.search({
        cleanSearch: 'spark plugs',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.ISRAEL_EXCLUDED).toBe(1);
    });
  });

  describe('Rule 2: Explicit Israel Inclusion', () => {
    test('should include item when Israel is explicitly listed', async () => {
      mockOAuthToken();
      mockSearchSummary(['item4']);
      mockItemDetail('item4', {
        regionIncluded: [
          { regionName: 'United States', regionType: 'COUNTRY' },
          { regionName: 'Israel', regionType: 'COUNTRY' }
        ],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'air filter',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
      expect(result.items[0].shippingDetails.filterReason).toBe('ISRAEL_EXPLICITLY_INCLUDED');
      expect(result.telemetry.itemsConfirmed).toBe(1);
    });

    test('should include item when IL code is explicitly listed', async () => {
      mockOAuthToken();
      mockSearchSummary(['item5']);
      mockItemDetail('item5', {
        regionIncluded: [{ regionName: 'IL', regionType: 'COUNTRY' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'cabin filter',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
    });
  });

  describe('Rule 3: Worldwide Shipping', () => {
    test('should include item with worldwide shipping and no exclusions', async () => {
      mockOAuthToken();
      mockSearchSummary(['item6']);
      mockItemDetail('item6', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'brake pads',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
      expect(result.items[0].shippingDetails.filterReason).toBe('WORLDWIDE_SHIPPING');
    });

    test('should include with WORLDWIDE (uppercase) type', async () => {
      mockOAuthToken();
      mockSearchSummary(['item7']);
      mockItemDetail('item7', {
        regionIncluded: [{ regionName: 'WORLDWIDE', regionType: 'WORLDWIDE' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'filters',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
    });

    test('should include worldwide with non-Israel exclusions', async () => {
      mockOAuthToken();
      mockSearchSummary(['item8']);
      mockItemDetail('item8', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: [{ regionName: 'APO/FPO', regionType: 'LOCATION' }]
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
    });
  });

  describe('Rule 4: Middle East / Regional Inclusion', () => {
    test('should include when Middle East region is listed', async () => {
      mockOAuthToken();
      mockSearchSummary(['item9']);
      mockItemDetail('item9', {
        regionIncluded: [{ regionName: 'Middle East', regionType: 'WORLD_REGION' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'brake parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
      expect(result.items[0].shippingDetails.filterReason).toBe('MIDDLE_EAST_REGION_INCLUDED');
    });

    test('should include when Asia region is listed', async () => {
      mockOAuthToken();
      mockSearchSummary(['item10']);
      mockItemDetail('item10', {
        regionIncluded: [{ regionName: 'Asia', regionType: 'WORLD_REGION' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
    });

    test('should include when International region is listed', async () => {
      mockOAuthToken();
      mockSearchSummary(['item11']);
      mockItemDetail('item11', {
        regionIncluded: [{ regionName: 'International', regionType: 'WORLD_REGION' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'filters',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].shipsToIsrael).toBe(true);
    });
  });

  describe('Rule 5: No Shipping Information', () => {
    test('should discard when shipToLocations is missing', async () => {
      mockOAuthToken();
      mockSearchSummary(['item12']);
      mockItemDetail('item12', null); // No shipToLocations

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.NO_SHIPPING_INFO).toBe(1);
    });

    test('should discard when regionIncluded is empty array', async () => {
      mockOAuthToken();
      mockSearchSummary(['item13']);
      mockItemDetail('item13', {
        regionIncluded: [],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.NO_SHIPPING_REGIONS).toBe(1);
    });
  });

  describe('Rule 6: Limited Regional Shipping (Not Israel)', () => {
    test('should discard when ships only to United States', async () => {
      mockOAuthToken();
      mockSearchSummary(['item14']);
      mockItemDetail('item14', {
        regionIncluded: [{ regionName: 'United States', regionType: 'COUNTRY' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.LIMITED_SHIPPING_NO_ISRAEL).toBe(1);
    });

    test('should discard when ships to multiple countries but not Israel', async () => {
      mockOAuthToken();
      mockSearchSummary(['item15']);
      mockItemDetail('item15', {
        regionIncluded: [
          { regionName: 'United States', regionType: 'COUNTRY' },
          { regionName: 'Canada', regionType: 'COUNTRY' },
          { regionName: 'United Kingdom', regionType: 'COUNTRY' }
        ],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.LIMITED_SHIPPING_NO_ISRAEL).toBe(1);
    });

    test('should discard when ships to Europe region only', async () => {
      mockOAuthToken();
      mockSearchSummary(['item16']);
      mockItemDetail('item16', {
        regionIncluded: [{ regionName: 'Europe', regionType: 'WORLD_REGION' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.LIMITED_SHIPPING_NO_ISRAEL).toBe(1);
    });
  });

  describe('Rule Priority Tests', () => {
    test('Rule 1 (exclusion) should override Rule 2 (explicit inclusion)', async () => {
      mockOAuthToken();
      mockSearchSummary(['item17']);
      // Edge case: both included and excluded
      mockItemDetail('item17', {
        regionIncluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }],
        regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.ISRAEL_EXCLUDED).toBe(1);
    });

    test('Rule 1 (exclusion) should override Rule 3 (worldwide)', async () => {
      mockOAuthToken();
      mockSearchSummary(['item18']);
      mockItemDetail('item18', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.discardReasons.ISRAEL_EXCLUDED).toBe(1);
    });
  });

  describe('Telemetry Invariants', () => {
    test('confirmed + discarded should equal detailCallsMade', async () => {
      mockOAuthToken();
      mockSearchSummary(['item19', 'item20', 'item21']);
      // 1 worldwide (confirmed), 1 excluded (discarded), 1 US-only (discarded)
      mockItemDetail('item19', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: []
      });
      mockItemDetail('item20', {
        regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
        regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
      });
      mockItemDetail('item21', {
        regionIncluded: [{ regionName: 'United States', regionType: 'COUNTRY' }],
        regionExcluded: []
      });

      const result = await EbayService.search({
        cleanSearch: 'parts',
        country: 'IL',
        page: 1
      });

      expect(result.telemetry.itemsConfirmed).toBe(1);
      expect(result.telemetry.itemsDiscarded).toBe(2);
      expect(result.telemetry.detailCallsMade).toBe(3);
      expect(result.telemetry.itemsConfirmed + result.telemetry.itemsDiscarded)
        .toBe(result.telemetry.detailCallsMade);
    });

    test('itemsConfirmed should never exceed 15', async () => {
      mockOAuthToken();
      // Create 20 items, all with worldwide shipping
      const itemIds = Array.from({ length: 20 }, (_, i) => `item-${i + 100}`);
      mockSearchSummary(itemIds);
      
      itemIds.forEach(id => {
        mockItemDetail(id, {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
          regionExcluded: []
        });
      });

      const result = await EbayService.search({
        cleanSearch: 'brake pads',
        country: 'IL',
        page: 1
      });

      expect(result.items.length).toBeLessThanOrEqual(15);
      expect(result.telemetry.itemsConfirmed).toBeLessThanOrEqual(15);
    });
  });
});

