// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Service - Transport Layer Tests
 * Tests basic HTTP transport functionality, error mapping, and secret redaction
 * 
 * @jest-environment node
 */

// Set up environment before any imports
process.env.OPENAI_API_KEY = 'sk-test-key-12345';
process.env.OPENAI_MODE = 'live';

const nock = require('nock');
const { AppError } = require('../../src/errors/AppError');

// Mock logger to capture redaction behavior  
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

// Mock the logger module
jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

// Import after mocking
const { responses, resetCircuitBreaker } = require('../../src/integrations/OpenAIService');

describe('OpenAIService.transport - HTTP Transport Tests', () => {
  let originalEnv;
  const testBaseUrl = 'https://api.openai.com';
  
  beforeAll(() => {
    originalEnv = { ...process.env };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  beforeEach(() => {
    // Reset environment for each test
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_MODE = 'live';
    process.env.OPENAI_API_KEY = 'sk-test-key-12345';
    process.env.OPENAI_BASE_URL = testBaseUrl;
    process.env.OPENAI_TIMEOUT_MS = '5000';
    process.env.OPENAI_RETRIES = '1';
    
    // Reset circuit breaker
    resetCircuitBreaker(testBaseUrl);
    
    // Clear mock calls
    jest.clearAllMocks();
    
    // Disable net connect except localhost
    nock.disableNetConnect();
    nock.enableNetConnect('127.0.0.1');
  });

  afterEach(() => {
    nock.cleanAll();
  });

  describe('Live mode - successful requests', () => {
    test('should make successful request and redact secrets in logs', async () => {
      const mockResponse = {
        id: 'resp_test',
        model: 'gpt-4',
        output_text: '{"partNumber": "ABC-123"}',
        usage: { total_tokens: 150 }
      };

      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, mockResponse);

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema', json_schema: { type: 'object' } },
        input: 'Test input',
        // temperature: 0.1
      };

      const result = await responses.create(payload);

      // Verify response structure
      expect(result).toMatchObject({
        id: 'resp_test',
        model: 'gpt-4',
        output_text: '{"partNumber": "ABC-123"}',
        usage: { total_tokens: 150 },
        latencyMs: expect.any(Number),
        attempt: 1
      });

      // Verify secrets are redacted in logs
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: expect.objectContaining({
            'Authorization': 'Bearer ***REDACTED***'
          })
        }),
        'openai-transport:request'
      );

      // Verify success log
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 200,
          model: 'gpt-4',
          attempt: 1,
          latencyMs: expect.any(Number),
          usage: { total_tokens: 150 }
        }),
        'openai-service:success'
      );
    });

    test('should include correlation ID in logs when provided', async () => {
      const mockResponse = { output_text: '{}' };
      const correlationId = 'test-correlation-123';

      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(200, mockResponse);

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test',
        headers: { 'x-correlation-id': correlationId }
      };

      await responses.create(payload);

      // Check that correlation ID is included in logs
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          correlationId: correlationId
        }),
        expect.any(String)
      );

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          correlationId: correlationId
        }),
        'openai-service:success'
      );
    });

    test('should include OpenAI-Organization header when OPENAI_ORG_ID is set', async () => {
      process.env.OPENAI_ORG_ID = 'org-test123';
      
      nock(testBaseUrl)
        .post('/v1/responses', body => {
          // We can't easily inspect headers with nock, so we'll just verify the request succeeds
          return true;
        })
        .matchHeader('OpenAI-Organization', 'org-test123')
        .reply(200, { output_text: '{}' });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      const result = await responses.create(payload);
      expect(result.output_text).toBe('{}');
    });
  });

  describe('Error mapping and status codes', () => {
    test('should map 401 to AppError.OPENAI_AUTH_FAILED', async () => {
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(401, { error: { message: 'Invalid API key' } });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      await expect(responses.create(payload)).rejects.toThrow(AppError);
      
      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('OPENAI_AUTH_FAILED');
        expect(error.status).toBe(401);
        expect(error.message).toContain('authentication failed');
      }
    });

    test('should map 429 to AppError.UPSTREAM_RATE_LIMITED', async () => {
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(429, { error: { message: 'Rate limit exceeded' } });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_RATE_LIMITED');
        expect(error.status).toBe(429);
        expect(error.message).toContain('rate limit exceeded');
      }
    });

    test('should map 5xx to AppError.UPSTREAM_UNAVAILABLE', async () => {
      nock(testBaseUrl)
        .post('/v1/responses')
        .reply(503, { error: { message: 'Service unavailable' } });

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
        expect(error.status).toBe(503);
        expect(error.message).toContain('server error');
      }
    });

    test('should map timeout to AppError.UPSTREAM_UNAVAILABLE', async () => {
      // Set very short timeout
      process.env.OPENAI_TIMEOUT_MS = '10';
      
      nock(testBaseUrl)
        .post('/v1/responses')
        .delay(100) // Delay longer than timeout
        .reply(200, {});

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
        expect(error.message).toContain('timeout');
      }
    });

    test('should map network errors to AppError.UPSTREAM_UNAVAILABLE', async () => {
      nock(testBaseUrl)
        .post('/v1/responses')
        .replyWithError(new Error('Network connection failed'));

      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('UPSTREAM_UNAVAILABLE');
        expect(error.message).toContain('network error');
      }
    });
  });

  describe('Mock and disabled modes', () => {
    test('should return mock response when OPENAI_MODE=mock', async () => {
      process.env.OPENAI_MODE = 'mock';
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input',
        mockResponse: '{"test": "mock data"}'
      };

      const result = await responses.create(payload);

      expect(result).toMatchObject({
        mock: true,
        output_text: '{"test": "mock data"}',
        model: 'gpt-4',
        latencyMs: expect.any(Number)
      });

      // Should not make HTTP request
      expect(nock.isDone()).toBe(true);
    });

    test('should return disabled response when OPENAI_ENABLED=false', async () => {
      process.env.OPENAI_ENABLED = 'false';
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input'
      };

      const result = await responses.create(payload);

      expect(result).toMatchObject({
        mock: true,
        disabled: true,
        output_text: '{}',
        model: 'gpt-4',
        latencyMs: expect.any(Number)
      });
    });

    test('should fallback to mock in recorded mode', async () => {
      process.env.OPENAI_MODE = 'recorded';
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test input',
        mockResponse: '{"recorded": true}'
      };

      const result = await responses.create(payload);

      expect(result).toMatchObject({
        mock: true,
        recorded: true,
        output_text: '{"recorded": true}',
        model: 'gpt-4'
      });
    });
  });

  describe('Configuration validation', () => {
    test('should throw AppError.OPENAI_AUTH_FAILED when API key missing in live mode', async () => {
      delete process.env.OPENAI_API_KEY;
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('OPENAI_AUTH_FAILED');
        expect(error.status).toBe(401);
        expect(error.message).toContain('API key is required');
      }
    });

    test('should throw AppError.OPENAI_CONFIG_ERROR for unknown mode', async () => {
      process.env.OPENAI_MODE = 'invalid';
      
      const payload = {
        model: 'gpt-4',
        response_format: { type: 'json_schema' },
        input: 'Test'
      };

      try {
        await responses.create(payload);
      } catch (error) {
        expect(error.code).toBe('OPENAI_CONFIG_ERROR');
        expect(error.status).toBe(500);
        expect(error.message).toContain('Unknown OPENAI_MODE');
        expect(error.details.supportedModes).toContain('mock');
        expect(error.details.supportedModes).toContain('live');
        expect(error.details.supportedModes).toContain('recorded');
      }
    });
  });
});
