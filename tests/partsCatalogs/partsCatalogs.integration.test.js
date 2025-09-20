/**
 * Parts-Catalogs.com integration tests
 * 
 * Tests integration with OEM extraction flow
 * @module tests/partsCatalogs/partsCatalogs.integration.test
 */

const { resolveOEM } = require('../../src/managers/OpenAIManager');
const PartsCatalogsService = require('../../src/services/PartsCatalogsService');

// Mock dependencies
jest.mock('../../src/services/PartsCatalogsService');
jest.mock('../../src/integrations/OpenAIService');

// Mock OpenAI Service to return predictable responses
const OpenAIService = require('../../src/integrations/OpenAIService');

describe('Parts-Catalogs Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock OpenAI service to return a basic response
    OpenAIService.responses = {
      create: jest.fn().mockResolvedValue({
        status: 'completed',
        output: [
          {
            type: 'text',
            text: JSON.stringify({
              partNumber: 'MOCK-OEM-123',
              cleanSearch: 'BMW X5 2020 brake pads OEM MOCK-OEM-123',
              translated: '',
              confidence: 0.75
            })
          }
        ],
        usage: { input_tokens: 100, output_tokens: 50 },
        latency: 1000
      })
    };
  });

  describe('OEM Resolution with Parts-Catalogs', () => {
    it('should use Parts-Catalogs result when VIN is available and OEM is found', async () => {
      // Mock Parts-Catalogs to return an OEM part
      PartsCatalogsService.searchPartsByVin.mockResolvedValue({
        oemPart: 'PARTS-CAT-789',
        source: 'parts-catalogs',
        confidence: 0.85,
        latency: 250
      });

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          engine: '3.0L',
          vin: '1HGCM82633A123456'
        },
        userQuery: 'brake pads',
        locale: 'en-US'
      };

      const result = await resolveOEM(payload);

      // Verify Parts-Catalogs was called
      expect(PartsCatalogsService.searchPartsByVin).toHaveBeenCalledWith('1HGCM82633A123456');

      // Verify OpenAI was called with enriched prompt
      expect(OpenAIService.responses.create).toHaveBeenCalled();
      const openaiCall = OpenAIService.responses.create.mock.calls[0][0];
      
      // Check that the system prompt includes Parts-Catalogs information
      expect(openaiCall.input).toContain('PARTS-CAT-789');
      expect(openaiCall.input).toContain('parts-catalogs.com');

      // Result should be valid
      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');
      expect(result).toHaveProperty('confidence');
    });

    it('should continue with GPT-only flow when Parts-Catalogs returns no results', async () => {
      // Mock Parts-Catalogs to return no results
      PartsCatalogsService.searchPartsByVin.mockResolvedValue({
        oemPart: null,
        source: null,
        confidence: 0,
        latency: 200
      });

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'brake pads',
        locale: 'en-US'
      };

      const result = await resolveOEM(payload);

      // Verify Parts-Catalogs was called
      expect(PartsCatalogsService.searchPartsByVin).toHaveBeenCalledWith('1HGCM82633A123456');

      // Verify OpenAI was called but prompt should indicate no external catalogs found
      expect(OpenAIService.responses.create).toHaveBeenCalled();
      const openaiCall = OpenAIService.responses.create.mock.calls[0][0];
      
      // Check that prompt indicates no external catalog results
      expect(openaiCall.input).toContain('No OEM candidates found from external catalogs');

      // Result should still be valid
      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');
    });

    it('should continue with GPT-only flow when no VIN is provided', async () => {
      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          engine: '3.0L'
          // No VIN provided
        },
        userQuery: 'brake pads',
        locale: 'en-US'
      };

      const result = await resolveOEM(payload);

      // Verify Parts-Catalogs was NOT called
      expect(PartsCatalogsService.searchPartsByVin).not.toHaveBeenCalled();

      // Verify OpenAI was called with standard prompt
      expect(OpenAIService.responses.create).toHaveBeenCalled();

      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');
    });

    it('should handle Parts-Catalogs errors gracefully', async () => {
      // Mock Parts-Catalogs to throw an error
      PartsCatalogsService.searchPartsByVin.mockRejectedValue(new Error('API timeout'));

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'brake pads',
        locale: 'en-US'
      };

      const result = await resolveOEM(payload);

      // Verify Parts-Catalogs was called
      expect(PartsCatalogsService.searchPartsByVin).toHaveBeenCalledWith('1HGCM82633A123456');

      // Should not fail the entire OEM resolution
      expect(result).toHaveProperty('partNumber');
      expect(result).toHaveProperty('cleanSearch');

      // OpenAI should still be called (fallback)
      expect(OpenAIService.responses.create).toHaveBeenCalled();
    });

    it('should respect Parts-Catalogs disabled configuration', async () => {
      // Mock service to return disabled response
      PartsCatalogsService.searchPartsByVin.mockResolvedValue({
        oemPart: null,
        source: null,
        confidence: 0,
        latency: 5,
        disabled: true
      });

      const payload = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'brake pads',
        locale: 'en-US'
      };

      const result = await resolveOEM(payload);

      // Should still call the service (which handles disabled state internally)
      expect(PartsCatalogsService.searchPartsByVin).toHaveBeenCalled();

      // Should continue with normal flow
      expect(OpenAIService.responses.create).toHaveBeenCalled();
      expect(result).toHaveProperty('partNumber');
    });
  });

  describe('Prompt Enhancement', () => {
    it('should include Parts-Catalogs OEM in both system and user prompts', async () => {
      PartsCatalogsService.searchPartsByVin.mockResolvedValue({
        oemPart: 'EXTERNAL-OEM-999',
        source: 'parts-catalogs',
        confidence: 0.9,
        latency: 300
      });

      const payload = {
        vehicle: {
          make: 'Mercedes',
          model: 'C-Class',
          year: 2019,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'oil filter',
        locale: 'en-US'
      };

      await resolveOEM(payload);

      expect(OpenAIService.responses.create).toHaveBeenCalled();
      const openaiCall = OpenAIService.responses.create.mock.calls[0][0];

      // Verify OEM candidate is mentioned in the prompt
      expect(openaiCall.input).toContain('EXTERNAL-OEM-999');
      expect(openaiCall.input).toContain('parts-catalogs.com');
      
      // Verify instructions about using the external candidate
      expect(openaiCall.input).toContain('Consider this candidate');
      expect(openaiCall.input).toContain('verify compatibility');
    });

    it('should indicate no external results when Parts-Catalogs returns nothing', async () => {
      PartsCatalogsService.searchPartsByVin.mockResolvedValue({
        oemPart: null,
        source: null,
        confidence: 0,
        latency: 150
      });

      const payload = {
        vehicle: {
          make: 'Mercedes',
          model: 'C-Class',
          year: 2019,
          vin: '1HGCM82633A123456'
        },
        userQuery: 'oil filter',
        locale: 'en-US'
      };

      await resolveOEM(payload);

      expect(OpenAIService.responses.create).toHaveBeenCalled();
      const openaiCall = OpenAIService.responses.create.mock.calls[0][0];

      // Verify fallback message is included
      expect(openaiCall.input).toContain('No OEM candidates found from external catalogs');
      expect(openaiCall.input).toContain('Rely on your knowledge and web search capabilities');
    });
  });
});
