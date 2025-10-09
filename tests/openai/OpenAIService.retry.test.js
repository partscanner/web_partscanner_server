// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Service - Retry Logic Tests
 * Tests retry behavior with fake timers and backoff strategies
 * 
 * @jest-environment node
 */

// Set up environment before any imports
process.env.OPENAI_API_KEY = 'sk-test-key-12345';
process.env.OPENAI_MODE = 'live';

const nock = require('nock');
const { AppError } = require('../../src/errors/AppError');

// Mock logger
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

// Import after mocking
const { responses, resetCircuitBreaker } = require('../../src/integrations/OpenAIService');

describe('OpenAIService.retry - Retry Logic with Fake Timers', () => {
  let originalEnv;
  const testBaseUrl = 'https://api.openai.com';
  
  beforeAll(() => {
    originalEnv = { ...process.env };
    // Use fake timers for deterministic testing
    jest.useFakeTimers();
  });

  afterAll(() => {
    process.env = originalEnv;
    jest.useRealTimers();
  });

  beforeEach(() => {
    // Reset environment for each test
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_MODE = 'live';
    process.env.OPENAI_API_KEY = 'sk-test-key-12345';
    process.env.OPENAI_BASE_URL = testBaseUrl;
    process.env.OPENAI_TIMEOUT_MS = '5000';
    process.env.OPENAI_RETRIES = '2'; // 1 initial + 2 retries = 3 total attempts
    
    // Reset circuit breaker
    resetCircuitBreaker(testBaseUrl);
    
    // Clear mock calls
    jest.clearAllMocks();
    
    // Disable net connect
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    jest.clearAllTimers();
  });

  describe('Retry on retryable errors', () => {
    test('should retry on 429 with Retry-After header', async () => {
      const mockResponse = { output_text: '{"success": true}' };
      
      // First request: 429 with Retry-After
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(429, { error: { message: 'Rate limited' } }, {
          'Retry-After': '2' // 2 seconds
        });
      
      // Second request: success
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, mockResponse);

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      // Start the request (won't complete until we advance timers)
      const responsePromise = responses.create(payload);
      
      // Fast forward through the Retry-After delay
      await jest.advanceTimersByTime(2000); // 2 seconds
      
      const result = await responsePromise;

      expect(result).toMatchObject({
        output_text: '{"success": true}',
        attempt: 2
      });

      // Verify retry-after was logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          retryAfterMs: 2000
        }),
        'openai-service:retry-after-wait'
      );
    });

    test('should respect Retry-After bounds (300ms - 5s)', async () => {
      // Test with very small Retry-After
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(429, { error: { message: 'Rate limited' } }, {
          'Retry-After': '0.1' // 100ms, should be clamped to 300ms
        });
      
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, { output_text: '{}' });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      const responsePromise = responses.create(payload);
      
      // Should wait at least 300ms (the minimum bound)
      await jest.advanceTimersByTime(300);
      
      await responsePromise;

      // Verify minimum bound was applied
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          retryAfterMs: 300 // Minimum bound applied
        }),
        'openai-service:retry-after-wait'
      );
    });

    test('should retry on 5xx errors with exponential backoff', async () => {
      const mockResponse = { output_text: '{"recovered": true}' };
      
      // First request: 500 error
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(500, { error: { message: 'Internal server error' } });
      
      // Second request: 503 error
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(503, { error: { message: 'Service unavailable' } });
      
      // Third request: success
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, mockResponse);

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      const responsePromise = responses.create(payload);
      
      // Fast forward through exponential backoff
      // First retry: 200ms backoff
      await jest.advanceTimersByTime(200);
      
      // Second retry: 400ms backoff
      await jest.advanceTimersByTime(400);
      
      const result = await responsePromise;

      expect(result).toMatchObject({
        output_text: '{"recovered": true}',
        attempt: 3 // Third attempt succeeded
      });

      // Verify backoff was logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          attempt: 2,
          maxAttempts: 3,
          backoffMs: 200
        }),
        'openai-service:retry-backoff'
      );

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          attempt: 3,
          maxAttempts: 3,
          backoffMs: 400
        }),
        'openai-service:retry-backoff'
      );
    });

    test('should retry on network errors', async () => {
      const mockResponse = { output_text: '{"network_recovered": true}' };
      
      // First request: network error
      nock(testBaseUrl)
        .post('/v1/responses')
        .replyWithError(new Error('ECONNRESET'));
      
      // Second request: success
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, mockResponse);

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      const responsePromise = responses.create(payload);
      
      // Fast forward through backoff
      await jest.advanceTimersByTime(200);
      
      const result = await responsePromise;

      expect(result).toMatchObject({
        output_text: '{"network_recovered": true}',
        attempt: 2
      });
    });
  });

  describe('No retry on non-retryable errors', () => {
    test('should not retry on 4xx errors (except 429)', async () => {
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(400, { error: { message: 'Bad request' } });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      try {
        await responses.create(payload);
        fail('Should have thrown an error');
      } catch (error) {
        expect(error.code).toBe('OPENAI_ERROR');
        expect(error.status).toBe(400);
      }

      // Verify no retry was attempted
      expect(mockLogger.debug).not.toHaveBeenCalledWith(
        expect.objectContaining({ backoffMs: expect.any(Number) }),
        'openai-service:retry-backoff'
      );

      // Should have only one attempt
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          attempt: 1,
          maxAttempts: 3
        }),
        'openai-service:attempt-failed'
      );
    });

    test('should not retry on 422 validation errors', async () => {
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(422, { error: { message: 'Validation failed' } });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('OPENAI_ERROR');
        expect(error.status).toBe(422);
      }

      // Verify no backoff logging
      expect(mockLogger.debug).not.toHaveBeenCalledWith(
        expect.objectContaining({ backoffMs: expect.any(Number) }),
        'openai-service:retry-backoff'
      );
    });
  });

  describe('Retry exhaustion', () => {
    test('should fail after max retries exhausted', async () => {
      process.env.OPENAI_RETRIES = '1'; // Only 1 retry, 2 total attempts
      
      // Both requests fail with 500
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(500, { error: { message: 'Server error' } })
        .post('/v1/responses')
        .reply(500, { error: { message: 'Server error' } });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      const responsePromise = responses.create(payload);
      
      // Fast forward through backoff
      await jest.advanceTimersByTime(200);
      
      try {
        await responsePromise;
        fail('Should have thrown an error');
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
        expect(error.details.attempts).toBe(2);
      }

      // Verify final failure was logged
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          attempts: 2,
          latencyMs: expect.any(Number)
        }),
        'openai-service:final-failure'
      );
    });
  });

  describe('Exponential backoff calculation', () => {
    test('should apply correct backoff delays', async () => {
      // Test with multiple 5xx errors to verify backoff progression
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(500, { error: { message: 'Error 1' } })
        .post('/v1/responses')
        .reply(500, { error: { message: 'Error 2' } })
        .post('/v1/responses')
        .reply(200, { output_text: '{"final_success": true}' });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      const responsePromise = responses.create(payload);
      
      // First backoff: 200ms (200 * 2^0)
      await jest.advanceTimersByTime(200);
      
      // Second backoff: 400ms (200 * 2^1)
      await jest.advanceTimersByTime(400);
      
      const result = await responsePromise;
      expect(result.output_text).toBe('{"final_success": true}');

      // Verify correct backoff values were logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({ backoffMs: 200 }),
        'openai-service:retry-backoff'
      );

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({ backoffMs: 400 }),
        'openai-service:retry-backoff'
      );
    });

    test('should cap backoff at maximum delay', async () => {
      // Set high retry count to test cap
      process.env.OPENAI_RETRIES = '5';
      
      // Create enough failures to test the cap
      for (let i = 0; i < 6; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      const responsePromise = responses.create(payload);
      
      // Advance through several backoffs
      for (let i = 0; i < 6; i++) {
        const expectedDelay = Math.min(200 * Math.pow(2, i), 1500); // Cap at 1500ms
        await jest.advanceTimersByTime(expectedDelay);
      }
      
      try {
        await responsePromise;
      } catch (error) {
        // Expected to fail after exhausting retries
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
      }

      // Verify cap was applied for later attempts
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({ backoffMs: 1500 }), // Maximum cap
        'openai-service:retry-backoff'
      );
    });
  });
});
