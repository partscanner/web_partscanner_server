/**
 * eBay Service Tests
 * Tests for the eBay RapidAPI integration including rate limiting, error handling, and parsing
 */

const nock = require('nock');
const fs = require('fs');
const path = require('path');
const { LogCapture } = require('../helpers/logCapture');

// Mock the config before requiring the service
jest.doMock('../../src/config/env', () => ({
  ebay: {
    enabled: true,
    apiKey: 'test-api-key-1234',
    host: 'real-time-ebay-data.p.rapidapi.com',
    baseUrl: 'https://real-time-ebay-data.p.rapidapi.com',
    timeoutMs: 10000,
    retries: 0,
    searchPath: '/ebay_search',
    searchQueryParam: 'q',
    searchLimitParam: 'limit'
  },
  config: {
    features: {
      marketDebug: true,
      ebayHealthCheckEnabled: false,
      ebayRateLimitMinGapMs: 0
    }
  },
  maskKey: (key) => `***${key.slice(-4)}`
}));

// Mock logger to capture actual log calls
const mockLogger = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
};

jest.doMock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

// EbayService will be required fresh in each test to reset circuit breaker state
let EbayService;
const logCapture = new LogCapture();

// Load fixtures
const successFixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, '__fixtures__/search-success.json'), 'utf8')
);
const emptyFixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, '__fixtures__/search-empty.json'), 'utf8')
);
const malformedFixture = fs.readFileSync(
  path.join(__dirname, '__fixtures__/search-malformed.txt'), 'utf8'
);

