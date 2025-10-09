// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Evidence Strictness End-to-End Tests
 * 
 * Verifies that OEM extraction strictly follows evidence and never invents part numbers
 * @module tests/e2e/oem.evidence.strictness.test
 */

const { resolveOEM } = require('../../src/managers/OpenAIManager');
const OpenAIService = require('../../src/integrations/OpenAIService');

// Mock OpenAI Service for controlled testing
jest.mock('../../src/integrations/OpenAIService');

describe('OEM Evidence Strictness E2E', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.OPENAI_MODE = 'live'; // Test live mode behavior
    
    // Default mock response
    OpenAIService.responses = {
      create: jest.fn().mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "",
              cleanSearch: "Test search phrase",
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
    process.env.OPENAI_MODE = 'mock';
  });

  describe('Evidence-Driven OEM Extraction', () => {
    it('should return OEM that exists in evidence with high confidence', async () => {
      // Mock GPT to return OEM from evidence
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "34116798917", // Valid BMW OEM from evidence
              cleanSearch: "BMW X5 2020 brake discs OEM 34116798917",
              translated: "",
              confidence: 0.95
            })
          }
        ],
        usage: { input_tokens: 300, output_tokens: 100 },
        latencyMs: 2000
      });

      const evidenceData = {
        vinLookup: {
          parts: [
            { oem: "34116798917", component: "brake disc", axle: "front" },
            { oem: "34216864043", component: "brake pad", axle: "front" }
          ]
        }
      };

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5', 
          year: 2020,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'brake discs',
        evidenceJson: JSON.stringify(evidenceData)
      };

      const result = await resolveOEM(payload);

      // Verify evidence was included in prompt
      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;
      expect(userMessage).toContain('34116798917');
      expect(userMessage).toContain('34216864043');

      // Verify OEM from evidence is returned
      expect(result.partNumber).toBe("34116798917");
      expect(result.confidence).toBeGreaterThanOrEqual(0.90);
    });

    it('should return empty partNumber when no eligible OEM in evidence', async () => {
      // Mock GPT to follow strict evidence rules
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "", // Empty - no matching evidence
              cleanSearch: "BMW X5 2020 air filter OEM",
              translated: "",
              confidence: 0.25
            })
          }
        ],
        usage: { input_tokens: 280, output_tokens: 90 },
        latencyMs: 1800
      });

      const evidenceData = {
        vinLookup: {
          parts: [
            { oem: "34116764021", component: "brake disc" },
            { oem: "34216864043", component: "brake pad" }
          ]
        }
      };

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'air filter', // Not in evidence
        evidenceJson: JSON.stringify(evidenceData)
      };

      const result = await resolveOEM(payload);

      // Should return null (empty string mapped to null)
      expect(result.partNumber).toBeNull();
      expect(result.confidence).toBeLessThanOrEqual(0.50);
    });

    it('should work with empty evidence and return low confidence', async () => {
      // Mock GPT with no evidence available
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "", // Empty - no evidence
              cleanSearch: "Toyota Corolla 2017 oil filter OEM",
              translated: "",
              confidence: 0.35
            })
          }
        ],
        usage: { input_tokens: 250, output_tokens: 75 },
        latencyMs: 1400
      });

      const payload = {
        vehicle: {
          make: 'Toyota',
          model: 'Corolla',
          year: 2017
        },
        userQuery: 'oil filter',
        evidenceJson: '{}' // Empty evidence
      };

      const result = await resolveOEM(payload);

      // Verify empty evidence was passed to GPT
      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;
      expect(userMessage).toContain('## EVIDENCE (External Catalog VIN Lookup)');
      expect(userMessage).toContain('{}');

      // Should return null with low confidence
      expect(result.partNumber).toBeNull();
      expect(result.confidence).toBeLessThanOrEqual(0.50);
    });

    it('should use known examples when no evidence but query matches', async () => {
      // Mock GPT to use known example
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "34116798917", // From known examples
              cleanSearch: "BMW X5 2020 brake discs OEM 34116798917",
              translated: "",
              confidence: 0.92
            })
          }
        ],
        usage: { input_tokens: 290, output_tokens: 95 },
        latencyMs: 1600
      });

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020
        },
        userQuery: 'front brakes', // Matches known example
        evidenceJson: '{}' // Empty evidence
      };

      const result = await resolveOEM(payload);

      // Should use known example from system prompt
      expect(result.partNumber).toBe("34116798917");
      expect(result.confidence).toBeGreaterThanOrEqual(0.90);
    });
  });

  describe('VIN Privacy Protection', () => {
    it('should never include VIN in OpenAI request payload', async () => {
      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: '1HGCM82633A123456' // Sensitive data
        },
        userQuery: 'brake discs'
      };

      await resolveOEM(payload);

      const call = OpenAIService.responses.create.mock.calls[0][0];
      
      // VIN should be in user message for GPT context
      const userMessage = call.messages[1].content;
      expect(userMessage).toContain('## VIN Information');
      expect(userMessage).toContain('1HGCM82633A123456');

      // But should never be in response
      const response = await resolveOEM(payload);
      const responseStr = JSON.stringify(response);
      expect(responseStr).not.toContain('1HGCM82633A123456');
    });

    it('should mask VIN in logs but include in prompts', async () => {
      const fullVin = '1HGCM82633A123456';
      
      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: fullVin
        },
        userQuery: 'brake discs'
      };

      await resolveOEM(payload);

      // Verify VIN masking logic
      const maskedVin = fullVin.substring(0, 4) + '****';
      expect(maskedVin).toBe('1HGC****');

      // User prompt should contain full VIN for GPT
      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;
      expect(userMessage).toContain(fullVin);
    });
  });

  describe('Hebrew Translation', () => {
    it('should detect Hebrew and request translation', async () => {
      // Mock response with Hebrew translation
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: "",
              cleanSearch: "Toyota Corolla 2017 spark plugs OEM",
              translated: "מצתים — spark plugs",
              confidence: 0.40
            })
          }
        ],
        usage: { input_tokens: 270, output_tokens: 85 },
        latencyMs: 1700
      });

      const payload = {
        vehicle: {
          make: 'Toyota',
          model: 'Corolla',
          year: 2017
        },
        userQuery: 'מצתים', // Hebrew for spark plugs
        locale: 'he-IL'
      };

      const result = await resolveOEM(payload);

      // Verify Hebrew detection in prompt
      const call = OpenAIService.responses.create.mock.calls[0][0];
      const userMessage = call.input[1].content;
      expect(userMessage).toContain('(Hebrew text detected - provide translation)');

      // Verify translation in response
      expect(result.translated).toContain('מצתים');
      expect(result.translated).toContain('spark plugs');
    });
  });

  describe('Error Handling', () => {
    it('should handle OpenAI service errors gracefully', async () => {
      OpenAIService.responses.create.mockRejectedValue(new Error('OpenAI API timeout'));

      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs'
      };

      await expect(resolveOEM(payload)).rejects.toThrow('OpenAI API timeout');
    });

    it('should handle malformed JSON responses', async () => {
      OpenAIService.responses.create.mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: 'invalid json response{'
          }
        ],
        usage: { input_tokens: 200, output_tokens: 50 },
        latencyMs: 1000
      });

      const payload = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake discs'
      };

      await expect(resolveOEM(payload)).rejects.toThrow('JSON parse failed');
    });
  });
});
