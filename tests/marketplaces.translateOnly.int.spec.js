/**
 * Marketplaces Translate-Only Integration Test
 * 
 * Tests the complete flow with translate-only LLM fallback for Hebrew queries.
 * Covers: English passthrough, Hebrew dict-hit, Hebrew dict-miss with LLM.
 */

const request = require('supertest');

// Mock translatePart before requiring the app
jest.mock('../src/utils/translatePart', () => ({
  translatePartToEnglish: jest.fn()
}));

// Mock OpenAI Responses API (since translatePart uses it)
jest.mock('../src/integrations/OpenAIService', () => ({
  responses: {
    create: jest.fn()
  }
}));

// Set up environment BEFORE requiring the app
process.env.OPENAI_ENABLED = 'true';
process.env.OPENAI_MODE = 'live'; // Use live mode to test real flow
process.env.OPENAI_API_KEY = 'test-key';
process.env.OPENAI_MODEL = 'gpt-4o-mini';
process.env.NODE_ENV = 'test';

const app = require('../app');
const { translatePartToEnglish } = require('../src/utils/translatePart');

describe('POST /api/marketplaces - Translate-Only Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('English queries (passthrough, no LLM)', () => {
    it('returns English cleanSearch without translation', async () => {
      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'turbo' 
        })
        .expect(200);

      // Validate response structure
      expect(res.body).toHaveProperty('cleanSearch');
      expect(res.body).toHaveProperty('parts');
      expect(res.body).toHaveProperty('telemetry');

      // Should use English as-is
      expect(res.body.parts.part).toBe('turbo');
      expect(res.body.cleanSearch).toBe('BMW X5 2020 turbo N55');
      expect(res.body.translated).toBeNull();
      
      // Telemetry should indicate no LLM
      expect(res.body.telemetry.fallbackUsed).toBe(false);
      expect(res.body.telemetry.dictHit).toBe(false);
      expect(res.body.telemetry.language).toBe('en');
      
      // LLM should NOT be called
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });

    it('handles multi-word English queries', async () => {
      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'TOYOTA', 
          model: 'CAMRY', 
          year: 2015, 
          userQuery: 'oil filter' 
        })
        .expect(200);

      expect(res.body.parts.part).toBe('oil filter');
      expect(res.body.cleanSearch).toBe('TOYOTA CAMRY 2015 oil filter');
      expect(res.body.translated).toBeNull();
      expect(res.body.telemetry.fallbackUsed).toBe(false);
      expect(res.body.telemetry.language).toBe('en');
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });
  });

  describe('Hebrew queries with dictionary hit (no LLM)', () => {
    it('uses dictionary translation for "בלמים" (brakes)', async () => {
      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'בלמים' 
        })
        .expect(200);

      // Should use dictionary translation
      expect(res.body.parts.part).toBe('brakes');
      expect(res.body.cleanSearch).toBe('BMW X5 2020 brakes N55');
      expect(res.body.translated).toBeNull(); // Dict hit, not LLM
      
      // Telemetry should show dict hit
      expect(res.body.telemetry.fallbackUsed).toBe(false);
      expect(res.body.telemetry.dictHit).toBe(true);
      expect(res.body.telemetry.language).toBe('he');
      
      // LLM should NOT be called (dict hit)
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });

    it('uses dictionary for "מסנן שמן" (oil filter)', async () => {
      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'TOYOTA', 
          model: 'CAMRY', 
          year: 2015, 
          userQuery: 'מסנן שמן' 
        })
        .expect(200);

      expect(res.body.parts.part).toBe('oil filter');
      expect(res.body.cleanSearch).toBe('TOYOTA CAMRY 2015 oil filter');
      expect(res.body.translated).toBeNull();
      expect(res.body.telemetry.fallbackUsed).toBe(false);
      expect(res.body.telemetry.dictHit).toBe(true);
      expect(res.body.telemetry.language).toBe('he');
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });
  });

  describe('Hebrew queries with dictionary miss (LLM translate-only)', () => {
    it('calls LLM for unknown Hebrew phrase "רפידות בלם מיוחדות"', async () => {
      // Mock LLM to return English translation
      translatePartToEnglish.mockResolvedValue('brake pads');

      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'ALFA ROMEO', 
          model: '159', 
          year: 2009, 
          engine: '939A5000', 
          userQuery: 'רפידות בלם מיוחדות' 
        })
        .expect(200);

      // Should use LLM translation
      expect(res.body.parts.part).toBe('brake pads');
      expect(res.body.cleanSearch).toBe('ALFA ROMEO 159 2009 brake pads 939A5000');
      expect(res.body.translated).toBe('brake pads');
      
      // Telemetry should show LLM usage
      expect(res.body.telemetry.fallbackUsed).toBe(true);
      expect(res.body.telemetry.dictHit).toBe(false);
      expect(res.body.telemetry.language).toBe('he');
      
      // LLM should be called once
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
      expect(translatePartToEnglish).toHaveBeenCalledWith(
        'רפידות בלם מיוחדות',
        { enableLogging: true }
      );
    });

    it('translates complex Hebrew phrase with LLM', async () => {
      translatePartToEnglish.mockResolvedValue('cabin air filter');

      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'מסנן אוויר תא נוסעים' 
        })
        .expect(200);

      expect(res.body.parts.part).toBe('cabin air filter');
      expect(res.body.cleanSearch).toContain('cabin air filter');
      expect(res.body.translated).toBe('cabin air filter');
      expect(res.body.telemetry.fallbackUsed).toBe(true);
      expect(res.body.telemetry.dictHit).toBe(false);
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    });

    it('handles LLM returning multi-word translation', async () => {
      translatePartToEnglish.mockResolvedValue('oil filter');

      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'TOYOTA', 
          model: 'CAMRY', 
          year: 2015, 
          userQuery: 'פילטר של שמן' // Different phrasing
        })
        .expect(200);

      expect(res.body.parts.part).toBe('oil filter');
      expect(res.body.cleanSearch).toBe('TOYOTA CAMRY 2015 oil filter');
      expect(res.body.translated).toBe('oil filter');
      expect(res.body.telemetry.fallbackUsed).toBe(true);
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    });
  });

  describe('LLM error handling', () => {
    it('handles LLM errors gracefully', async () => {
      // Mock LLM to throw error
      translatePartToEnglish.mockRejectedValue(new Error('OpenAI API timeout'));

      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'חלק לא ידוע' 
        })
        .expect(200);

      // Should fallback to original query
      expect(res.body.parts.part).toBe('חלק לא ידוע');
      expect(res.body.cleanSearch).toContain('BMW X5 2020');
      expect(res.body.translated).toBeNull();
      expect(res.body.telemetry.fallbackUsed).toBe(false);
      expect(res.body.telemetry.dictHit).toBe(false);
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    });
  });

  describe('Request tracing', () => {
    it('includes X-Request-ID header in response', async () => {
      const res = await request(app)
        .post('/api/marketplaces')
        .set('X-Request-ID', 'test-123')
        .send({ 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'turbo' 
        })
        .expect(200);

      // Response should include request ID header
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('generates request ID if not provided', async () => {
      const res = await request(app)
        .post('/api/marketplaces')
        .send({ 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'turbo' 
        })
        .expect(200);

      // Response should include auto-generated request ID
      expect(res.headers['x-request-id']).toBeDefined();
      expect(res.headers['x-request-id'].length).toBeGreaterThan(0);
    });
  });
});


