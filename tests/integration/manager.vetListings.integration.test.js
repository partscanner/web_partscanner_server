// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI/OEM functionality which is not part of the new architecture.
/**
 * OpenAI Manager - Stage 2 vetListings Integration Tests
 * Tests OpenAIManager.vetListings with mocked OpenAIService transport
 * Validates evidence-based matching, penalty keywords, and confidence calibration
 * 
 * @jest-environment node
 */

// Set environment before imports
process.env.OPENAI_API_KEY = 'test-key-integration';
process.env.OPENAI_MODE = 'live'; // Use live mode but mock service
process.env.OPENAI_ENABLED = 'true';
process.env.OPENAI_VETTING_ENABLED = 'true';

const OpenAIManager = require('../../src/managers/OpenAIManager');

// Test fixtures - use marketplace data as input
const amazonFixtureA = require('../fixtures/marketplaces/amazon/scenario-a-honda-civic-brake-pads.json');
const amazonFixtureB = require('../fixtures/marketplaces/amazon/scenario-b-kia-sportage-turbo.json');
const amazonFixtureC = require('../fixtures/marketplaces/amazon/scenario-c-toyota-corolla-alternator.json');
const ebayFixtureA = require('../fixtures/marketplaces/ebay/scenario-a-honda-civic-brake-pads.json');

// Mock OpenAI Service to return deterministic vetting responses
jest.mock('../../src/integrations/OpenAIService', () => ({
  responses: {
    create: jest.fn().mockImplementation(async ({ input, model }) => {
      const inputStr = typeof input === 'string' ? input : JSON.stringify(input);
      
      // Analyze the item being vetted based on title in input
      if (inputStr.includes('Genuine Honda Brake Pads Front 45022-S9A-000')) {
        return {
          output_text: JSON.stringify({
            isMatch: true,
            confidence: 0.92,
            matchedOEM: '45022-S9A-000',
            reasoning: 'Title explicitly contains exact OEM part number 45022-S9A-000 with Genuine Honda branding'
          })
        };
      }
      
      if (inputStr.includes('OEM Kia Turbo Core 28231-2F000')) {
        return {
          output_text: JSON.stringify({
            isMatch: true,
            confidence: 0.89,
            matchedOEM: '28231-2F000',
            reasoning: 'OEM branding with exact part number 28231-2F000 for Kia Sportage turbo'
          })
        };
      }
      
      if (inputStr.includes('Toyota Corolla Alternator 27060-0T020')) {
        return {
          output_text: JSON.stringify({
            isMatch: true,
            confidence: 0.91,
            matchedOEM: '27060-0T020',
            reasoning: 'Exact Toyota OEM alternator part number match for Corolla'
          })
        };
      }
      
      // Toy/model items should be rejected
      if (inputStr.includes('1:18 Scale Model') || inputStr.includes('Toy Car') || 
          inputStr.includes('דגם רכב') || inputStr.includes('Hot Wheels') ||
          inputStr.includes('LEGO') || inputStr.includes('RC Remote Control') ||
          inputStr.includes('模型車玩具')) {
        return {
          output_text: JSON.stringify({
            isMatch: false,
            confidence: 0.12,
            matchedOEM: null,
            reasoning: 'Item identified as toy/model/replica based on scale indicators and toy keywords'
          })
        };
      }
      
      // Universal/aftermarket/ambiguous items
      if (inputStr.includes('Universal') || inputStr.includes('Compatible') ||
          inputStr.includes('Aftermarket') || inputStr.includes('Various Models')) {
        return {
          output_text: JSON.stringify({
            isMatch: false,
            confidence: 0.35,
            matchedOEM: null,
            reasoning: 'Generic/universal part without specific OEM evidence'
          })
        };
      }
      
      // Default response for unmatched items
      return {
        output_text: JSON.stringify({
          isMatch: false,
          confidence: 0.25,
          matchedOEM: null,
          reasoning: 'Insufficient evidence to confirm OEM match'
        })
      };
    })
  }
}));

