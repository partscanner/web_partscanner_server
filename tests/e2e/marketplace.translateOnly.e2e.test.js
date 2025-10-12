/**
 * Marketplace Translate-Only E2E Tests
 * 
 * Tests complete flow from POST /api/marketplaces with Hebrew dict-miss
 * through LLM translate-only to provider calls with translated cleanSearch.
 * 
 * @jest-environment node
 */

// Mock translatePart before any imports
jest.mock('../../src/utils/translatePart', () => ({
  translatePartToEnglish: jest.fn()
}));

// Mock provider services to avoid real API calls
jest.mock('../../src/services/AmazonService', () => ({
  search: jest.fn()
}));

jest.mock('../../src/services/EbayService', () => ({
  search: jest.fn()
}));

jest.mock('../../src/services/MadeInChinaService', () => ({
  search: jest.fn()
}));

// Set environment BEFORE importing app
process.env.OPENAI_ENABLED = 'true';
process.env.OPENAI_MODE = 'live';
process.env.OPENAI_API_KEY = 'test-openai-key';
process.env.OPENAI_MODEL = 'gpt-4o-mini';
process.env.NODE_ENV = 'test';

// Enable all markets
process.env.MARKET_AMAZON_ENABLED = 'true';
process.env.MARKET_EBAY_ENABLED = 'true';
process.env.MARKET_MADE_IN_CHINA_ENABLED = 'true';
process.env.MARKET_AMAZON_API_KEY = 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = 'test-ebay-key';
process.env.MARKET_MADE_IN_CHINA_API_KEY = 'test-mic-key';

const request = require('supertest');
const app = require('../../app');
const { translatePartToEnglish } = require('../../src/utils/translatePart');
const AmazonService = require('../../src/services/AmazonService');
const EbayService = require('../../src/services/EbayService');
const MadeInChinaService = require('../../src/services/MadeInChinaService');

