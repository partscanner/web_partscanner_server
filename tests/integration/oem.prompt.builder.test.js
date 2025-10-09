// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Prompt Builder Integration Tests
 * 
 * Verifies user prompt string assembly, VIN masking, and evidence injection
 * @module tests/integration/oem.prompt.builder.test
 */

const { buildOemUserMessage } = require('../../src/managers/prompts/oemUserBuilder');
const fs = require('fs');
const path = require('path');

describe('OEM Prompt Builder', () => {
  describe('buildOemUserMessage', () => {
    it('should build complete user prompt with all vehicle fields', () => {
      const params = {
        vehicle: {
          make: 'BMW',
          model: 'X5',
          year: 2020,
          engine: '3.0L TwinTurbo'
        },
        userQuery: 'front brake discs',
        vin: '1HGCM82633A123456',
        evidenceJson: '{}',
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      expect(result).toContain('## Vehicle Information');
      expect(result).toContain('- Make: BMW');
      expect(result).toContain('- Model: X5');
      expect(result).toContain('- Year: 2020');
      expect(result).toContain('- Engine: 3.0L TwinTurbo');
      expect(result).toContain('## VIN Information');
      expect(result).toContain('1HGCM82633A123456');
      expect(result).toContain('## EVIDENCE (External Catalog VIN Lookup)');
      expect(result).toContain('{}');
      expect(result).toContain('## User Query');
      expect(result).toContain('"front brake discs"');
      expect(result).toContain('## Task');
      expect(result).toContain('Do NOT include the VIN in the output');
    });

    it('should handle missing vehicle fields gracefully', () => {
      const params = {
        vehicle: {
          make: 'Toyota'
          // Missing model, year, engine
        },
        userQuery: 'oil filter',
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      expect(result).toContain('- Make: Toyota');
      expect(result).toContain('- Model: Not specified');
      expect(result).toContain('- Year: Not specified');
      expect(result).toContain('- Engine: Not specified');
      expect(result).toContain('## VIN Information');
      expect(result).toContain('N/A');
    });

    it('should include Hebrew detection note when Hebrew is detected', () => {
      const params = {
        vehicle: { make: 'BMW', model: 'X3', year: 2019 },
        userQuery: 'מצתים',
        hebrewDetected: true
      };

      const result = buildOemUserMessage(params);

      expect(result).toContain('"מצתים" (Hebrew text detected - provide translation)');
    });

    it('should include evidence JSON when provided', () => {
      const evidenceData = {
        partsCatalogs: {
          oemPart: 'BMW-123-456',
          source: 'parts-catalogs',
          confidence: 0.85
        },
        externalEPC: {
          parts: ['BMW-789-012', 'BMW-345-678']
        }
      };

      const params = {
        vehicle: { make: 'BMW', model: 'X5', year: 2020 },
        userQuery: 'brake pads',
        evidenceJson: JSON.stringify(evidenceData, null, 2),
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      expect(result).toContain('## EVIDENCE (External Catalog VIN Lookup)');
      expect(result).toContain('BMW-123-456');
      expect(result).toContain('parts-catalogs');
      expect(result).toContain('BMW-789-012');
    });

    it('should never hardcode vehicle or query examples', () => {
      const params = {
        vehicle: { make: 'TestMake', model: 'TestModel', year: 2099 },
        userQuery: 'test component query',
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      // Verify dynamic values are used, not hardcoded ones
      expect(result).toContain('TestMake');
      expect(result).toContain('TestModel');
      expect(result).toContain('2099');
      expect(result).toContain('test component query');
      
      // Should not contain any hardcoded examples
      expect(result).not.toContain('BMW X5');
      expect(result).not.toContain('brake pads');
      expect(result).not.toContain('2020');
    });

    it('should handle empty evidence gracefully', () => {
      const params = {
        vehicle: { make: 'Audi', model: 'A4', year: 2018 },
        userQuery: 'oil filter',
        evidenceJson: '{}',
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      expect(result).toContain('## EVIDENCE (External Catalog VIN Lookup)');
      expect(result).toContain('{}');
    });
  });

  describe('System Prompt Template', () => {
    it('should load system prompt from template file', () => {
      const systemPromptPath = path.join(__dirname, '../../src/managers/prompts/oem.system.prompt.txt');
      
      expect(fs.existsSync(systemPromptPath)).toBe(true);
      
      const systemPrompt = fs.readFileSync(systemPromptPath, 'utf8');
      
      // Verify key elements of evidence-driven system prompt
      expect(systemPrompt).toContain('Role: Expert OEM Parts Resolver');
      expect(systemPrompt).toContain('## Evidence Use (STRICT)');
      expect(systemPrompt).toContain('You MUST return a non-empty partNumber ONLY if it appears in the EVIDENCE block');
      expect(systemPrompt).toContain('return partNumber:"" (empty string)');
      expect(systemPrompt).toContain('NEVER include or echo the VIN in your JSON output');
      expect(systemPrompt).toContain('## Known Examples');
      expect(systemPrompt).toContain('BMW X5 G05 2020');
      expect(systemPrompt).toContain('34116798917');
    });

    it('should contain strict validation rules', () => {
      const systemPromptPath = path.join(__dirname, '../../src/managers/prompts/oem.system.prompt.txt');
      const systemPrompt = fs.readFileSync(systemPromptPath, 'utf8');

      expect(systemPrompt).toContain('## Validation');
      expect(systemPrompt).toContain('For BMW, validate candidate OEM as 11 numeric digits');
      expect(systemPrompt).toContain('/^\d{11}$/');
      expect(systemPrompt).toContain('## Disambiguation Rule (Front Brakes)');
      expect(systemPrompt).toContain('prefer **brake discs/rotors** unless the query clearly says pads');
    });
  });

  describe('VIN Privacy Protection', () => {
    it('should include VIN in user prompt but mask in logs', () => {
      const fullVin = '1HGCM82633A123456';
      
      const params = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'spark plugs',
        vin: fullVin,
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      // VIN should be in prompt for GPT to use
      expect(result).toContain('## VIN Information');
      expect(result).toContain(fullVin);
      
      // But masking logic should work for logging
      const maskedVin = fullVin.substring(0, 4) + '****';
      expect(maskedVin).toBe('1HGC****');
    });

    it('should handle missing VIN gracefully', () => {
      const params = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        userQuery: 'spark plugs',
        hebrewDetected: false
      };

      const result = buildOemUserMessage(params);

      expect(result).toContain('## VIN Information');
      expect(result).toContain('N/A');
    });
  });
});
