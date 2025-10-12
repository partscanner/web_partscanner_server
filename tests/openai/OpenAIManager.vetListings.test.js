// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Manager - vetListings Production Logic Tests
 * Comprehensive tests for Stage 2 listings vetting with evidence-based matching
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

const mockPrompts = {
  buildSystem: jest.fn(),
  buildUser: jest.fn()
};

const mockAiJson = {
  safeParseAiJson: jest.fn(),
  validateAgainstSchema: jest.fn()
};

const mockVettingSchema = {
  name: "item_vetting_result",
  schema: {
    type: "object",
    required: ["isMatch", "confidence", "matchedOEM", "reason"],
    additionalProperties: false,
    properties: {
      isMatch: { type: "boolean" },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      matchedOEM: { type: ["string", "null"] },
      reason: { type: "string", maxLength: 240 }
    }
  }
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

jest.mock('../../src/prompts/resultVettingPrompt', () => ({
  buildSystem: mockPrompts.buildSystem,
  buildUser: mockPrompts.buildUser
}));

jest.mock('../../src/utils/aiJson', () => mockAiJson);

jest.mock('../../src/schemas/vetting.ai.schema', () => ({
  VETTING_AI_SCHEMA: mockVettingSchema
}));

// Import after mocking
const { vetListings } = require('../../src/managers/OpenAIManager');
const { AppError } = require('../../src/errors/AppError');

describe('OpenAIManager.vetListings - Production Logic Tests', () => {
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
    process.env.OPENAI_VETTING_ENABLED = 'true';
    process.env.OPENAI_MODE = 'mock';
    process.env.OPENAI_MODEL = 'gpt-5';
    process.env.OPENAI_PROMPT_VERSION = 'vet-v1.0';
    process.env.OPENAI_SCHEMA_VERSION = 'v1.0';
    process.env.OPENAI_MAX_OUTPUT_TOKENS = '500';

    // Reset all mocks
    jest.clearAllMocks();

    // Set default mock implementations
    mockPrompts.buildSystem.mockReturnValue('Vetting system prompt');
    mockPrompts.buildUser.mockReturnValue('Vetting user prompt');
    mockCache.get.mockResolvedValue(null); // No cache hit by default
    mockCache.set.mockResolvedValue(true);
    
    // Mock cache key generation
    require('../../src/utils/cache').makeCacheKey.mockReturnValue('vet-cache-key-123');
  });

  describe('Input validation and normalization', () => {
    test('should throw validation error for empty searchClean', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: '',
        itemsByProvider: {
          amazon: [{ title: 'Test item', price: '$10', source: 'amazon' }]
        }
      };

      await expect(vetListings(payload)).rejects.toThrow(AppError);
      
      try {
        await vetListings(payload);
      } catch (error) {
        expect(error.code).toBe('VALIDATION_ERROR');
        expect(error.status).toBe(400);
        expect(error.message).toContain('searchClean is required');
      }
    });

    test('should compute VIN hash without exposing raw VIN', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda Civic brake pads', price: '$45' }]
        },
        correlationId: 'test-vin-vetting'
      };

      // Mock successful vetting
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.35,
          matchedOEM: null,
          reason: 'Quality indicators but no exact OEM'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.35,
          matchedOEM: null,
          reason: 'Quality indicators but no exact OEM'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await vetListings(payload);

      // Verify VIN hash is computed and logged, but never raw VIN
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          hasVin: true,
          vinHash: expect.any(String),
          correlationId: 'test-vin-vetting'
        }),
        'openai-manager:vet-listings:start'
      );

      // Verify raw VIN is never logged
      const allLogCalls = [...mockLogger.debug.mock.calls, ...mockLogger.info.mock.calls];
      const allLoggedStrings = allLogCalls.flat().join(' ');
      expect(allLoggedStrings).not.toContain('JH4DC5380PS123456');
    });
  });

  describe('Flag-based behavior', () => {
    test('should return all isMatch=false when OPENAI_ENABLED=false', async () => {
      process.env.OPENAI_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [
            { title: 'Honda Civic brake pads OEM', price: '$45' },
            { title: 'Brake pads for Honda Civic', price: '$35' }
          ]
        }
      };

      const result = await vetListings(payload);
      
      expect(result.items).toHaveLength(2);
      result.items.forEach(item => {
        expect(item.isMatch).toBe(false);
        expect(item.confidence).toBe(0.00);
        expect(item.matchedOEM).toBeNull();
        expect(item.reason).toContain('AI disabled');
      });
      
      expect(result.telemetry.matches).toBe(0);
      expect(result.telemetry.matchRate).toBe(0.00);
      
      // Should not call OpenAI service
      expect(mockOpenAIService.responses.create).not.toHaveBeenCalled();
    });

    test('should return all isMatch=false when OPENAI_VETTING_ENABLED=false', async () => {
      process.env.OPENAI_VETTING_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          ebay: [{ title: 'Honda Civic brake pads genuine', price: '$40' }]
        }
      };

      const result = await vetListings(payload);
      
      expect(result.items).toHaveLength(1);
      expect(result.items[0].isMatch).toBe(false);
      expect(result.items[0].reason).toContain('Vetting disabled');
    });
  });

  describe('Evidence-based OEM matching', () => {
    test('should match items with exact OEM in title', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: [{ 
            title: 'Honda Civic brake pads 45022-S9A-000 OEM genuine', 
            price: '$89.99',
            source: 'amazon'
          }]
        }
      };

      // Mock successful exact match
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: true,
          confidence: 0.92,
          matchedOEM: '45022-S9A-000',
          reason: 'Contains exact OEM: 45022-S9A-000'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: true,
          confidence: 0.92,
          matchedOEM: '45022-S9A-000',
          reason: 'Contains exact OEM: 45022-S9A-000'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      expect(result.items).toHaveLength(1);
      expect(result.items[0].isMatch).toBe(true);
      expect(result.items[0].confidence).toBe(0.92);
      expect(result.items[0].matchedOEM).toBe('45022-S9A-000');
      expect(result.telemetry.matches).toBe(1);
      expect(result.telemetry.matchRate).toBe(1.0);
    });

    test('should handle supersession case with explicit documentation', async () => {
      const payload = {
        vehicle: { make: 'Toyota', model: 'Camry', year: 2020 },
        searchClean: 'Toyota Camry air filter',
        oemNumbers: ['17801-74020'],
        itemsByProvider: {
          amazon: [{
            title: 'Toyota Camry air filter - superseded by 17801-74020 (OEM)',
            price: '$24.99'
          }]
        }
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: true,
          confidence: 0.85,
          matchedOEM: '17801-74020',
          reason: 'Explicit supersession: superseded by 17801-74020'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: true,
          confidence: 0.85,
          matchedOEM: '17801-74020',
          reason: 'Explicit supersession: superseded by 17801-74020'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      expect(result.items[0].isMatch).toBe(true);
      expect(result.items[0].matchedOEM).toBe('17801-74020');
      expect(result.items[0].reason).toContain('supersession');
    });

    test('should reject matchedOEM without explicit evidence', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: [{
            title: 'Honda Civic brake pads premium quality',
            price: '$55.99'
          }]
        }
      };

      // Mock AI returns OEM not in title (should be removed by guardrails)
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: true,
          confidence: 0.80,
          matchedOEM: '45022-S9A-000', // Not actually in title!
          reason: 'Compatible brake pads for Honda Civic'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: true,
          confidence: 0.80,
          matchedOEM: '45022-S9A-000',
          reason: 'Compatible brake pads for Honda Civic'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      // Guardrails should remove matchedOEM and reduce confidence
      expect(result.items[0].matchedOEM).toBeNull();
      expect(result.items[0].confidence).toBeLessThan(0.80);
      expect(result.items[0].reason).toContain('no explicit evidence');
      
      // Should log warning about missing evidence
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          matchedOEM: '45022-S9A-000',
          reason: 'no_explicit_evidence'
        }),
        'openai-manager:vetting-guardrail:oem-no-evidence'
      );
    });
  });

  describe('Toy/replica penalty system', () => {
    test('should penalize items with toy keywords', async () => {
      const toyItems = [
        { title: 'Honda Civic toy car model brake parts', price: '$5' },
        { title: 'RC remote control Honda brake system replica', price: '$15' },
        { title: 'LEGO Honda Civic brake pads decoration', price: '$8' },
        { title: 'דגם הונדה סיוויק חלקי בלמים', price: '$12' } // Hebrew "model"
      ];

      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: { amazon: toyItems }
      };

      // Mock AI responses (will be overridden by guardrails)
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.05,
          matchedOEM: null,
          reason: 'Contains toy/replica keywords'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.05,
          matchedOEM: null,
          reason: 'Contains toy/replica keywords'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      // All items should be penalized
      result.items.forEach(item => {
        expect(item.isMatch).toBe(false);
        expect(item.confidence).toBeLessThanOrEqual(0.20); // Capped due to penalty
      });
      
      // Should log toy keyword detection
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          toyKeywordsDetected: true
        }),
        'openai-manager:vetting-guardrail:toy-replica-penalty'
      );
    });

    test('should allow high-confidence OEM match despite toy keywords (rare edge case)', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: [{
            title: 'Honda Civic brake pads 45022-S9A-000 OEM (not toy model)',
            price: '$85'
          }]
        }
      };

      // Mock very high confidence with exact OEM
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: true,
          confidence: 0.96, // Very high confidence
          matchedOEM: '45022-S9A-000',
          reason: 'Exact OEM match despite model keyword mention'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: true,
          confidence: 0.96,
          matchedOEM: '45022-S9A-000',
          reason: 'Exact OEM match despite model keyword mention'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      // High confidence + exact OEM should override toy penalty
      expect(result.items[0].isMatch).toBe(true);
      expect(result.items[0].matchedOEM).toBe('45022-S9A-000');
    });
  });

  describe('Ambiguous and negative cases', () => {
    test('should handle ambiguous items with low confidence', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{
            title: 'Universal brake pads fits many cars',
            price: '$25.99'
          }]
        }
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.25,
          matchedOEM: null,
          reason: 'Generic universal part, no specific vehicle compatibility'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.25,
          matchedOEM: null,
          reason: 'Generic universal part, no specific vehicle compatibility'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      expect(result.items[0].isMatch).toBe(false);
      expect(result.items[0].confidence).toBe(0.25);
      expect(result.items[0].matchedOEM).toBeNull();
    });

    test('should enforce confidence-match consistency', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{
            title: 'Honda Civic brake pads aftermarket',
            price: '$30'
          }]
        }
      };

      // Mock AI returns isMatch=true but low confidence (inconsistent)
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: true, // Will be overridden by guardrails
          confidence: 0.45, // Too low for positive match
          matchedOEM: null,
          reason: 'Vehicle compatibility but low confidence'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: true,
          confidence: 0.45,
          matchedOEM: null,
          reason: 'Vehicle compatibility but low confidence'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      // Guardrails should force isMatch to false due to low confidence
      expect(result.items[0].isMatch).toBe(false);
      expect(result.items[0].confidence).toBe(0.45);
      expect(result.items[0].reason).toContain('too low for positive match');
      
      // Should log consistency warning
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          inconsistentResult: true
        }),
        'openai-manager:vetting-guardrail:match-confidence-inconsistent'
      );
    });
  });

  describe('VIN tracking and telemetry', () => {
    test('should track VIN presence in telemetry without exposing VIN', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda brake pads', price: '$40' }]
        }
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.30,
          matchedOEM: null,
          reason: 'Vehicle match but generic part'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.30,
          matchedOEM: null,
          reason: 'Vehicle match but generic part'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await vetListings(payload);
      
      // Should log telemetry with VIN flag but no raw VIN
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          with_vin: true,
          vetting_attempted: true
        }),
        'openai-manager:vet-listings:telemetry'
      );
    });

    test('should provide comprehensive telemetry structure', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [
            { title: 'Honda brake pads OEM', price: '$50' },
            { title: 'Generic brake pads', price: '$20' }
          ]
        }
      };

      // Mock different confidence levels
      mockOpenAIService.responses.create
        .mockResolvedValueOnce({
          output_text: JSON.stringify({
            isMatch: true,
            confidence: 0.85,
            matchedOEM: null,
            reason: 'Good vehicle compatibility'
          })
        })
        .mockResolvedValueOnce({
          output_text: JSON.stringify({
            isMatch: false,
            confidence: 0.15,
            matchedOEM: null,
            reason: 'Generic part'
          })
        });

      mockAiJson.safeParseAiJson
        .mockReturnValueOnce({
          ok: true,
          value: {
            isMatch: true,
            confidence: 0.85,
            matchedOEM: null,
            reason: 'Good vehicle compatibility'
          }
        })
        .mockReturnValueOnce({
          ok: true,
          value: {
            isMatch: false,
            confidence: 0.15,
            matchedOEM: null,
            reason: 'Generic part'
          }
        });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      expect(result.telemetry).toMatchObject({
        reviewed: 2,
        matches: 1,
        matchRate: 0.5,
        avgConfidence: 0.5,
        confidenceBuckets: expect.objectContaining({
          high: 1,
          very_low: 1
        }),
        latencyMs: expect.any(Number)
      });
    });
  });

  describe('Caching behavior', () => {
    test('should return cached results when available', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda brake pads', price: '$50' }]
        }
      };

      const cachedResult = {
        items: [{
          title: 'Honda brake pads',
          price: '$50',
          source: 'amazon',
          isMatch: true,
          confidence: 0.75,
          matchedOEM: null,
          reason: 'Cached result'
        }],
        telemetry: {
          reviewed: 1,
          matches: 1,
          matchRate: 1.0,
          avgConfidence: 0.75,
          latencyMs: 0
        }
      };

      // Mock cache hit
      mockCache.get.mockResolvedValue(cachedResult);

      const result = await vetListings(payload);
      
      expect(result).toEqual(cachedResult);
      
      // Should not call OpenAI service when cache hit
      expect(mockOpenAIService.responses.create).not.toHaveBeenCalled();
      
      // Should log cache hit
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          cacheKey: 'vet-cache-key-123'
        }),
        'openai-manager:vet-listings:cache-hit'
      );
    });

    test('should cache results after successful vetting', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda brake pads', price: '$50' }]
        }
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.40,
          matchedOEM: null,
          reason: 'Vehicle compatibility but generic part'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.40,
          matchedOEM: null,
          reason: 'Vehicle compatibility but generic part'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      await vetListings(payload);
      
      // Should cache the result
      expect(mockCache.set).toHaveBeenCalledWith(
        'vet-cache-key-123',
        expect.objectContaining({
          items: expect.arrayContaining([
            expect.objectContaining({
              isMatch: false,
              confidence: 0.40
            })
          ])
        })
      );
    });

    test('should invalidate cache when provider set changes', async () => {
      const payload1 = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: { amazon: [{ title: 'Item 1' }] }
      };

      const payload2 = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: { 
          amazon: [{ title: 'Item 1' }],
          ebay: [{ title: 'Item 2' }] // Different provider set
        }
      };

      // Mock cache key generation to show different keys
      require('../../src/utils/cache').makeCacheKey
        .mockReturnValueOnce('cache-key-amazon-only')
        .mockReturnValueOnce('cache-key-amazon-ebay');

      // Should generate different cache keys
      expect(require('../../src/utils/cache').makeCacheKey).toHaveBeenCalledWith(
        expect.objectContaining({
          providerSet: 'amazon'
        })
      );
    });
  });

  describe('Deterministic item ordering', () => {
    test('should preserve deterministic ordering across providers', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          ebay: [{ title: 'eBay item 1', source: 'ebay' }],
          amazon: [
            { title: 'Amazon item 1', source: 'amazon' },
            { title: 'Amazon item 2', source: 'amazon' }
          ],
          temu: [{ title: 'Temu item 1', source: 'temu' }]
        }
      };

      // Mock responses for each item
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.25,
          matchedOEM: null,
          reason: 'Generic item'
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.25,
          matchedOEM: null,
          reason: 'Generic item'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      // Should maintain provider order: amazon, ebay, temu
      expect(result.items).toHaveLength(4);
      expect(result.items[0].title).toBe('Amazon item 1');
      expect(result.items[1].title).toBe('Amazon item 2'); 
      expect(result.items[2].title).toBe('eBay item 1');
      expect(result.items[3].title).toBe('Temu item 1');
    });
  });

  describe('Error handling', () => {
    test('should throw AI_OUTPUT_EMPTY for invalid JSON', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda brake pads', price: '$50' }]
        }
      };

      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: 'invalid json'
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: false,
        error: 'Invalid JSON format'
      });

      await expect(vetListings(payload)).rejects.toThrow(AppError);
      
      try {
        await vetListings(payload);
      } catch (error) {
        expect(error.code).toBe('AI_OUTPUT_EMPTY');
        expect(error.status).toBe(502);
        expect(error.message).toContain('Vetting JSON parse failed');
      }
    });

    test('should throw AI_SCHEMA_MISMATCH for invalid schema', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda brake pads', price: '$50' }]
        }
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
        errors: ['Missing required field: isMatch', 'Missing required field: confidence']
      });

      await expect(vetListings(payload)).rejects.toThrow(AppError);
      
      try {
        await vetListings(payload);
      } catch (error) {
        expect(error.code).toBe('AI_SCHEMA_MISMATCH');
        expect(error.status).toBe(422);
        expect(error.message).toContain('Vetting schema validation failed');
      }
    });

    test('should handle individual item failures gracefully', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [
            { title: 'Good item', price: '$50' },
            { title: 'Bad item', price: '$25' } // This will fail
          ]
        }
      };

      // Mock first item success, second item failure
      mockOpenAIService.responses.create
        .mockResolvedValueOnce({
          output_text: JSON.stringify({
            isMatch: false,
            confidence: 0.40,
            matchedOEM: null,
            reason: 'Good item processed'
          })
        })
        .mockRejectedValueOnce(new Error('Processing failed'));

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.40,
          matchedOEM: null,
          reason: 'Good item processed'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      expect(result.items).toHaveLength(2);
      
      // First item should be processed normally
      expect(result.items[0].reason).toBe('Good item processed');
      
      // Second item should have failure fallback
      expect(result.items[1].isMatch).toBe(false);
      expect(result.items[1].confidence).toBe(0.00);
      expect(result.items[1].reason).toBe('Vetting failed');
      
      // Should log item error
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          itemTitle: 'Bad item',
          error: 'Processing failed'
        }),
        'openai-manager:vet-listings:item-error'
      );
    });
  });

  describe('VIN exposure protection', () => {
    test('should detect and redact VIN exposure in outputs', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: 'JH4DC5380PS123456'
        },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: [{ title: 'Honda brake pads', price: '$50' }]
        }
      };

      // Mock AI response with VIN exposure (bad!)
      mockOpenAIService.responses.create.mockResolvedValue({
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.30,
          matchedOEM: 'JH4DC5380PS123456-PART', // VIN exposed!
          reason: 'Item for VIN JH4DC5380PS123456' // VIN exposed!
        })
      });

      mockAiJson.safeParseAiJson.mockReturnValue({
        ok: true,
        value: {
          isMatch: false,
          confidence: 0.30,
          matchedOEM: 'JH4DC5380PS123456-PART',
          reason: 'Item for VIN JH4DC5380PS123456'
        }
      });

      mockAiJson.validateAgainstSchema.mockReturnValue({ ok: true });

      const result = await vetListings(payload);
      
      // Should redact VIN and penalize
      expect(result.items[0].matchedOEM).not.toContain('JH4DC5380PS123456');
      expect(result.items[0].reason).not.toContain('JH4DC5380PS123456');
      expect(result.items[0].matchedOEM).toContain('[VIN_REDACTED]');
      expect(result.items[0].isMatch).toBe(false);
      expect(result.items[0].confidence).toBeLessThan(0.30);
      
      // Should log VIN exposure error
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          vinExposed: true
        }),
        'openai-manager:vetting-guardrail:vin-exposure-detected'
      );
    });
  });
});