describe('EbayService', () => {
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
    logCapture.start();
    // Reset global sequence counter
    global.__ebaySeq = 0;
    
    // Reset mock logger calls
    mockLogger.info.mockClear();
    mockLogger.warn.mockClear();
    mockLogger.error.mockClear();
    mockLogger.debug.mockClear();
    
    // Get fresh EbayService instance to reset circuit breaker state
    delete require.cache[require.resolve('../../src/services/EbayService')];
    EbayService = require('../../src/services/EbayService');
  });

  afterEach(() => {
    logCapture.stop();
    nock.cleanAll();
  });

  describe('Single-shot request (no canary)', () => {
    it('should make exactly one request to /ebay_search with correct params', async () => {
      const scope = nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query({
          q: 'iphone',
          limit: '50',
          page: '1',
          tld: 'com'
        })
        .matchHeader('accept', 'application/json')
        .matchHeader('accept-language', 'en-US,en;q=0.9')
        .matchHeader('accept-encoding', 'identity')
        .matchHeader('user-agent', 'curl/8.4.0')
        .matchHeader('x-rapidapi-key', 'test-api-key-1234')
        .matchHeader('x-rapidapi-host', 'real-time-ebay-data.p.rapidapi.com')
        .reply(200, successFixture);

      const result = await EbayService.search({
        cleanSearch: 'iphone',
        country: 'US',
        page: 1
      });

      expect(scope.isDone()).toBe(true);
      expect(result.status).toBe(200);
      expect(result.items.length).toBe(3);
      
      // Verify no additional requests (no canary)
      expect(nock.pendingMocks()).toHaveLength(0);
      
      // Verify sequence logging  
      const sequenceLogs = mockLogger.info.mock.calls.filter(call => 
        call[1] === 'ebay:outbound:start'
      );
      expect(sequenceLogs).toHaveLength(1);
      expect(sequenceLogs[0][0]).toMatchObject({
        provider: 'ebay',
        seq: 1
      });
    });

    it('should not trigger health check during search', async () => {
      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, successFixture);

      await EbayService.search({
        cleanSearch: 'test query',
        country: 'US',
        page: 1
      });

      // Should not find any logs related to health check or canary
      const allLogs = mockLogger.info.mock.calls.concat(mockLogger.warn.mock.calls, mockLogger.debug.mock.calls);
      const healthLogs = allLogs.filter(call => JSON.stringify(call).includes('health'));
      const canaryLogs = allLogs.filter(call => JSON.stringify(call).includes('canary'));
      const iphoneLogs = allLogs.filter(call => JSON.stringify(call).includes('q=iphone'));
      
      expect(healthLogs).toHaveLength(0);
      expect(canaryLogs).toHaveLength(0);
      expect(iphoneLogs).toHaveLength(0);
    });
  });

  describe('Parsing happy-path', () => {
    it('should correctly parse itemSummaries with all field mappings', async () => {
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
      
      // Test first item (has all fields)
      const item1 = result.items[0];
      expect(item1).toMatchObject({
        title: 'Apple iPhone 15 Pro 128GB Natural Titanium Unlocked',
        link: 'https://www.ebay.com/itm/256789123456',
        imageUrl: 'https://i.ebayimg.com/thumbs/images/g/abc123/s-l200.jpg',
        price: '899.99',
        currency: 'USD',
        itemId: '256789123456',
        condition: 'New',
        seller: 'techdeals_official',
        source: 'ebay',
        extractionPath: 'itemSummaries'
      });

      // Test second item (itemWebUrl)
      const item2 = result.items[1];
      expect(item2.link).toBe('https://www.ebay.com/itm/256789123457');
      expect(item2.imageUrl).toBe('https://i.ebayimg.com/thumbs/images/g/def456/s-l200.jpg');

      // Test third item (itemHref, thumbnailImages fallback)
      const item3 = result.items[2];
      expect(item3.link).toBe('/itm/used-iphone-12-64gb-blue-good-condition/256789123458');
      expect(item3.imageUrl).toBe('https://i.ebayimg.com/thumbs/images/g/ghi789/s-l64.jpg');
    });

    it('should filter out items missing title or link', async () => {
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
            itemWebUrl: 'https://ebay.com/itm/124',
            price: { value: '20.00', currency: 'USD' }
          },
          {
            itemId: '125',
            title: 'Missing Link Item',
            // Missing itemWebUrl/itemHref
            price: { value: '30.00', currency: 'USD' }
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

  describe('Empty itemSummaries', () => {
    it('should handle empty itemSummaries gracefully', async () => {
      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, emptyFixture);

      const result = await EbayService.search({
        cleanSearch: 'non-existent-product',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(200);
      expect(result.items).toEqual([]);
      
      // Should log the empty result
      const extractLogs = mockLogger.warn.mock.calls.filter(call => 
        call[1] === 'ebay-service:extract:no-itemSummaries'
      );
      expect(extractLogs.length).toBeGreaterThan(0);
    });
  });

  describe('401 Unauthorized', () => {
    it('should handle 401 with proper error logging', async () => {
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
      
      // Verify error hint logging
      const errorLogs = mockLogger.error.mock.calls.filter(call => 
        call[1] === '[DEBUG] eBay RapidAPI error response' &&
        call[0].hint === '401: Invalid API key or eBay endpoints not included in subscription'
      );
      expect(errorLogs.length).toBeGreaterThan(0);
    });
  });

  describe('403 Forbidden', () => {
    it('should handle 403 with proper error logging', async () => {
      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(403, { error: 'Forbidden' });

      const result = await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(403);
      expect(result.items).toEqual([]);
      
      // Verify error hint logging
      const errorLogs = mockLogger.error.mock.calls.filter(call => 
        call[1] === '[DEBUG] eBay RapidAPI error response' &&
        call[0].hint === '403: Wrong key, subscription issue, or host/header mismatch'
      );
      expect(errorLogs.length).toBeGreaterThan(0);
    });
  });

  describe('429 Rate Limited', () => {
    it('should handle 429 with rate limit headers logged', async () => {
      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(429, { error: 'Too Many Requests' }, {
          'x-ratelimit-requests-limit': '60',
          'x-ratelimit-requests-remaining': '0',
          'retry-after': '60'
        });

      const result = await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(429);
      expect(result.items).toEqual([]);
      
      // Verify rate limit headers are logged
      const rateLimitLogs = mockLogger.debug.mock.calls.filter(call => 
        call[1] === 'ebay-service:debug:response' &&
        call[0].headers && call[0].headers.ratelimitLimit
      );
      expect(rateLimitLogs.length).toBeGreaterThan(0);
      
      // Verify 429 hint
      const hintLogs = mockLogger.error.mock.calls.filter(call => 
        call[1] === '[DEBUG] eBay RapidAPI error response' &&
        call[0].hint === '429: Rate limit exceeded - wait and retry'
      );
      expect(hintLogs.length).toBeGreaterThan(0);
    });
  });

  describe('Malformed JSON body', () => {
    it('should handle non-JSON response gracefully', async () => {
      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, malformedFixture, {
          'content-type': 'text/html'
        });

      const result = await EbayService.search({
        cleanSearch: 'test',
        country: 'US',
        page: 1
      });

      expect(result.status).toBe(200);
      expect(result.items).toEqual([]);
      
      // Should log JSON parse failure
      const parseErrorLogs = mockLogger.warn.mock.calls.filter(call => 
        call[1] === 'ebay-service:debug:json-parse-failed'
      );
      expect(parseErrorLogs.length).toBeGreaterThan(0);
    });
  });

  describe('Query param lock', () => {
    it('should always use q parameter (not query)', async () => {
      const scope = nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(query => {
          // Verify it uses 'q' and not 'query'
          expect(query.q).toBe('test search');
          expect(query.query).toBeUndefined();
          expect(query.limit).toBe('50');
          expect(query.page).toBe('1');
          expect(query.tld).toBe('com');
          return true;
        })
        .reply(200, emptyFixture);

      await EbayService.search({
        cleanSearch: 'test search',
        country: 'US',
        page: 1
      });

      expect(scope.isDone()).toBe(true);
    });
  });

  describe('Pacing/rate limiter', () => {
    it('should call paceEbay function before each request', async () => {
      nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(true)
        .reply(200, emptyFixture);

      await EbayService.search({ cleanSearch: 'test', country: 'US', page: 1 });
      
      // Verify that paceEbay was called by checking the global state was set
      expect(global.lastEbayRequestAt).toBeDefined();
      expect(global.lastEbayRequestAt).toBeGreaterThan(0);
    });
  });

  describe('Health endpoint manual & lightweight', () => {
    it('should not run health check when disabled (default)', async () => {
      // Health checks disabled (default)
      const result = await EbayService.health();
      
      expect(result.status).toBe('unhealthy');
      expect(result.details.canaryResults).toBe('failed');
      
      // Should not have made any HTTP requests
      expect(nock.pendingMocks()).toHaveLength(0);
    });
  });

  describe('Default behavior verification', () => {
    it('should use default limit of 50 for regular searches', async () => {
      const scope = nock('https://real-time-ebay-data.p.rapidapi.com')
        .get('/ebay_search')
        .query(query => {
          expect(query.limit).toBe('50'); // Default limit
          expect(query.q).toBeDefined();
          expect(query.page).toBe('1');
          expect(query.tld).toBe('com');
          return true;
        })
        .reply(200, emptyFixture);

      await EbayService.search({ cleanSearch: 'test', country: 'US', page: 1 });
      
      expect(scope.isDone()).toBe(true);
    });
  });
});
