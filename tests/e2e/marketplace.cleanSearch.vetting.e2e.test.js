// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * Marketplace CleanSearch Vetting E2E Tests
 * Tests deterministic Stage 2 marketplace vetting using cleanSearch from Stage 1
 * Uses nock to intercept marketplace HTTP calls and serve fixture data
 * 
 * @jest-environment node
 */

// Set required environment variables BEFORE importing any modules
process.env.MARKET_AMAZON_API_KEY = 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = 'test-ebay-key';  
process.env.MARKET_TEMU_API_KEY = 'test-temu-key';
process.env.OPENAI_API_KEY = 'test-openai-key';
process.env.OPENAI_MODE = 'mock';
process.env.OPENAI_ENABLED = 'true';
process.env.OPENAI_VETTING_ENABLED = 'true';
process.env.MARKET_AMAZON_ENABLED = 'true';
process.env.MARKET_EBAY_ENABLED = 'true';
process.env.MARKET_TEMU_ENABLED = 'true';

const request = require('supertest');
const nock = require('nock');

// Store original env for cleanup
const originalEnv = { ...process.env };

// Load test fixtures
const oemScenarioA = require('../fixtures/openai/resolveOEM/scenario-a-honda-civic-brake-pads.json');
const oemScenarioB = require('../fixtures/openai/resolveOEM/scenario-b-kia-sportage-turbo-hebrew.json');
const oemScenarioC = require('../fixtures/openai/resolveOEM/scenario-c-toyota-corolla-alternator-supersession.json');

const amazonFixtureA = require('../fixtures/marketplaces/amazon/scenario-a-honda-civic-brake-pads.json');
const amazonFixtureB = require('../fixtures/marketplaces/amazon/scenario-b-kia-sportage-turbo.json');
const amazonFixtureC = require('../fixtures/marketplaces/amazon/scenario-c-toyota-corolla-alternator.json');

const ebayFixtureA = require('../fixtures/marketplaces/ebay/scenario-a-honda-civic-brake-pads.json');
const ebayFixtureB = require('../fixtures/marketplaces/ebay/scenario-b-kia-sportage-turbo.json');
const ebayFixtureC = require('../fixtures/marketplaces/ebay/scenario-c-toyota-corolla-alternator.json');

const temuFixtureA = require('../fixtures/marketplaces/temu/scenario-a-honda-civic-brake-pads.json');
const temuFixtureB = require('../fixtures/marketplaces/temu/scenario-b-kia-sportage-turbo.json');
const temuFixtureC = require('../fixtures/marketplaces/temu/scenario-c-toyota-corolla-alternator.json');

afterAll(() => {
  // Restore original environment
  Object.keys(process.env).forEach(key => {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  });
  Object.assign(process.env, originalEnv);
  
  // Clean up any pending nock interceptors
  nock.cleanAll();
});

afterEach(() => {
  // Clean up nock after each test
  nock.cleanAll();
});

// Mock OpenAI Manager to return deterministic vetting results
jest.mock('../../src/managers/OpenAIManager', () => {
  const original = jest.requireActual('../../src/managers/OpenAIManager');
  
  return {
    ...original,
    vetListings: jest.fn().mockImplementation(async (payload) => {
      const { itemsByProvider } = payload;
      const provider = Object.keys(itemsByProvider)[0]; // Get first provider
      const items = itemsByProvider[provider];
      
      if (!items || items.length === 0) {
        return { items: [], telemetry: { reviewed: 0, matches: 0, matchRate: 0 } };
      }
      
      // Apply deterministic vetting based on fixture categories
      const vettedItems = items.map(item => {
        const title = item.title || '';
        
        // Good items: contain exact OEM number 
        if (title.includes('45022-S9A-000') || title.includes('28231-2F000') || title.includes('27060-0T020')) {
          return {
            ...item,
            isMatch: true,
            confidence: 0.92,
            matchedOEM: title.includes('45022-S9A-000') ? '45022-S9A-000' : 
                        title.includes('28231-2F000') ? '28231-2F000' : '27060-0T020'
          };
        }
        
        // Toy/replica items: contain toy keywords
        if (title.toLowerCase().includes('toy') || title.toLowerCase().includes('model') ||
            title.toLowerCase().includes('lego') || title.toLowerCase().includes('rc') ||
            title.includes('1:18') || title.includes('1:32') || title.includes('1:64') ||
            title.includes('דגם') || title.includes('模型')) {
          return {
            ...item,
            isMatch: false,
            confidence: 0.12,
            matchedOEM: null
          };
        }
        
        // Ambiguous items: generic/universal/aftermarket
        return {
          ...item,
          isMatch: false,
          confidence: 0.45,
          matchedOEM: null
        };
      });
      
      const matches = vettedItems.filter(item => item.isMatch === true).length;
      
      return {
        items: vettedItems,
        telemetry: {
          reviewed: vettedItems.length,
          matches,
          matchRate: matches / vettedItems.length,
          avgConfidence: vettedItems.reduce((sum, item) => sum + item.confidence, 0) / vettedItems.length
        }
      };
    })
  };
});

