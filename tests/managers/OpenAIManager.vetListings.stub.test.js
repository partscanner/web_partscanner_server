// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests OpenAI functionality which is not part of the new architecture.
/**
 * OpenAI Manager - Stage 2 (vetListings) Stub Tests
 * Tests deterministic behavior in mock/disabled modes
 * 
 * @jest-environment node
 */

const { vetListings } = require('../../src/managers/OpenAIManager');

describe('OpenAIManager.vetListings - Phase 2 Stubs', () => {
  let originalEnv;
  
  beforeAll(() => {
    // Preserve original environment
    originalEnv = { ...process.env };
  });

  afterAll(() => {
    // Restore original environment
    process.env = originalEnv;
  });

  beforeEach(() => {
    // Reset to mock mode for each test
    process.env.OPENAI_MODE = 'mock';
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_VETTING_ENABLED = 'true';
  });

  describe('Flags OFF - disabled modes', () => {
    test('OPENAI_ENABLED=false should return all items with isMatch=false', async () => {
      process.env.OPENAI_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic 2018 brake pads OEM',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: [
            { title: 'Honda Civic Brake Pads 45022-S9A-000 OEM', price: '$89.99' },
            { title: 'Universal Brake Pads', price: '$29.99' }
          ]
        }
      };

      const result = await vetListings(payload);

      expect(result).toBeDefined();
      expect(result.items).toHaveLength(2);
      expect(result.items.every(item => item.isMatch === false)).toBe(true);
      expect(result.items.every(item => item.confidence === 0.00)).toBe(true);
      expect(result.items.every(item => item.matchedOEM === null)).toBe(true);
      expect(result.telemetry.matches).toBe(0);
    });

    test('OPENAI_VETTING_ENABLED=false should return all items with isMatch=false', async () => {
      process.env.OPENAI_VETTING_ENABLED = 'false';
      
      const payload = {
        vehicle: { make: 'Toyota', model: 'Camry', year: 2020 },
        searchClean: 'Toyota Camry 2020 air filter OEM',
        itemsByProvider: {
          ebay: [
            { title: 'Toyota Air Filter OEM 17801-74060', price: '$15.99' }
          ]
        }
      };

      const result = await vetListings(payload);

      expect(result.items).toHaveLength(1);
      expect(result.items[0].isMatch).toBe(false);
      expect(result.items[0].confidence).toBe(0.00);
      expect(result.items[0].reason).toContain('Vetting disabled');
    });
  });

  describe('Mock mode - deterministic vetting', () => {
    test('should mark items with OEM numbers in title as matches', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Accord', year: 2019 },
        searchClean: 'Honda Accord 2019 oil filter OEM',
        oemNumbers: ['15400-PLM-A02', '15400-RTA-003'],
        itemsByProvider: {
          amazon: [
            { title: 'Honda Accord Oil Filter 15400-PLM-A02 OEM Genuine', price: '$12.99' },
            { title: 'Universal Oil Filter Compatible', price: '$8.99' },
            { title: 'Honda OEM Filter 15400-RTA-003 Original', price: '$14.50' }
          ],
          temu: [
            { title: 'Generic Car Oil Filter', price: '$5.99' }
          ]
        }
      };

      const result = await vetListings(payload);

      expect(result.items).toHaveLength(4);
      expect(result.telemetry.reviewed).toBe(4);

      // First item: contains 15400-PLM-A02 → should match
      const firstItem = result.items[0];
      expect(firstItem.isMatch).toBe(true);
      expect(firstItem.confidence).toBe(0.90);
      expect(firstItem.matchedOEM).toBe('15400-PLM-A02');
      expect(firstItem.source).toBe('amazon');

      // Second item: no OEM match → should not match
      const secondItem = result.items[1];
      expect(secondItem.isMatch).toBe(false);
      expect(secondItem.confidence).toBe(0.10);
      expect(secondItem.matchedOEM).toBe(null);

      // Third item: contains 15400-RTA-003 → should match
      const thirdItem = result.items[2];
      expect(thirdItem.isMatch).toBe(true);
      expect(thirdItem.confidence).toBe(0.90);
      expect(thirdItem.matchedOEM).toBe('15400-RTA-003');

      // Fourth item: no OEM match → should not match
      const fourthItem = result.items[3];
      expect(fourthItem.isMatch).toBe(false);
      expect(fourthItem.source).toBe('temu');

      // Telemetry validation
      expect(result.telemetry.matches).toBe(2);
      expect(result.telemetry.avgConfidence).toBeCloseTo(0.5); // (0.9 + 0.1 + 0.9 + 0.1) / 4
    });

    test('should handle empty item lists', async () => {
      const payload = {
        vehicle: { make: 'Ford', model: 'F150', year: 2021 },
        searchClean: 'Ford F150 2021 spark plugs OEM',
        oemNumbers: ['SP-493'],
        itemsByProvider: {}
      };

      const result = await vetListings(payload);

      expect(result.items).toHaveLength(0);
      expect(result.telemetry.reviewed).toBe(0);
      expect(result.telemetry.matches).toBe(0);
      expect(result.telemetry.avgConfidence).toBe(0);
    });

    test('should never expose raw VIN in vetting', async () => {
      const sensitiveVin = '1FTFW1ET5DKE12345';
      
      const payload = {
        vehicle: { 
          make: 'Ford', 
          model: 'F150', 
          year: 2021, 
          vin: sensitiveVin 
        },
        searchClean: 'Ford F150 2021 oil change kit OEM',
        oemNumbers: ['FL-820-S'],
        itemsByProvider: {
          amazon: [
            { title: 'Ford F150 Oil Change Kit FL-820-S OEM', price: '$45.99' }
          ]
        }
      };

      const result = await vetListings(payload);

      // Ensure VIN is never exposed anywhere in result
      const resultJson = JSON.stringify(result);
      expect(resultJson).not.toContain(sensitiveVin);
      
      result.items.forEach(item => {
        expect(JSON.stringify(item)).not.toContain(sensitiveVin);
      });
    });

    test('should preserve original item properties', async () => {
      const originalItem = {
        id: 'amz-123',
        title: 'Honda Civic Brake Pads 45022-S9A-000',
        price: '$89.99',
        rating: 4.5,
        reviewCount: 127,
        imageUrl: 'https://example.com/image.jpg'
      };

      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic 2018 brake pads OEM',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: [originalItem]
        }
      };

      const result = await vetListings(payload);

      expect(result.items).toHaveLength(1);
      
      const vettedItem = result.items[0];
      
      // Original properties preserved
      expect(vettedItem.id).toBe('amz-123');
      expect(vettedItem.title).toBe(originalItem.title);
      expect(vettedItem.price).toBe('$89.99');
      expect(vettedItem.rating).toBe(4.5);
      expect(vettedItem.reviewCount).toBe(127);
      expect(vettedItem.imageUrl).toBe(originalItem.imageUrl);
      
      // Vetting properties added
      expect(vettedItem.isMatch).toBe(true);
      expect(vettedItem.confidence).toBe(0.90);
      expect(vettedItem.matchedOEM).toBe('45022-S9A-000');
      expect(vettedItem.reason).toBeTruthy();
      expect(vettedItem.source).toBe('amazon');
    });
  });

  describe('Error handling', () => {
    test('should handle malformed itemsByProvider', async () => {
      const payload = {
        vehicle: { make: 'Honda', model: 'Civic', year: 2018 },
        searchClean: 'Honda Civic brake pads',
        itemsByProvider: {
          amazon: null, // Invalid
          ebay: 'not-an-array' // Invalid
        }
      };

      // Should not throw
      const result = await vetListings(payload);
      expect(result).toBeDefined();
      expect(result.items).toHaveLength(0);
    });
  });
});
