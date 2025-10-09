// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Service - Circuit Breaker Tests
 * Tests circuit breaker state transitions and protection behavior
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
const { responses, getCircuitBreakerState, resetCircuitBreaker } = require('../../src/integrations/OpenAIService');

describe('OpenAIService.circuitBreaker - Circuit Breaker State Management', () => {
  let originalEnv;
  const testBaseUrl = 'https://api.openai.com';
  
  beforeAll(() => {
    originalEnv = { ...process.env };
    // Use fake timers for deterministic breaker state transitions
    jest.useFakeTimers();
  });

  afterAll(() => {
    process.env = originalEnv;
    jest.useRealTimers();
  });

  beforeEach(() => {
    // Reset environment
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_MODE = 'live';
    process.env.OPENAI_API_KEY = 'sk-test-key-12345';
    process.env.OPENAI_BASE_URL = testBaseUrl;
    process.env.OPENAI_TIMEOUT_MS = '5000';
    process.env.OPENAI_RETRIES = '0'; // No retries for cleaner CB testing
    process.env.OPENAI_CB_FAILURE_THRESHOLD = '3'; // Lower threshold for easier testing
    process.env.OPENAI_CB_COOLDOWN_MS = '30000'; // 30s cooldown
    
    // Reset circuit breaker
    resetCircuitBreaker(testBaseUrl);
    
    // Clear mocks
    jest.clearAllMocks();
    
    // Disable net connect
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    jest.clearAllTimers();
  });

  describe('Circuit breaker state transitions', () => {
    test('should start in CLOSED state', () => {
      const state = getCircuitBreakerState(testBaseUrl);
      expect(state).toBe('CLOSED');
    });

    test('should transition to OPEN after threshold failures', async () => {
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      // Create 3 failing requests to hit the threshold
      for (let i = 0; i < 3; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Server error ${i}` } });
      }

      // Execute 3 failing requests
      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
          fail(`Request ${i} should have failed`);
        } catch (error) {
          expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
        }
      }

      // Circuit breaker should now be OPEN
      const state = getCircuitBreakerState(testBaseUrl);
      expect(state).toBe('OPEN');

      // Verify state transition was logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          state: 'OPEN',
          failureCount: 3,
          threshold: 3
        }),
        'openai-cb:state-transition'
      );
    });

    test('should reject requests immediately when OPEN', async () => {
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      // First, trip the breaker with 3 failures
      for (let i = 0; i < 3; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      // Verify breaker is OPEN
      expect(getCircuitBreakerState(testBaseUrl)).toBe('OPEN');

      // Now attempt another request - should be rejected immediately without HTTP call
      try {
        await responses.create(payload);
        fail('Should have been rejected by circuit breaker');
      } catch (error) {
        expect(error.code).toBe('OPENAI_BREAKER_OPEN');
        expect(error.status).toBe(503);
        expect(error.message).toContain('circuit breaker is OPEN');
        expect(error.details.state).toBe('OPEN');
        expect(error.details.failureCount).toBe(3);
      }

      // Verify breaker rejection was logged
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          breakerState: 'OPEN',
          failureCount: 3
        }),
        'openai-service:breaker-open'
      );

      // Verify no HTTP request was made (nock should show no pending mocks)
      expect(nock.isDone()).toBe(true);
    });

    test('should transition to HALF_OPEN after cooldown period', async () => {
      // First, trip the breaker
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      for (let i = 0; i < 3; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      // Verify OPEN state
      expect(getCircuitBreakerState(testBaseUrl)).toBe('OPEN');

      // Fast forward through cooldown period (30 seconds)
      jest.advanceTimersByTime(30000);

      // Check state - should now be HALF_OPEN
      const state = getCircuitBreakerState(testBaseUrl);
      expect(state).toBe('HALF_OPEN');

      // Verify state transition was logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          state: 'HALF_OPEN',
          cooldownMs: 30000
        }),
        'openai-cb:state-transition'
      );
    });

    test('should transition from HALF_OPEN to CLOSED on successful request', async () => {
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      // First, trip the breaker to OPEN
      for (let i = 0; i < 3; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      // Wait for cooldown to reach HALF_OPEN
      jest.advanceTimersByTime(30000);
      expect(getCircuitBreakerState(testBaseUrl)).toBe('HALF_OPEN');

      // Set up successful response
      const mockResponse = { output_text: '{"success": true}' };
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, mockResponse);

      // Make successful request
      const result = await responses.create(payload);
      expect(result.output_text).toBe('{"success": true}');

      // Circuit breaker should now be CLOSED
      const finalState = getCircuitBreakerState(testBaseUrl);
      expect(finalState).toBe('CLOSED');

      // Verify reset transition was logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          state: 'CLOSED',
          resetFailures: true
        }),
        'openai-cb:state-transition'
      );
    });

    test('should transition from HALF_OPEN back to OPEN on failure', async () => {
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      // Trip breaker to OPEN
      for (let i = 0; i < 3; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      // Wait for cooldown to HALF_OPEN
      jest.advanceTimersByTime(30000);
      expect(getCircuitBreakerState(testBaseUrl)).toBe('HALF_OPEN');

      // Set up another failure
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(500, { error: { message: 'Still failing' } });

      // Make failing request
      try {
        await responses.create(payload);
        fail('Should have failed');
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
      }

      // Circuit breaker should be OPEN again
      const finalState = getCircuitBreakerState(testBaseUrl);
      expect(finalState).toBe('OPEN');

      // Verify failure increment was logged
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          state: 'OPEN',
          failureCount: 4, // Original 3 + 1 new failure
          threshold: 3
        }),
        'openai-cb:state-transition'
      );
    });
  });

  describe('Success resets failure count', () => {
    test('should reset failure count on successful request in CLOSED state', async () => {
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      // Make 2 failing requests (under threshold)
      for (let i = 0; i < 2; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 2; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
        }
      }

      // Should still be CLOSED (under threshold)
      expect(getCircuitBreakerState(testBaseUrl)).toBe('CLOSED');

      // Make successful request
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, { output_text: '{"reset": true}' });

      const result = await responses.create(payload);
      expect(result.output_text).toBe('{"reset": true}');

      // Now make another failure - should not immediately trip the breaker
      // since the success reset the count
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(500, { error: { message: 'New error after reset' } });

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
      }

      // Should still be CLOSED (failure count was reset)
      expect(getCircuitBreakerState(testBaseUrl)).toBe('CLOSED');
    });
  });

  describe('Multiple base URLs', () => {
    test('should maintain separate circuit breakers per base URL', async () => {
      const baseUrl1 = 'https://api.openai.com';
      const baseUrl2 = 'https://api.openai.dev';
      
      process.env.OPENAI_BASE_URL = baseUrl1;
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      // Trip breaker for baseUrl1
      for (let i = 0; i < 3; i++) {
        nock(baseUrl1)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      // baseUrl1 should be OPEN
      expect(getCircuitBreakerState(baseUrl1)).toBe('OPEN');
      
      // baseUrl2 should still be CLOSED (independent breaker)
      expect(getCircuitBreakerState(baseUrl2)).toBe('CLOSED');
    });
  });

  describe('Configuration', () => {
    test('should respect custom failure threshold', async () => {
      process.env.OPENAI_CB_FAILURE_THRESHOLD = '5';
      
      // Reset to pick up new config
      resetCircuitBreaker(testBaseUrl);
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      // Make 4 failing requests (under new threshold of 5)
      for (let i = 0; i < 4; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 4; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      // Should still be CLOSED with threshold of 5
      expect(getCircuitBreakerState(testBaseUrl)).toBe('CLOSED');

      // 5th failure should trip the breaker
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(500, { error: { message: 'Error 5' } });

      try {
        await responses.create(payload);
      } catch (error) {
        // Expected failure
      }

      // Now should be OPEN
      expect(getCircuitBreakerState(testBaseUrl)).toBe('OPEN');
    });

    test('should respect custom cooldown period', async () => {
      process.env.OPENAI_CB_COOLDOWN_MS = '10000'; // 10 seconds
      
      // Reset to pick up new config
      resetCircuitBreaker(testBaseUrl);
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      // Trip the breaker
      for (let i = 0; i < 3; i++) {
        nock(testBaseUrl)
          .post('/v1/responses')
          .reply(500, { error: { message: `Error ${i}` } });
      }

      for (let i = 0; i < 3; i++) {
        try {
          await responses.create(payload);
        } catch (error) {
          // Expected failures
        }
      }

      expect(getCircuitBreakerState(testBaseUrl)).toBe('OPEN');

      // Advance by 5 seconds (less than 10s cooldown)
      jest.advanceTimersByTime(5000);
      expect(getCircuitBreakerState(testBaseUrl)).toBe('OPEN'); // Still OPEN

      // Advance by another 5 seconds (total 10s)
      jest.advanceTimersByTime(5000);
      expect(getCircuitBreakerState(testBaseUrl)).toBe('HALF_OPEN'); // Now HALF_OPEN
    });
  });
});
