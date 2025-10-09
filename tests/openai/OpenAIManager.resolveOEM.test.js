// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Manager - resolveOEM Production Logic Tests
 * Comprehensive tests for Stage 1 OEM resolution with caching, guardrails, and VIN handling
 * 
 * @jest-environment node
 */

// Mock dependencies before importing
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

const mockCache = {
  get: jest.fn(),
  set: jest.fn(),
  clear: jest.fn(),
  delete: jest.fn()
};

const mockOpenAIService = {
  responses: {
    create: jest.fn()
  }
};

const mockHebrew = {
  hasHebrew: jest.fn(),
  normalizeHebrew: jest.fn()
};

const mockPrompts = {
  buildSystem: jest.fn(),
  buildUser: jest.fn()
};

const mockAiJson = {
  safeParseAiJson: jest.fn(),
  validateAgainstSchema: jest.fn()
};

const mockOemSchema = {
  type: 'object',
  properties: {
    partNumber: { type: ['string', 'null'] },
    cleanSearch: { type: 'string' },
    translated: { type: 'string' },
    confidence: { type: 'number' }
  },
  required: ['partNumber', 'cleanSearch', 'translated', 'confidence']
};

// Mock all dependencies
jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

jest.mock('../../src/utils/cache', () => ({
  getCache: jest.fn(() => mockCache),
  makeCacheKey: jest.fn()
}));

jest.mock('../../src/integrations/OpenAIService', () => mockOpenAIService);

jest.mock('../../src/utils/hebrew', () => mockHebrew);

jest.mock('../../src/prompts/oemPrompt', () => ({
  buildSystem: mockPrompts.buildSystem,
  buildUser: mockPrompts.buildUser
}));

jest.mock('../../src/utils/aiJson', () => mockAiJson);

jest.mock('../../src/schemas/oem.ai.schema', () => ({
  OEM_AI_SCHEMA: mockOemSchema
}));

// Import after mocking
const { resolveOEM } = require('../../src/managers/OpenAIManager');
const { AppError } = require('../../src/errors/AppError');

