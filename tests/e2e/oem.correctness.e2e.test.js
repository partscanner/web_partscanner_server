// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OEM Correctness E2E Tests
 * Tests deterministic Stage 1 OEM resolution across multiple scenarios
 * Uses fixtures to ensure repeatable results with/without VIN
 * 
 * @jest-environment node
 */

// Set required environment variables BEFORE importing any modules
process.env.MARKET_AMAZON_API_KEY = 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = 'test-ebay-key';  
process.env.MARKET_TEMU_API_KEY = 'test-temu-key';
process.env.OPENAI_API_KEY = 'test-openai-key';
process.env.OPENAI_MODE = 'mock';
process.env.OPENAI_ENABLED = 'true';

const request = require('supertest');

// Store original env for cleanup
const originalEnv = { ...process.env };

// Load test fixtures
const scenarioA = require('../fixtures/openai/resolveOEM/scenario-a-honda-civic-brake-pads.json');
const scenarioB = require('../fixtures/openai/resolveOEM/scenario-b-kia-sportage-turbo-hebrew.json');
const scenarioC = require('../fixtures/openai/resolveOEM/scenario-c-toyota-corolla-alternator-supersession.json');
const scenarioD = require('../fixtures/openai/resolveOEM/scenario-d-negative-unknown-part.json');

afterAll(() => {
  // Restore original environment
  Object.keys(process.env).forEach(key => {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  });
  Object.assign(process.env, originalEnv);
});

// Mock OpenAI Manager to return deterministic responses based on fixtures
jest.mock('../../src/managers/OpenAIManager', () => {
  const original = jest.requireActual('../../src/managers/OpenAIManager');
  
  return {
    ...original,
    resolveOEM: jest.fn().mockImplementation(async (payload) => {
      const { vehicle, userQuery } = payload;
      
      // Load fixtures lazily inside the mock to avoid scope issues
      const mockScenarioA = require('../fixtures/openai/resolveOEM/scenario-a-honda-civic-brake-pads.json');
      const mockScenarioB = require('../fixtures/openai/resolveOEM/scenario-b-kia-sportage-turbo-hebrew.json');
      const mockScenarioC = require('../fixtures/openai/resolveOEM/scenario-c-toyota-corolla-alternator-supersession.json');
      const mockScenarioD = require('../fixtures/openai/resolveOEM/scenario-d-negative-unknown-part.json');
      
      // Scenario A: Honda Civic brake pads
      if (vehicle.make === 'Honda' && vehicle.model === 'Civic' && userQuery.includes('brake')) {
        return vehicle.vin ? mockScenarioA.with_vin.expected_output : mockScenarioA.expected_output;
      }
      
      // Scenario B: Kia Sportage turbo (Hebrew)
      if (vehicle.make === 'Kia' && vehicle.model === 'Sportage' && userQuery.includes('טורבו')) {
        return vehicle.vin ? mockScenarioB.with_vin.expected_output : mockScenarioB.expected_output;
      }
      
      // Scenario C: Toyota Corolla alternator
      if (vehicle.make === 'Toyota' && vehicle.model === 'Corolla' && userQuery.includes('alternator')) {
        return vehicle.vin ? mockScenarioC.with_vin.expected_output : mockScenarioC.expected_output;
      }
      
      // Scenario D: Ford F-150 flux capacitor (negative)
      if (vehicle.make === 'Ford' && vehicle.model === 'F-150' && userQuery.includes('flux')) {
        return vehicle.vin ? mockScenarioD.with_vin.expected_output : mockScenarioD.expected_output;
      }
      
      // Default fallback (should not happen in these tests)
      return {
        partNumber: null,
        cleanSearch: `${vehicle.make} ${vehicle.model} ${vehicle.year} ${userQuery} genuine OEM`,
        translated: '',
        confidence: 0.25
      };
    })
  };
});

// Import app after environment setup and mocks
const app = require('../../app');