describe('OpenAI Manager - Stage 2 vetListings Integration', () => {

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Evidence-Based Matching', () => {
    test('should match items with explicit OEM numbers in title', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic 2018 brake pads OEM 45022-S9A-000',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      expect(result.items).toHaveLength(3);
      
      // Find the genuine OEM item
      const genuineItem = result.items.find(item => 
        item.title.includes('45022-S9A-000'));
      
      expect(genuineItem).toMatchObject({
        isMatch: true,
        confidence: 0.92,
        matchedOEM: '45022-S9A-000'
      });
      
      // Original properties should be preserved
      expect(genuineItem.title).toContain('Genuine Honda Brake Pads');
      expect(genuineItem.priceValue).toBe(89.99);
      expect(genuineItem.source).toBe('amazon');
    });

    test('should reject toy/model items with penalty keywords', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic 2018 brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // Find toy/model items
      const toyItems = result.items.filter(item => 
        item.title.includes('1:18') || item.title.includes('Toy') || item.title.includes('דגם'));
      
      expect(toyItems.length).toBeGreaterThan(0);
      
      toyItems.forEach(item => {
        expect(item.isMatch).toBe(false);
        expect(item.confidence).toBeLessThanOrEqual(0.20);
        expect(item.matchedOEM).toBeNull();
      });
    });

    test('should handle ambiguous universal parts with medium confidence', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic 2018 brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // Find universal/aftermarket items
      const universalItem = result.items.find(item => 
        item.title.includes('Universal') || item.title.includes('Compatible'));
      
      if (universalItem) {
        expect(universalItem.isMatch).toBe(false);
        expect(universalItem.confidence).toBeLessThan(0.70);
        expect(universalItem.confidence).toBeGreaterThan(0.20);
        expect(universalItem.matchedOEM).toBeNull();
      }
    });
  });

  describe('Multi-Provider Vetting', () => {
    test('should vet items from multiple providers consistently', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic 2018 brake pads OEM 45022-S9A-000',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: amazonFixtureA,
          ebay: ebayFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      expect(result.items).toHaveLength(6); // 3 Amazon + 3 eBay
      
      // Should have exactly 2 good matches (one from each provider)
      const goodMatches = result.items.filter(item => item.isMatch === true);
      expect(goodMatches).toHaveLength(2);
      
      // Both should have high confidence and correct OEM
      goodMatches.forEach(match => {
        expect(match.confidence).toBeGreaterThanOrEqual(0.89);
        expect(match.matchedOEM).toBe('45022-S9A-000');
      });
      
      // Verify telemetry
      expect(result.telemetry).toMatchObject({
        reviewed: 6,
        matches: 2,
        matchRate: expect.closeTo(2/6, 2)
      });
    });
  });

  describe('Hebrew/International Content', () => {
    test('should detect and reject Hebrew toy keywords', async () => {
      const payload = {
        vehicle: { make: 'Kia', model: 'Sportage', year: 2017 },
        searchClean: 'Kia Sportage 2017 turbo core OEM 28231-2F000',
        oemNumbers: ['28231-2F000'],
        itemsByProvider: {
          amazon: amazonFixtureB
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // Find Hebrew toy item
      const hebrewToyItem = result.items.find(item => 
        item.title.includes('模型車玩具'));
      
      if (hebrewToyItem) {
        expect(hebrewToyItem.isMatch).toBe(false);
        expect(hebrewToyItem.confidence).toBeLessThanOrEqual(0.20);
      }
      
      // Find genuine OEM item
      const genuineItem = result.items.find(item => 
        item.title.includes('28231-2F000'));
      
      expect(genuineItem.isMatch).toBe(true);
      expect(genuineItem.matchedOEM).toBe('28231-2F000');
    });
  });

  describe('Supersession Handling', () => {
    test('should recognize current OEM in supersession scenario', async () => {
      const payload = {
        vehicle: { make: 'Toyota', model: 'Corolla', year: 2016 },
        searchClean: 'Toyota Corolla 2016 alternator OEM 27060-0T020',
        oemNumbers: ['27060-0T020'], // Current part, not superseded 27060-0T010
        itemsByProvider: {
          amazon: amazonFixtureC
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // Find genuine alternator with current OEM
      const genuineItem = result.items.find(item => 
        item.title.includes('27060-0T020'));
      
      expect(genuineItem).toMatchObject({
        isMatch: true,
        matchedOEM: '27060-0T020',
        confidence: expect.any(Number)
      });
      
      expect(genuineItem.confidence).toBeGreaterThanOrEqual(0.90);
    });
  });

  describe('Guardrails and Post-Processing', () => {
    test('should never invent OEM numbers not in title/description', async () => {
      // Create mock item without explicit OEM
      const itemsWithoutOEM = [{
        title: 'High Quality Brake Pads for Honda Civic',
        priceValue: 35.99,
        currency: 'USD',
        source: 'amazon'
      }];
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: itemsWithoutOEM
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // Should not invent OEM numbers
      result.items.forEach(item => {
        if (!item.title.match(/\d{5}-[A-Z0-9\-]+/)) {
          expect(item.matchedOEM).toBeNull();
        }
      });
    });

    test('should round confidence to 2 decimal places', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA.slice(0, 1) // Just one item
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      result.items.forEach(item => {
        expect(Number.isInteger(item.confidence * 100)).toBe(true);
        expect(item.confidence).toBeGreaterThanOrEqual(0);
        expect(item.confidence).toBeLessThanOrEqual(1);
      });
    });

    test('should preserve original item properties while adding vetting fields', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      result.items.forEach((item, index) => {
        const originalItem = amazonFixtureA[index];
        
        // Original properties preserved
        expect(item.title).toBe(originalItem.title);
        expect(item.priceValue).toBe(originalItem.priceValue);
        expect(item.currency).toBe(originalItem.currency);
        expect(item.source).toBe(originalItem.source);
        
        // New vetting fields added
        expect(item).toHaveProperty('isMatch');
        expect(item).toHaveProperty('confidence');
        expect(item).toHaveProperty('matchedOEM');
        
        // Vetting field types
        expect(typeof item.isMatch).toBe('boolean');
        expect(typeof item.confidence).toBe('number');
        expect(item.matchedOEM === null || typeof item.matchedOEM === 'string').toBe(true);
      });
    });
  });

  describe('VIN Privacy', () => {
    test('should never expose VIN in vetting process or results', async () => {
      const payload = {
        vehicle: { 
          make: 'Honda', 
          model: 'Civic', 
          year: 2018,
          vin: '1HGBH41JXMN123456'
        },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // VIN should never appear in any result field
      const resultStr = JSON.stringify(result);
      expect(resultStr).not.toContain('1HGBH41JXMN123456');
      
      // VIN should not be passed to OpenAI service
      const OpenAIService = require('../../src/integrations/OpenAIService');
      const serviceCalls = OpenAIService.responses.create.mock.calls;
      
      serviceCalls.forEach(call => {
        const callStr = JSON.stringify(call);
        expect(callStr).not.toContain('1HGBH41JXMN123456');
      });
    });
  });

  describe('Telemetry and Metrics', () => {
    test('should provide accurate telemetry data', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      expect(result.telemetry).toMatchObject({
        reviewed: amazonFixtureA.length,
        matches: expect.any(Number),
        matchRate: expect.any(Number),
        avgConfidence: expect.any(Number)
      });
      
      // Telemetry should be mathematically consistent
      const actualMatches = result.items.filter(item => item.isMatch === true).length;
      expect(result.telemetry.matches).toBe(actualMatches);
      
      const actualMatchRate = actualMatches / result.items.length;
      expect(result.telemetry.matchRate).toBeCloseTo(actualMatchRate, 2);
      
      const actualAvgConfidence = result.items.reduce((sum, item) => sum + item.confidence, 0) / result.items.length;
      expect(result.telemetry.avgConfidence).toBeCloseTo(actualAvgConfidence, 2);
    });
  });

  describe('Error Handling', () => {
    test('should handle AI service errors gracefully', async () => {
      const OpenAIService = require('../../src/integrations/OpenAIService');
      OpenAIService.responses.create.mockRejectedValueOnce(
        new Error('OpenAI service timeout')
      );
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      await expect(OpenAIManager.vetListings(payload)).rejects.toThrow('OpenAI service timeout');
    });

    test('should handle malformed AI responses', async () => {
      const OpenAIService = require('../../src/integrations/OpenAIService');
      OpenAIService.responses.create.mockResolvedValueOnce({
        output_text: 'invalid json{' 
      });
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA.slice(0, 1)
        }
      };
      
      await expect(OpenAIManager.vetListings(payload)).rejects.toThrow();
    });
  });

  describe('Flag Behavior', () => {
    test('should return null vetting fields when OPENAI_VETTING_ENABLED=false', async () => {
      const originalFlag = process.env.OPENAI_VETTING_ENABLED;
      process.env.OPENAI_VETTING_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // Should return items with null vetting fields
      result.items.forEach(item => {
        expect(item.isMatch).toBe(false); // Default fallback
        expect(item.confidence).toBe(0.00); // Default fallback
        expect(item.matchedOEM).toBeNull();
      });
      
      // Should not call OpenAI service
      const OpenAIService = require('../../src/integrations/OpenAIService');
      const callsBefore = OpenAIService.responses.create.mock.calls.length;
      
      await OpenAIManager.vetListings(payload);
      
      expect(OpenAIService.responses.create.mock.calls.length).toBe(callsBefore);
      
      process.env.OPENAI_VETTING_ENABLED = originalFlag;
    });

    test('should use deterministic fallback when OPENAI_ENABLED=false', async () => {
      const originalFlag = process.env.OPENAI_ENABLED;
      process.env.OPENAI_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: amazonFixtureA
        }
      };
      
      const result = await OpenAIManager.vetListings(payload);
      
      // All items should get deterministic fallback values
      result.items.forEach(item => {
        expect(item.isMatch).toBe(false);
        expect(item.confidence).toBe(0.00);
        expect(item.matchedOEM).toBeNull();
      });
      
      process.env.OPENAI_ENABLED = originalFlag;
    });
  });
});
