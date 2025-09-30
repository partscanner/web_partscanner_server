/**
 * Marketplaces Translation Integration Test
 * 
 * Tests the complete flow from Hebrew input through LLM translation to marketplace search.
 * Uses Supertest for E2E integration testing with mocked OpenAI adapter.
 */

const request = require('supertest');

// Mock the openaiAdapter before requiring the app
jest.mock('../src/utils/openaiAdapter', () => {
  const actual = jest.requireActual('../src/utils/openaiAdapter');
  return {
    ...actual,
    translateHebrew: jest.fn()
  };
});

// Set up environment BEFORE requiring the app
process.env.OPENAI_ENABLED = 'true';
process.env.OPENAI_MODE = 'mock';
process.env.OPENAI_API_KEY = 'test-key';
process.env.OPENAI_MODEL = ' gpt-4o'; // With leading space to test trimming
process.env.NODE_ENV = 'test';

const app = require('../app');
const { translateHebrew } = require('../src/utils/openaiAdapter');

describe('Marketplaces /api/marketplaces – Hebrew → English integration', () => {
  beforeEach(() => {
    // Reset and configure mock for each test
    translateHebrew.mockReset();
    translateHebrew.mockResolvedValue({
      translated: 'turbo',
      language: 'he',
      usedLLM: true,
      confidence: 0.85
    });
  });

  it('returns English cleanSearch/parts.part/translated when input is Hebrew', async () => {
    const res = await request(app)
      .post('/api/marketplaces')
      .send({ 
        maker: 'BMW', 
        model: 'X5', 
        year: 2020, 
        engine: 'N55', 
        userQuery: 'טורבו' 
      })
      .expect(200);

    // Validate response structure
    expect(res.body).toHaveProperty('translated');
    expect(res.body).toHaveProperty('parts');
    expect(res.body).toHaveProperty('cleanSearch');
    expect(res.body).toHaveProperty('telemetry');

    // Validate translation
    expect(res.body.translated).toBe('turbo');
    expect(res.body.parts.part).toBe('turbo');
    expect(res.body.cleanSearch).toBe('BMW X5 2020 turbo N55');
    
    // Validate telemetry
    expect(res.body.telemetry.fallbackUsed).toBe(true);
    expect(res.body.telemetry.language).toBe('he');
    
    // Verify adapter was called
    expect(translateHebrew).toHaveBeenCalledTimes(1);
    const [text, meta] = translateHebrew.mock.calls[0];
    expect(text).toMatch(/טורבו/);
    expect(meta.engine).toBe('N55');
  });

  it('skips translation for English input', async () => {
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

    // Should not use LLM for English
    expect(res.body.translated).toBeNull();
    expect(res.body.parts.part).toBe('turbo');
    expect(res.body.cleanSearch).toBe('BMW X5 2020 turbo N55');
    
    // Telemetry should indicate no LLM
    expect(res.body.telemetry.fallbackUsed).toBe(false);
    expect(res.body.telemetry.language).toBe('en');
    
    // Adapter should NOT be called for English
    expect(translateHebrew).not.toHaveBeenCalled();
  });

  it('handles adapter errors gracefully', async () => {
    // Mock adapter to throw error
    translateHebrew.mockRejectedValue(new Error('OpenAI API error'));

    const res = await request(app)
      .post('/api/marketplaces')
      .send({ 
        maker: 'BMW', 
        model: 'X5', 
        year: 2020, 
        engine: 'N55', 
        userQuery: 'טורבו' 
      })
      .expect(200);

    // Should still return a valid response with original term
    expect(res.body).toHaveProperty('cleanSearch');
    expect(res.body.telemetry.fallbackUsed).toBe(false);
  });
});