describe('OEM Correctness E2E - Stage 1 Resolution', () => {
  
  describe('Scenario A: Honda Civic 2018 - Brake Pads (English)', () => {
    const basePayload = {
      manufacturer: scenarioA.input.vehicle.make,
      model: scenarioA.input.vehicle.model,
      year: scenarioA.input.vehicle.year,
      engine: scenarioA.input.vehicle.engine,
      userQuery: scenarioA.input.userQuery,
      locale: scenarioA.input.locale
    };

    test('should extract correct OEM without VIN', async () => {
      const response = await request(app)
        .post('/api/oem/extract')
        .send(basePayload)
        .expect(200);

      const expected = scenarioA.expected_output;
      
      expect(response.body).toMatchObject({
        partNumber: expected.partNumber,
        cleanSearch: expect.stringContaining('Honda'),
        cleanSearch: expect.stringContaining('Civic'),
        cleanSearch: expect.stringContaining('2018'),
        cleanSearch: expect.stringContaining(expected.partNumber),
        translated: expected.translated,
        confidence: expected.confidence
      });

      // Verify confidence is in high range (>= 0.90)
      expect(response.body.confidence).toBeGreaterThanOrEqual(0.90);
      
      // Verify VIN privacy (no VIN should be present)
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('1HGBH41JXMN');
    });

    test('should extract correct OEM with VIN (privacy protected)', async () => {
      const payloadWithVin = {
        ...basePayload,
        vin: '1HGBH41JXMN123456'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payloadWithVin)
        .expect(200);

      const expected = scenarioA.with_vin.expected_output;
      
      expect(response.body).toMatchObject({
        partNumber: expected.partNumber,
        cleanSearch: expect.stringContaining('Honda'),
        cleanSearch: expect.stringContaining(expected.partNumber),
        translated: expected.translated,
        confidence: expected.confidence
      });

      // VIN should improve confidence
      expect(response.body.confidence).toBeGreaterThanOrEqual(0.95);
      
      // Critical: Verify VIN never exposed in response
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('1HGBH41JXMN123456');
      expect(responseString).not.toContain('vin');
    });
  });

  describe('Scenario B: Kia Sportage 2017 - Turbo Core (Hebrew)', () => {
    const basePayload = {
      manufacturer: scenarioB.input.vehicle.make,
      model: scenarioB.input.vehicle.model,
      year: scenarioB.input.vehicle.year,
      engine: scenarioB.input.vehicle.engine,
      userQuery: scenarioB.input.userQuery,
      locale: scenarioB.input.locale
    };

    test('should detect Hebrew and provide translation with VIN', async () => {
      const payloadWithVin = {
        ...basePayload,
        vin: 'KNAFX4A61F5123456'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payloadWithVin)
        .expect(200);

      const expected = scenarioB.with_vin.expected_output;
      
      expect(response.body).toMatchObject({
        partNumber: expected.partNumber,
        cleanSearch: expect.stringContaining('Kia'),
        cleanSearch: expect.stringContaining('Sportage'),
        cleanSearch: expect.stringContaining(expected.partNumber),
        translated: expected.translated,
        confidence: expected.confidence
      });

      // Verify Hebrew translation is present and contains both languages
      expect(response.body.translated).toContain('טורבו');
      expect(response.body.translated).toContain('turbo');
      expect(response.body.translated).toContain('—');
      
      // Verify confidence is good (>= 0.88)
      expect(response.body.confidence).toBeGreaterThanOrEqual(0.88);
      
      // VIN privacy check
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('KNAFX4A61F5123456');
    });
  });

  describe('Scenario C: Toyota Corolla 2016 - Alternator (Supersession)', () => {
    const basePayload = {
      manufacturer: scenarioC.input.vehicle.make,
      model: scenarioC.input.vehicle.model,
      year: scenarioC.input.vehicle.year,
      engine: scenarioC.input.vehicle.engine,
      userQuery: scenarioC.input.userQuery
    };

    test('should return current OEM after supersession handling', async () => {
      const response = await request(app)
        .post('/api/oem/extract')
        .send(basePayload)
        .expect(200);

      const expected = scenarioC.expected_output;
      
      expect(response.body).toMatchObject({
        partNumber: expected.partNumber,
        cleanSearch: expect.stringContaining('Toyota'),
        cleanSearch: expect.stringContaining('Corolla'),
        cleanSearch: expect.stringContaining(expected.partNumber),
        confidence: expected.confidence
      });

      // Verify we get the current/superseded OEM (27060-0T020, not 27060-0T010)
      expect(response.body.partNumber).toBe('27060-0T020');
      expect(response.body.cleanSearch).toContain('27060-0T020');
      
      // Should not contain the old superseded part number
      expect(response.body.cleanSearch).not.toContain('27060-0T010');
      
      // Confidence should be exactly 0.90 for exact match
      expect(response.body.confidence).toBe(0.90);
    });
  });

  describe('Scenario D: Ford F-150 2010 - Flux Capacitor (Negative Case)', () => {
    const basePayload = {
      manufacturer: scenarioD.input.vehicle.make,
      model: scenarioD.input.vehicle.model,
      year: scenarioD.input.vehicle.year,
      engine: scenarioD.input.vehicle.engine,
      userQuery: scenarioD.input.userQuery
    };

    test('should return null OEM with low confidence for unknown part', async () => {
      const response = await request(app)
        .post('/api/oem/extract')
        .send(basePayload)
        .expect(200);

      const expected = scenarioD.expected_output;
      
      expect(response.body).toMatchObject({
        partNumber: expected.partNumber,
        cleanSearch: expect.stringContaining('Ford'),
        cleanSearch: expect.stringContaining('F-150'),
        cleanSearch: expect.stringContaining('flux capacitor'),
        translated: expected.translated,
        confidence: expected.confidence
      });

      // Critical: partNumber should be null for unknown part
      expect(response.body.partNumber).toBeNull();
      
      // Confidence should be low (< 0.60)
      expect(response.body.confidence).toBeLessThan(0.60);
      expect(response.body.confidence).toBe(0.15);
      
      // cleanSearch should still include Make/Model/Year as fallback
      expect(response.body.cleanSearch).toContain('Ford F-150 2010');
      expect(response.body.cleanSearch).toContain('genuine OEM');
    });

    test('should handle negative case with VIN (still low confidence)', async () => {
      const payloadWithVin = {
        ...basePayload,
        vin: '1FTFW1EF1AK123456'
      };

      const response = await request(app)
        .post('/api/oem/extract')
        .send(payloadWithVin)
        .expect(200);

      const expected = scenarioD.with_vin.expected_output;
      
      // Even with VIN, unknown parts should remain null
      expect(response.body.partNumber).toBeNull();
      
      // Confidence might improve slightly with VIN but still low
      expect(response.body.confidence).toBe(0.18);
      expect(response.body.confidence).toBeLessThan(0.60);
      
      // VIN privacy maintained
      const responseString = JSON.stringify(response.body);
      expect(responseString).not.toContain('TEST-VIN-XYZ999');
    });
  });

  describe('Response Consistency Validation', () => {
    test('should return consistent DTO structure across all scenarios', async () => {
      const scenarios = [
        {
          name: 'Honda Civic',
          payload: {
            manufacturer: 'Honda',
            model: 'Civic', 
            year: 2018,
            engine: '1.5L Turbo',
            userQuery: 'brake pads front'
          }
        },
        {
          name: 'Kia Sportage Hebrew',
          payload: {
            manufacturer: 'Kia',
            model: 'Sportage',
            year: 2017,
            userQuery: 'טורבו',
            locale: 'he-IL'
          }
        },
        {
          name: 'Ford F-150 Negative',
          payload: {
            manufacturer: 'Ford',
            model: 'F-150',
            year: 2010,
            userQuery: 'flux capacitor'
          }
        }
      ];

      const responses = await Promise.all(
        scenarios.map(scenario => 
          request(app)
            .post('/api/oem/extract')
            .send(scenario.payload)
        )
      );

      responses.forEach((response, index) => {
        expect(response.status).toBe(200);
        
        // All responses should have exact same structure
        expect(response.body).toHaveProperty('partNumber');
        expect(response.body).toHaveProperty('cleanSearch');
        expect(response.body).toHaveProperty('translated');
        expect(response.body).toHaveProperty('confidence');
        
        // Validate property types
        expect(response.body.partNumber === null || typeof response.body.partNumber === 'string').toBe(true);
        expect(typeof response.body.cleanSearch).toBe('string');
        expect(typeof response.body.translated).toBe('string');
        expect(typeof response.body.confidence).toBe('number');

        // Confidence should be within valid range
        expect(response.body.confidence).toBeGreaterThanOrEqual(0);
        expect(response.body.confidence).toBeLessThanOrEqual(1);
        
        // cleanSearch should always include Make/Model/Year
        const scenario = scenarios[index];
        expect(response.body.cleanSearch).toContain(scenario.payload.manufacturer);
        expect(response.body.cleanSearch).toContain(scenario.payload.model);
        expect(response.body.cleanSearch).toContain(String(scenario.payload.year));
      });
    });
  });
});