describe('OpenAIManager.resolveOEM - Production Logic Tests', () => {
  let originalEnv;

  beforeAll(() => {
    originalEnv = { ...process.env };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  beforeEach(() => {
    // Reset environment
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_MODE = 'mock';
    process.env.OPENAI_USE_WEB_SEARCH = 'false';
    process.env.OPENAI_MODEL = 'gpt-5';
    process.env.OPENAI_PROMPT_VERSION = 'oem-v1.0';
    process.env.OPENAI_SCHEMA_VERSION = 'v1.0';
    process.env.OPENAI_MAX_OUTPUT_TOKENS = '700';

    // Reset all mocks
    jest.clearAllMocks();

    // Set default mock implementations
    mockHebrew.hasHebrew.mockReturnValue(false);
    mockHebrew.normalizeHebrew.mockImplementation(text => text);
    mockPrompts.buildSystem.mockReturnValue('System prompt');
    mockPrompts.buildUser.mockReturnValue('User prompt');
    mockCache.get.mockResolvedValue(null); // No cache hit by default
    mockCache.set.mockResolvedValue(true);
    
    // Mock cache key generation
    require('../../src/utils/cache').makeCacheKey.mockReturnValue('test-cache-key-123');
  });

  describe('Input validation and normalization', () => {
    test('should throw validation error for empty userQuery', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: ''
      };

      await expect(resolveOEM(payload)).rejects.toThrow(AppError);
      
      try {
        await resolveOEM(payload);
      } catch (error) {
        expect(error.code).toBe('VALIDATION_ERROR');
        expect(error.status).toBe(400);
        expect(error.message).toContain('userQuery is required');
      }
    });

    test('should normalize userQuery input', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: '  brake pads  
'
      };

      // Mock successful OpenAI response
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          partNumber: 'ABC-123',
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.95
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          partNumber: 'ABC-123',
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.95
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await resolveOEM(payload);
      
      // Verify userQuery was normalized (trimmed)
      expect(mockPrompts.buildUser).toHaveBeenCalledWith(
        expect.objectContaining({
          userQuery: 'brake pads' // Should be trimmed
        })
      );
    });

    test('should compute VIN hash without exposing raw VIN', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        userQuery: 'brake pads'
      };

      // Mock successful response
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          partNumber: 'ABC-123',
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.95
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          partNumber: 'ABC-123',
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.95
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);

      // Verify VIN hash is computed and logged, but never raw VIN
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          hasVin: true,
          vinHash: expect.any(String)
        }),
        'openai-manager:resolve-oem:start'
      );

      // Verify raw VIN is never logged
      const allLogCalls = [...mockLogger.debug.mock.calls, ...mockLogger.info.mock.calls];
      const allLoggedStrings = allLogCalls.flat().join(' ');
      expect(allLoggedStrings).not.toContain('JH4DC5380PS123456');
    });
  });

  describe('OEM validation and guardrails', () => {
    test('should accept valid OEM part number', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const validOemResponse = {
        partNumber: '45022-S9A-000', // Valid Honda OEM format
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.95
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(validOemResponse)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: validOemResponse
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await resolveOEM(payload);
      
      expect(result.partNumber).toBe('45022-S9A-000');
      expect(result.confidence).toBe(0.95);
    });

    test('should reject invalid OEM patterns (ASIN, EAN, SKU)', async () => {
      const invalidOemCases = [
        'B01234ABCD', // ASIN format
        '123456789012', // EAN/UPC
        'AB123', // Too short
        'SKU-XYZ-789' // SKU pattern
      ];

      for (const invalidOem of invalidOemCases) {
        jest.clearAllMocks();
        
        const payload = {
          vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
          userQuery: 'brake pads'
        };

        const invalidResponse = {
          partNumber: invalidOem,
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.85
        };

        mockOpenAIService.responses.create.mockResolvedValue({
          output_text: JSON.stringify(invalidResponse)
        });

        mockAiJson.safeParseAiJson.mockReturnValue({
          ok: true,
          value: invalidResponse
        });

        mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });
        mockCache.get.mockResolvedValue(null);

        const result = await resolveOEM(payload);
        
        // Should nullify invalid OEM and reduce confidence
        expect(result.partNumber).toBeNull();
        expect(result.confidence).toBeLessThan(0.85);
        
        // Should log warning about invalid part number
        expect(mockLogger.warn).toHaveBeenCalledWith(
          expect.objectContaining({
            invalidOem,
            reason: 'failed_validation'
          }),
          'openai-manager:oem-guardrail:invalid-part-number'
        );
      }
    });

    test('should patch cleanSearch missing vehicle context', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const responseWithIncompleteSearch = {
        partNumber: 'ABC-123',
        cleanSearch: 'brake pads OEM', // Missing Honda Civic 2018
        translated: '',
        confidence: 0.85
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(responseWithIncompleteSearch)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: responseWithIncompleteSearch
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await resolveOEM(payload);
      
      // Should patch cleanSearch with vehicle context
      expect(result.cleanSearch).toContain('Honda');
      expect(result.cleanSearch).toContain('Civic');
      expect(result.cleanSearch).toContain('2018');
      expect(result.cleanSearch).toContain('OEM');
      
      // Should log warning about missing vehicle parts
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          originalSearch: 'brake pads OEM',
          missingParts: ['Honda', 'Civic', '2018']
        }),
        'openai-manager:oem-guardrail:search-missing-vehicle'
      );
    });

    test('should detect and redact VIN exposure in outputs', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        userQuery: 'brake pads'
      };

      const responseWithVinExposure = {
        partNumber: 'ABC-123',
        cleanSearch: 'Honda Civic 2018 JH4DC5380PS123456 brake pads', // VIN exposed!
        translated: '',
        confidence: 0.85
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(responseWithVinExposure)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: responseWithVinExposure
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await resolveOEM(payload);
      
      // Should redact VIN and reduce confidence
      expect(result.cleanSearch).not.toContain('JH4DC5380PS123456');
      expect(result.cleanSearch).toContain('[VIN_REDACTED]');
      expect(result.confidence).toBeLessThan(0.85);
      
      // Should log error about VIN exposure
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          field: 'cleanSearch',
          vinExposed: true
        }),
        'openai-manager:oem-guardrail:vin-exposure-detected'
      );
    });
  });

  describe('Caching behavior', () => {
    test('should return cached result when available', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const cachedResult = {
        partNumber: 'CACHED-123',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.90
      };

      // Mock cache hit
      mockCache.get.mockResolvedValue(cachedResult);

      const result = await resolveOEM(payload);
      
      expect(result).toEqual(cachedResult);
      
      // Should not call OpenAI service when cache hit
      expect(mockOpenAIService.responses.create).not.toHaveBeenCalled();
      
      // Should log cache hit
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          cacheKey: 'test-cache-key-123'
        }),
        'openai-manager:resolve-oem:cache-hit'
      );
    });

    test('should cache result after successful resolution', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const oemResult = {
        partNumber: 'ABC-123',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.95
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(oemResult)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: oemResult
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);
      
      // Should cache the result
      expect(mockCache.set).toHaveBeenCalledWith(
        'test-cache-key-123',
        expect.objectContaining({
          partNumber: 'ABC-123',
          confidence: 0.95
        })
      );
    });

    test('should include VIN hash in cache key generation', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        userQuery: 'brake pads'
      };

      // Mock cache miss and successful resolution
      mockCache.get.mockResolvedValue(null);
      
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          partNumber: 'ABC-123',
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.95
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          partNumber: 'ABC-123', 
          cleanSearch: 'Honda Civic 2018 brake pads OEM',
          translated: '',
          confidence: 0.95
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);
      
      // Should include VIN hash in cache key
      const { makeCacheKey } = require('../../src/utils/cache');
      expect(makeCacheKey).toHaveBeenCalledWith(
        expect.objectContaining({
          vinHash: expect.any(String), // VIN hash should be included
          vehicle: expect.any(Object),
          userQuery: 'brake pads'
        })
      );
    });
  });

  describe('VIN-enhanced retry logic', () => {
    test('should retry with web search when confidence < 0.90 and VIN present', async () => {
      process.env.OPENAI_USE_WEB_SEARCH = 'true';
      
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        userQuery: 'brake pads'
      };

      // First response: low confidence, no web search used
      const lowConfidenceResponse = {
        partNumber: null,
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.65
      };

      // Retry response: higher confidence with web search
      const retryResponse = {
        partNumber: 'IMPROVED-123',
        cleanSearch: 'Honda Civic 2018 brake pads OEM IMPROVED-123',
        translated: '',
        confidence: 0.90
      };

      // Mock first call (low confidence)
      mockOpenAIService.responses.create
        .mockResolvedValueOnce({
          output_text: JSON.stringify(lowConfidenceResponse),
          usedWebSearch: false
        })
        .mockResolvedValueOnce({
          output_text: JSON.stringify(retryResponse),
          usedWebSearch: true
        });

      mockAiJson.safeParseAiJson
        .mockReturnValueOnce({
          ok: true,
          value: lowConfidenceResponse
        })
        .mockReturnValueOnce({
          ok: true,
          value: retryResponse
        });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await resolveOEM(payload);
      
      // Should use retry result due to significant improvement
      expect(result.partNumber).toBe('IMPROVED-123');
      expect(result.confidence).toBe(0.90);
      
      // Should make two API calls
      expect(mockOpenAIService.responses.create).toHaveBeenCalledTimes(2);
      
      // Should log retry attempt
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          initialConfidence: 0.65,
          retryReason: 'low_confidence_with_vin'
        }),
        'openai-manager:resolve-oem:retry-attempt'
      );
      
      // Should log retry improvement
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          originalConfidence: 0.65,
          retryConfidence: 0.90,
          improvement: 0.25
        }),
        'openai-manager:resolve-oem:retry-improved'
      );
    });

    test('should not retry when confidence >= 0.90', async () => {
      process.env.OPENAI_USE_WEB_SEARCH = 'true';
      
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        userQuery: 'brake pads'
      };

      const highConfidenceResponse = {
        partNumber: 'ABC-123',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.95 // High confidence - no retry needed
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(highConfidenceResponse),
        usedWebSearch: false
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: highConfidenceResponse
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);
      
      // Should only make one API call
      expect(mockOpenAIService.responses.create).toHaveBeenCalledTimes(1);
      
      // Should not log retry attempt
      expect(mockLogger.debug).not.toHaveBeenCalledWith(
        expect.objectContaining({
          retryReason: 'low_confidence_with_vin'
        }),
        'openai-manager:resolve-oem:retry-attempt'
      );
    });

    test('should not retry without VIN', async () => {
      process.env.OPENAI_USE_WEB_SEARCH = 'true';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 }, // No VIN
        userQuery: 'brake pads'
      };

      const lowConfidenceResponse = {
        partNumber: null,
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.65
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(lowConfidenceResponse),
        usedWebSearch: false
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: lowConfidenceResponse
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);
      
      // Should only make one API call (no retry without VIN)
      expect(mockOpenAIService.responses.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('Telemetry and logging', () => {
    test('should log comprehensive telemetry for successful resolution', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        userQuery: 'brake pads',
        correlationId: 'test-correlation-123'
      };

      const successResponse = {
        partNumber: 'ABC-123',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.95
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(successResponse)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: successResponse
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);
      
      // Should log telemetry with all required fields
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          oem_detection_attempted: true,
          oem_detected: true,
          confidence: 0.95,
          confidence_bucket: 'high',
          with_vin: true,
          cache_hit: false,
          latency_ms: expect.any(Number),
          has_translation: false,
          correlationId: 'test-correlation-123'
        }),
        'openai-manager:resolve-oem:telemetry'
      );
    });

    test('should log telemetry for no OEM found', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'unknown part'
      };

      const noOemResponse = {
        partNumber: null,
        cleanSearch: 'Honda Civic 2018 OEM genuine',
        translated: '',
        confidence: 0.00
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(noOemResponse)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: noOemResponse
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await resolveOEM(payload);
      
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          oem_detection_attempted: true,
          oem_detected: false,
          confidence: 0.00,
          confidence_bucket: 'none',
          with_vin: false
        }),
        'openai-manager:resolve-oem:telemetry'
      );
    });

    test('should round confidence to 2 decimals', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const preciseConfidenceResponse = {
        partNumber: 'ABC-123',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.857293 // Precise float
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify(preciseConfidenceResponse)
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: preciseConfidenceResponse
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await resolveOEM(payload);
      
      // Should round to 2 decimals
      expect(result.confidence).toBe(0.86);
    });
  });

  describe('Disabled mode', () => {
    test('should return fallback when OPENAI_ENABLED=false', async () => {
      process.env.OPENAI_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      const result = await resolveOEM(payload);
      
      expect(result).toEqual({
        partNumber: null,
        cleanSearch: 'Honda Civic 2018 OEM genuine',
        translated: '',
        confidence: 0.00
      });
      
      // Should not call OpenAI service
      expect(mockOpenAIService.responses.create).not.toHaveBeenCalled();
      
      // Should log disabled mode
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'disabled'
        }),
        'openai-manager:resolve-oem:fallback'
      );
    });
  });

  describe('Error handling', () => {
    test('should throw AI_OUTPUT_EMPTY for invalid JSON', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: 'invalid json'
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: false,
        error: 'Invalid JSON format'
      });

      await expect(resolveOEM(payload)).rejects.toThrow(AppError);
      
      try {
        await resolveOEM(payload);
      } catch (error) {
        expect(error.code).toBe('AI_OUTPUT_EMPTY');
        expect(error.status).toBe(502);
      }
    });

    test('should throw AI_SCHEMA_MISMATCH for invalid schema', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'brake pads'
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({ invalid: 'schema' })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: { invalid: 'schema' }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({
        ok: false,
        errors: ['Missing required field: partNumber', 'Missing required field: confidence']
      });

      await expect(resolveOEM(payload)).rejects.toThrow(AppError);
      
      try {
        await resolveOEM(payload);
      } catch (error) {
        expect(error.code).toBe('AI_SCHEMA_MISMATCH');
        expect(error.status).toBe(422);
        expect(error.message).toContain('Schema validation failed');
      }
    });
  });
});
