// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Manager Responses API Integration Tests
 * 
 * Verifies OpenAI Responses API usage with messages array and text.format
 * @module tests/integration/oem.manager.responsesapi.test
 */

const { resolveOEM } = require('../../src/managers/OpenAIManager');
const OpenAIService = require('../../src/integrations/OpenAIService');

// Mock OpenAI Service
jest.mock('../../src/integrations/OpenAIService');

describe('OEM Manager Responses API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Set live mode for tests to call OpenAI service
    process.env.OPENAI_MODE = 'live';
    
    // Mock successful OpenAI response
    OpenAIService.responses = {
      create: jest.fn().mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "",
              cleanSearch: "BMW X5 2020 brake discs OEM",
              translated: "",
              confidence: 0.45
            })
          }
        ],
        usage: { input_tokens: 200, output_tokens: 80 },
        latencyMs: 1500
      })
    };
  });

  afterEach(() => {
    // Reset to mock mode after tests
    process.env.OPENAI_MODE = 'mock';
  });

  describe('Responses API Usage', () => {
    it('should use messages array instead of input field', async () => {
      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          engine: '3.0L'
        },
        userQuery: 'brake discs',
        locale: 'en-US'
      };

      await resolveOEM(payload);

      expect(OpenAIService.responses.create).toHaveBeenCalled();
      const call = OpenAIService.responses.create.mock.calls[0][0];

      // Should use input array, not messages field
      expect(call).toHaveProperty('input');
      expect(Array.isArray(call.input)).toBe(true);
      expect(call.input).toHaveLength(2);
      
      // Should not have messages field
      expect(call).not.toHaveProperty('messages');

      // Verify input structure
      expect(call.input[0]).toEqual({
        role: 'system',
        content: expect.stringContaining('Role: Expert OEM Parts Resolver')
      });
      
      expect(call.input[1]).toEqual({
        role: 'user',
        content: expect.stringContaining('## Vehicle Information')
      });
    });

    it('should use text.format instead of response_format', async () => {
      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs'
      };

      await resolveOEM(payload);

      const call = OpenAIService.responses.create.mock.calls[0][0];

      // Should use text.format structure
      expect(call).toHaveProperty('text');
      expect(call.text).toEqual({
        format: {
          type: "json_schema",
          name: "oem_extraction",
          schema: expect.any(Object),
          strict: true
        }
      });

      // Should not have old response_format or messages
      expect(call).not.toHaveProperty('response_format');
      expect(call).not.toHaveProperty('messages');
    });

    it('should disable tools due to JSON format incompatibility', async () => {
      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs'
      };

      await resolveOEM(payload);

      const call = OpenAIService.responses.create.mock.calls[0][0];

      // Should not have tools or tool_choice (not supported in Responses API)
      expect(call).not.toHaveProperty('tools');
      expect(call).not.toHaveProperty('tool_choice');
    });
  });

  describe('Evidence Integration', () => {
    it('should include evidence in user prompt when provided', async () => {
      const evidenceData = {
        partsCatalogs: {
          oemPart: 'BMW-123-456-789',
          source: 'parts-catalogs',
          confidence: 0.85
        }
      };

      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs',
        evidenceJson: JSON.stringify(evidenceData)
      };

      await resolveOEM(payload);

      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;

      expect(userMessage).toContain('## EVIDENCE (External Catalog VIN Lookup)');
      expect(userMessage).toContain('BMW-123-456-789');
      expect(userMessage).toContain('parts-catalogs');
    });

    it('should handle empty evidence gracefully', async () => {
      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs',
        evidenceJson: '{}'
      };

      await resolveOEM(payload);

      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;

      expect(userMessage).toContain('## EVIDENCE (External Catalog VIN Lookup)');
      expect(userMessage).toContain('{}');
    });

    it('should handle malformed evidence JSON', async () => {
      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs',
        evidenceJson: 'invalid json{'
      };

      // Should not throw error
      await resolveOEM(payload);

      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;

      // Should fallback to empty evidence
      expect(userMessage).toContain('{}');
    });
  });

  describe('JSON Parsing and DTO Mapping', () => {
    it('should map empty string partNumber to null', async () => {
      // Mock response with empty partNumber
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "", // Empty string from GPT
              cleanSearch: "BMW X5 2020 brake discs OEM",
              translated: "",
              confidence: 0.30
            })
          }
        ],
        usage: { input_tokens: 200, output_tokens: 80 },
        latencyMs: 1200
      });

      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs'
      };

      const result = await resolveOEM(payload);

      // Empty string should be mapped to null for controller DTO
      expect(result.partNumber).toBeNull();
      expect(result.cleanSearch).toBe("BMW X5 2020 brake discs OEM");
      expect(result.confidence).toBe(0.30);
    });

    it('should preserve non-empty partNumber', async () => {
      // Mock response with actual OEM
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "34116798917",
              cleanSearch: "BMW X5 2020 brake discs OEM 34116798917",
              translated: "",
              confidence: 0.95
            })
          }
        ],
        usage: { input_tokens: 200, output_tokens: 80 },
        latencyMs: 1200
      });

      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs'
      };

      const result = await resolveOEM(payload);

      // Valid OEM should be preserved
      expect(result.partNumber).toBe("34116798917");
      expect(result.confidence).toBe(0.95);
    });
  });

  describe('Mock Mode Behavior', () => {
    beforeEach(() => {
      process.env.OPENAI_MODE = 'mock';
    });

    afterEach(() => {
      process.env.OPENAI_MODE = 'live';
    });

    it('should return deterministic mock response without Hebrew "mock translation"', async () => {
      const payload = {
        vehicle: { make: 'Toyota', model: 'Corolla', year: 2017 },
        userQuery: 'engine oil',
        locale: 'en-US'
      };

      const result = await resolveOEM(payload);

      // Should not call actual OpenAI service
      expect(OpenAIService.responses.create).not.toHaveBeenCalled();

      // Should return mock structure
      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');
      expect(result).toHaveProperty('translated');
      expect(result).toHaveProperty('confidence');

      // Should not contain "mock translation" text
      expect(result.translated).not.toContain('mock translation');
    });

    it('should handle Hebrew queries in mock mode without fake translation', async () => {
      const payload = {
        vehicle: { make: 'BMW', model: 'X3', year: 2019 },
        userQuery: 'מצתים',
        locale: 'he-IL'
      };

      const result = await resolveOEM(payload);

      // Should not contain fake Hebrew translation
      expect(result.translated).not.toContain('mock translation');
      expect(result.translated).toBe(''); // Should be empty
    });
  });
});
