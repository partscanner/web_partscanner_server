/**
 * eBay Service Simplified Tests
 * Focus on core functionality without complex mocking
 */

const nock = require('nock');
const fs = require('fs');
const path = require('path');

// Load fixtures
const successFixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, '__fixtures__/search-success.json'), 'utf8')
);
const emptyFixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, '__fixtures__/search-empty.json'), 'utf8')
);

describe('eBay Service Core Functionality', () => {
  let originalEnv;
  
  beforeAll(() => {
    originalEnv = { ...process.env };
    process.env.MARKET_DEBUG = 'true';
    process.env.MARKET_EBAY_ENABLED = 'true';
    process.env.EBAY_HEALTHCHECK_ENABLED = 'false';
    process.env.EBAY_RATELIMIT_MIN_GAP_MS = '0';
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  beforeEach(() => {
    nock.cleanAll();
    // Reset global sequence counter
    global.__ebaySeq = 0;
    global.lastEbayRequestAt = 0;
  });

  afterEach(() => {
    nock.cleanAll();
  });

  describe('Basic Request Flow', () => {
    it('should make a single request with correct parameters', async () => {
      // Fresh require to avoid circuit breaker state
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      const scope = nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query({
          q: 'test query',
          limit: '50',
          page: '1',
          tld: 'com'
        })
        .reply(200, successFixture);

      const result = await EbayService.search({
        cleanSearch: 'test query',
        country: 'US',
        page: 1
      });

      expect(scope.isDone()).toBe(true);
      expect(result.status).toBe(200);
      expect(result.items.length).toBe(3);
    });

    it('should handle empty responses correctly', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, emptyFixture);

      const result = await EbayService.search({
        cleanSearch: 'nonexistent',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(200);
      expect(result.items).toEqual([]);
    });
  });

  describe('Response Parsing', () => {
    it('should correctly parse itemSummaries with field mapping', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, successFixture);

      const result = await EbayService.search({
        cleanSearch: 'iphone',
        country: 'US',
        page: 1
      });

      expect(result.items).toHaveLength(3);
      
      // Check field mapping
      const item1 = result.items[0];
      expect(item1).toMatchObject({
        title: 'Apple iPhone 15 Pro 128GB Natural Titanium Unlocked',
        link: 'https://www.ebay.com/itm/256789123456',
        imageUrl: 'https://i.ebayimg.com/thumbs/images/g/abc123/s-l200.jpg',
        price: '899.99',
        currency: 'USD',
        source: 'ebay',
        extractionPath: 'itemSummaries'
      });

      // Test different link sources
      const item3 = result.items[2]; // Uses itemHref and thumbnailImages
      expect(item3.link).toBe('/itm/used-iphone-12-64gb-blue-good-condition/256789123458');
      expect(item3.imageUrl).toBe('https://i.ebayimg.com/thumbs/images/g/ghi789/s-l64.jpg');
    });

    it('should filter items missing required fields', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      const incompleteFixture = {
        ...successFixture,
        itemSummaries: [
          {
            itemId: '123',
            title: 'Valid Item',
            itemWebUrl: 'https://ebay.com/itm/123',
            price: { value: '10.00', currency: 'USD' }
          },
          {
            itemId: '124',
            // Missing title
            itemWebUrl: 'https://ebay.com/itm/124'
          },
          {
            itemId: '125',
            title: 'Missing Link Item'
            // Missing link
          }
        ]
      };

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, incompleteFixture);

      const result = await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      // Should only return the valid item
      expect(result.items).toHaveLength(1);
      expect(result.items[0].title).toBe('Valid Item');
    });
  });

  describe('Error Response Handling', () => {
    it('should handle 401 responses', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(401, { error: 'Unauthorized' });

      const result = await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(401);
      expect(result.items).toEqual([]);
    });

    it('should handle malformed JSON responses', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, '<html>Error page</html>', {
          'content-type': 'text/html'
        });

      const result = await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(200);
      expect(result.items).toEqual([]);
    });
  });

  describe('Request Parameters', () => {
    it('should use q parameter instead of query', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      const scope = nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(query => {
          expect(query.q).toBe('brake pads');
          expect(query.query).toBeUndefined();
          expect(query.limit).toBe('50');
          expect(query.page).toBe('1');
          expect(query.tld).toBe('com');
          return true;
        })
        .reply(200, emptyFixture);

      await EbayService.search({
        cleanSearch: 'brake pads',
        country: 'US',
        page: 1
      });

      expect(scope.isDone()).toBe(true);
    });
  });

  describe('Sequence Tracking', () => {
    it('should increment global sequence counter', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, emptyFixture);

      // Reset counter
      global.__ebaySeq = 0;

      await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(global.__ebaySeq).toBe(1);
    });
  });

  describe('Rate Limiting State', () => {
    it('should update last request timestamp', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, emptyFixture);

      const beforeTime = Date.now();
      
      await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(global.lastEbayRequestAt).toBeGreaterThanOrEqual(beforeTime);
      expect(global.lastEbayRequestAt).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('Health Check Behavior', () => {
    it('should return unhealthy when health checks disabled', async () => {
      delete require.cache[require.resolve('../../src/services/EbayService')];
      const EbayService = require('../../src/services/EbayService');

      const result = await EbayService.health();

      expect(result.status).toBe('unhealthy');
      expect(result.details.canaryResults).toBe('failed');
      
      // Should not make any HTTP requests when disabled
      expect(nock.pendingMocks()).toHaveLength(0);
    });
  });
});