// Import app after environment setup and mocks
const app = require('../../app');

describe('Marketplace CleanSearch Vetting E2E - Stage 2 Filtering', () => {

  describe('Scenario A: Honda Civic Brake Pads - Amazon', () => {
    const cleanSearch = oemScenarioA.expected_output.cleanSearch;
    const expectedOEM = oemScenarioA.expected_output.partNumber;
    
    test('should correctly vet good/toy/ambiguous items', async () => {
      // Set up nock to intercept Amazon API call
      nock('https://real-time-amazon-data.p.rapidapi.com')
        .get('/search')
        .query(true) // Match any query parameters
        .reply(200, amazonFixtureA);
      
      const response = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: cleanSearch,
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          page: 1
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBe(3);

      // Find each category of item
      const goodItem = response.body.find(item => 
        item.title.includes(expectedOEM));
      const toyItem = response.body.find(item => 
        item.title.toLowerCase().includes('toy') || 
        item.title.toLowerCase().includes('model') ||
        item.title.includes('1:'));
      const ambiguousItem = response.body.find(item => 
        item.title.toLowerCase().includes('universal') ||
        item.title.toLowerCase().includes('aftermarket'));

      // Verify good item (exact OEM match)
      expect(goodItem).toBeDefined();
      expect(goodItem.isMatch).toBe(true);
      expect(goodItem.confidence).toBeGreaterThanOrEqual(0.90);
      expect(goodItem.matchedOEM).toBe(expectedOEM);
      
      // Verify toy item (should be rejected)
      expect(toyItem).toBeDefined();
      expect(toyItem.isMatch).toBe(false);
      expect(toyItem.confidence).toBeLessThanOrEqual(0.20);
      expect(toyItem.matchedOEM).toBeNull();
      
      // Verify ambiguous item (low confidence, no match)
      expect(ambiguousItem).toBeDefined();
      expect(ambiguousItem.isMatch).toBe(false);
      expect(ambiguousItem.confidence).toBeLessThan(0.70);
      
      // Verify original item properties are preserved
      goodItem && expect(goodItem).toHaveProperty('title');
      goodItem && expect(goodItem).toHaveProperty('priceValue');
      goodItem && expect(goodItem).toHaveProperty('currency');
      goodItem && expect(goodItem).toHaveProperty('source', 'amazon');
    });

    test('should maintain VIN privacy when VIN provided', async () => {
      nock('https://real-time-amazon-data.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, amazonFixtureA);
      
      const response = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: cleanSearch,
          make: 'Honda',
          model: 'Civic', 
          year: 2018,
          vin: 'TEST-VIN-12345',
          page: 1
        })
        .expect(200);

      // Verify VIN never appears in response
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('TEST-VIN-12345');
      expect(responseString).not.toContain('vin');
      
      // Verify vetting still works with VIN context
      const goodItem = response.body.find(item => item.isMatch === true);
      expect(goodItem).toBeDefined();
      expect(goodItem.confidence).toBeGreaterThanOrEqual(0.90);
    });
  });

  describe('Scenario B: Kia Sportage Turbo (Hebrew) - eBay', () => {
    const cleanSearch = oemScenarioB.expected_output.cleanSearch;
    const expectedOEM = oemScenarioB.expected_output.partNumber;
    
    test('should handle Hebrew context and vet items correctly', async () => {
      // Set up nock to intercept eBay API call
      nock('https://ebay-data-scraper.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, ebayFixtureB);
      
      const response = await request(app)
        .get('/api/ebay/search')
        .query({
          searchClean: cleanSearch,
          make: 'Kia',
          model: 'Sportage',
          year: 2017,
          vin: 'KNAFX4A61F5123456',
          page: 1
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBe(3);

      // Find the genuine Kia turbo part
      const goodItem = response.body.find(item => 
        item.title.includes(expectedOEM));
      const toyItem = response.body.find(item => 
        item.title.toLowerCase().includes('diecast') ||
        item.title.toLowerCase().includes('model') ||
        item.title.includes('דגם'));

      // Verify good item with Hebrew-detected OEM
      expect(goodItem).toBeDefined();
      expect(goodItem.isMatch).toBe(true);
      expect(goodItem.confidence).toBeGreaterThanOrEqual(0.88);
      expect(goodItem.matchedOEM).toBe(expectedOEM);
      
      // Verify Hebrew toy model is rejected
      expect(toyItem).toBeDefined();
      expect(toyItem.isMatch).toBe(false);
      expect(toyItem.confidence).toBeLessThanOrEqual(0.20);
      
      // VIN privacy maintained
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('KNAFX4A61F5123456');
    });
  });

  describe('Scenario C: Toyota Corolla Alternator (Supersession) - Temu', () => {
    const cleanSearch = oemScenarioC.expected_output.cleanSearch;
    const expectedOEM = oemScenarioC.expected_output.partNumber; // Should be 27060-0T020
    
    test('should detect current OEM after supersession', async () => {
      // Set up nock to intercept Temu API call
      nock('https://temu.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, temuFixtureC);
      
      const response = await request(app)
        .get('/api/temu/search')
        .query({
          searchClean: cleanSearch,
          make: 'Toyota',
          model: 'Corolla',
          year: 2016,
          page: 1
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBe(3);

      // Find the genuine Toyota alternator with current OEM
      const goodItem = response.body.find(item => 
        item.title.includes('27060-0T020'));
      const toyItem = response.body.find(item => 
        item.title.toLowerCase().includes('mini') ||
        item.title.toLowerCase().includes('toy') ||
        item.title.toLowerCase().includes('decoration'));

      // Verify correct current OEM (post-supersession)
      expect(goodItem).toBeDefined();
      expect(goodItem.isMatch).toBe(true);
      expect(goodItem.matchedOEM).toBe('27060-0T020');
      expect(goodItem.confidence).toBe(0.92);
      
      // Should NOT match old superseded part number
      expect(response.body.find(item => 
        item.matchedOEM === '27060-0T010')).toBeUndefined();
      
      // Verify toy/decoration item is rejected
      expect(toyItem).toBeDefined();
      expect(toyItem.isMatch).toBe(false);
      expect(toyItem.confidence).toBeLessThanOrEqual(0.20);
    });
  });

  describe('Cross-Provider Consistency', () => {
    test('should return same vetting behavior across all providers', async () => {
      const cleanSearch = oemScenarioA.expected_output.cleanSearch;
      
      // Set up nock interceptors for all providers
      nock('https://real-time-amazon-data.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, amazonFixtureA);
        
      nock('https://ebay-data-scraper.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, ebayFixtureA);
        
      nock('https://temu.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, temuFixtureA);

      const searchParams = {
        searchClean: cleanSearch,
        make: 'Honda',
        model: 'Civic',
        year: 2018,
        page: 1
      };

      const [amazonResponse, ebayResponse, temuResponse] = await Promise.all([
        request(app).get('/api/amazon/search').query(searchParams),
        request(app).get('/api/ebay/search').query(searchParams),
        request(app).get('/api/temu/search').query(searchParams)
      ]);

      // All should return 200
      [amazonResponse, ebayResponse, temuResponse].forEach(response => {
        expect(response.status).toBe(200);
        expect(Array.isArray(response.body)).toBe(true);
      });

      // Each provider should have exactly one good match (with OEM)
      const providers = [
        { name: 'amazon', response: amazonResponse },
        { name: 'ebay', response: ebayResponse },
        { name: 'temu', response: temuResponse }
      ];

      providers.forEach(({ name, response }) => {
        const goodItems = response.body.filter(item => item.isMatch === true);
        expect(goodItems.length).toBe(1);
        
        const goodItem = goodItems[0];
        expect(goodItem.matchedOEM).toBe('45022-S9A-000');
        expect(goodItem.confidence).toBeGreaterThanOrEqual(0.90);
        expect(goodItem.source).toBe(name);
        
        // At least one toy item should be rejected
        const toyItems = response.body.filter(item => 
          item.isMatch === false && item.confidence <= 0.20);
        expect(toyItems.length).toBeGreaterThanOrEqual(1);
      });
    });
  });

  describe('Flag Behavior Validation', () => {
    test('should return null vetting fields when OPENAI_VETTING_ENABLED=false', async () => {
      // Temporarily disable vetting
      process.env.OPENAI_VETTING_ENABLED = 'false';
      
      nock('https://real-time-amazon-data.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, amazonFixtureA);
      
      const response = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: oemScenarioA.expected_output.cleanSearch,
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          page: 1
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      
      // All items should have null vetting fields
      response.body.forEach(item => {
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
      });
      
      // Restore vetting flag
      process.env.OPENAI_VETTING_ENABLED = 'true';
    });
  });

  describe('Error Handling and Edge Cases', () => {
    test('should handle empty marketplace results gracefully', async () => {
      nock('https://real-time-amazon-data.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, []); // Empty results
      
      const response = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: 'non-existent-search-term',
          page: 1
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBe(0);
    });

    test('should preserve DTO structure even with vetting errors', async () => {
      // Mock OpenAI Manager to throw error for this test only
      const OpenAIManager = require('../../src/managers/OpenAIManager');
      const originalVetListings = OpenAIManager.vetListings;
      
      OpenAIManager.vetListings.mockRejectedValueOnce(
        new Error('Vetting service temporarily unavailable')
      );
      
      nock('https://real-time-amazon-data.p.rapidapi.com')
        .get('/search')
        .query(true)
        .reply(200, amazonFixtureA);
      
      const response = await request(app)
        .get('/api/amazon/search')
        .query({
          searchClean: oemScenarioA.expected_output.cleanSearch,
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          page: 1
        })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBe(3);
      
      // Should gracefully degrade to null vetting fields
      response.body.forEach(item => {
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('source');
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
      });
      
      // Restore original mock
      OpenAIManager.vetListings.mockImplementation(originalVetListings);
    });
  });
});