describe('POST /api/marketplaces - Hebrew Dict-Miss E2E', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock provider responses with sample items
    AmazonService.search.mockResolvedValue({
      status: 200,
      raw: {},
      items: [
        {
          title: 'Brake Pads for Alfa Romeo 159',
          price: '49.99',
          currency: 'USD',
          url: 'https://example.com/brake-pads',
          image: 'https://example.com/image.jpg',
          id: 'amz-123',
          source: 'amazon'
        }
      ],
      telemetry: { latency: 100, itemCount: 1 }
    });

    EbayService.search.mockResolvedValue({
      status: 200,
      raw: {},
      items: [
        {
          title: 'Genuine Brake Pads Alfa Romeo 159',
          price: '45.00',
          currency: 'USD',
          url: 'https://example.com/brake-pads-ebay',
          image: 'https://example.com/image2.jpg',
          id: 'ebay-456',
          source: 'ebay'
        }
      ],
      telemetry: { latency: 150, itemCount: 1 }
    });

    MadeInChinaService.search.mockResolvedValue({
      status: 200,
      raw: {},
      items: [
        {
          title: 'Brake Pads Compatible with Alfa Romeo',
          price: '29.99',
          currency: 'USD',
          url: 'https://example.com/brake-pads-mic',
          image: 'https://example.com/image3.jpg',
          id: 'mic-789',
          source: 'madeinchina'
        }
      ],
      telemetry: { latency: 200, itemCount: 1 }
    });
  });

  it('translates Hebrew dict-miss query and calls providers with English cleanSearch', async () => {
    // Mock LLM to return English translation
    translatePartToEnglish.mockResolvedValue('brake pads');

    const res = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'ALFA ROMEO',
        model: '159',
        year: 2009,
        engine: '939A5000',
        userQuery: 'רפידות בלם מיוחדות' // Not in dictionary
      })
      .expect(200);

    // 1. Verify LLM was called for translation
    expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    expect(translatePartToEnglish).toHaveBeenCalledWith(
      'רפידות בלם מיוחדות',
      { enableLogging: true }
    );

    // 2. Verify cleanSearch contains translated term
    expect(res.body.cleanSearch).toBe('ALFA ROMEO 159 2009 brake pads 939A5000');
    expect(res.body.parts.part).toBe('brake pads');
    expect(res.body.translated).toBe('brake pads');

    // 3. Verify telemetry shows LLM usage
    expect(res.body.telemetry.fallbackUsed).toBe(true);
    expect(res.body.telemetry.dictHit).toBe(false);
    expect(res.body.telemetry.language).toBe('he');

    // 4. Verify providers were called with translated cleanSearch
    expect(AmazonService.search).toHaveBeenCalledTimes(1);
    expect(AmazonService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        cleanSearch: 'ALFA ROMEO 159 2009 brake pads 939A5000',
        country: 'US',
        page: 1
      })
    );

    expect(EbayService.search).toHaveBeenCalledTimes(1);
    expect(EbayService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        cleanSearch: 'ALFA ROMEO 159 2009 brake pads 939A5000'
      })
    );

    expect(MadeInChinaService.search).toHaveBeenCalledTimes(1);
    expect(MadeInChinaService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        cleanSearch: 'ALFA ROMEO 159 2009 brake pads 939A5000'
      })
    );

    // 5. Verify aggregated results contain items from all providers
    expect(res.body.results).toBeDefined();
    expect(res.body.results.amazon).toBeDefined();
    expect(res.body.results.ebay).toBeDefined();
    expect(res.body.results.madeinchina).toBeDefined();

    // 6. Verify items are present
    expect(res.body.results.amazon.items.length).toBeGreaterThan(0);
    expect(res.body.results.ebay.items.length).toBeGreaterThan(0);
    expect(res.body.results.madeinchina.items.length).toBeGreaterThan(0);
  });

  it('handles complex Hebrew phrase with multi-word translation', async () => {
    translatePartToEnglish.mockResolvedValue('cabin air filter');

    const res = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'BMW',
        model: 'X5',
        year: 2020,
        userQuery: 'מסנן אוויר תא נוסעים' // Complex phrase
      })
      .expect(200);

    // Verify translation happened
    expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    expect(res.body.cleanSearch).toBe('BMW X5 2020 cabin air filter');
    expect(res.body.parts.part).toBe('cabin air filter');
    expect(res.body.translated).toBe('cabin air filter');
    expect(res.body.telemetry.fallbackUsed).toBe(true);

    // Verify providers were called with correct cleanSearch
    expect(AmazonService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        cleanSearch: 'BMW X5 2020 cabin air filter'
      })
    );
  });

  it('English query bypasses LLM and calls providers directly', async () => {
    const res = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'BMW',
        model: 'X5',
        year: 2020,
        userQuery: 'turbo'
      })
      .expect(200);

    // Verify NO LLM call
    expect(translatePartToEnglish).not.toHaveBeenCalled();
    
    // Verify English cleanSearch
    expect(res.body.cleanSearch).toBe('BMW X5 2020 turbo');
    expect(res.body.parts.part).toBe('turbo');
    expect(res.body.translated).toBeNull();
    expect(res.body.telemetry.fallbackUsed).toBe(false);
    expect(res.body.telemetry.language).toBe('en');

    // Verify providers were called
    expect(AmazonService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        cleanSearch: 'BMW X5 2020 turbo'
      })
    );
  });

  it('Hebrew dict-hit bypasses LLM and calls providers with dict translation', async () => {
    const res = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'BMW',
        model: 'X5',
        year: 2020,
        userQuery: 'בלמים' // Dictionary entry for "brakes"
      })
      .expect(200);

    // Verify NO LLM call (dict hit)
    expect(translatePartToEnglish).not.toHaveBeenCalled();
    
    // Verify dictionary translation used
    expect(res.body.cleanSearch).toBe('BMW X5 2020 brakes');
    expect(res.body.parts.part).toBe('brakes');
    expect(res.body.translated).toBeNull();
    expect(res.body.telemetry.fallbackUsed).toBe(false);
    expect(res.body.telemetry.dictHit).toBe(true);
    expect(res.body.telemetry.language).toBe('he');

    // Verify providers were called with dict-translated cleanSearch
    expect(AmazonService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        cleanSearch: 'BMW X5 2020 brakes'
      })
    );
  });

  it('handles LLM errors gracefully and still calls providers', async () => {
    // Mock LLM to throw error
    translatePartToEnglish.mockRejectedValue(new Error('OpenAI API timeout'));

    const res = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'BMW',
        model: 'X5',
        year: 2020,
        userQuery: 'חלק לא ידוע' // Unknown Hebrew
      })
      .expect(200);

    // Should still succeed with fallback
    expect(res.body.cleanSearch).toContain('BMW X5 2020');
    expect(res.body.telemetry.fallbackUsed).toBe(false);
    
    // Providers should still be called
    expect(AmazonService.search).toHaveBeenCalledTimes(1);
  });

  it('includes correlation ID in provider calls', async () => {
    translatePartToEnglish.mockResolvedValue('brake pads');

    const res = await request(app)
      .post('/api/marketplaces')
      .set('X-Request-ID', 'test-correlation-123')
      .send({
        maker: 'ALFA ROMEO',
        model: '159',
        year: 2009,
        userQuery: 'רפידות בלם'
      })
      .expect(200);

    // Verify correlation ID was passed to providers
    expect(AmazonService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        correlationId: expect.any(String)
      })
    );

    expect(EbayService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        correlationId: expect.any(String)
      })
    );

    expect(MadeInChinaService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        correlationId: expect.any(String)
      })
    );

    // Verify response includes request ID
    expect(res.headers['x-request-id']).toBeDefined();
  });
});


