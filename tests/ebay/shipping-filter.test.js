/**
 * Unit tests for eBay shipping-to-Israel filter logic
 * Tests the determineShippingToIsrael function with various shipping metadata scenarios
 */

import { describe, test, expect, jest, beforeEach } from '@jest/globals';

// Mock the service to access the internal functions
// In real implementation, you'd need to export these functions or use a test helper
const determineShippingToIsrael = (itemDetails) => {
  const shipToLocations = itemDetails?.shipToLocations;
  
  // Rule 5: No Shipping Information
  if (!shipToLocations) {
    return { 
      shipsToIsrael: false, 
      reason: 'NO_SHIPPING_INFO',
      details: { shipToLocations: null }
    };
  }
  
  const regionIncluded = shipToLocations.regionIncluded || [];
  const regionExcluded = shipToLocations.regionExcluded || [];
  
  // Rule 5: Empty regions
  if (regionIncluded.length === 0) {
    return { 
      shipsToIsrael: false, 
      reason: 'NO_SHIPPING_REGIONS',
      details: { shipToLocations }
    };
  }
  
  // Rule 1: Explicit Israel Exclusion (HIGHEST PRIORITY)
  const israelExcluded = regionExcluded.some(region => 
    region.regionType === 'COUNTRY' && 
    (region.regionName === 'Israel' || region.regionName === 'IL')
  );
  
  if (israelExcluded) {
    return { 
      shipsToIsrael: false, 
      reason: 'ISRAEL_EXCLUDED',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName),
        regionExcluded: regionExcluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 2: Explicit Israel Inclusion
  const israelIncluded = regionIncluded.some(region => 
    region.regionType === 'COUNTRY' && 
    (region.regionName === 'Israel' || region.regionName === 'IL')
  );
  
  if (israelIncluded) {
    return { 
      shipsToIsrael: true, 
      reason: 'ISRAEL_EXPLICITLY_INCLUDED',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 3: Worldwide Inclusion
  const shipsWorldwide = regionIncluded.some(region => 
    region.regionType === 'WORLDWIDE' ||
    region.regionName === 'Worldwide' ||
    region.regionName === 'WORLDWIDE'
  );
  
  if (shipsWorldwide) {
    return { 
      shipsToIsrael: true, 
      reason: 'WORLDWIDE_SHIPPING',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 4: Middle East Region Inclusion
  const middleEastIncluded = regionIncluded.some(region => 
    region.regionType === 'WORLD_REGION' && 
    (
      region.regionName === 'Middle East' ||
      region.regionName === 'Asia' ||
      region.regionName === 'International'
    )
  );
  
  if (middleEastIncluded) {
    return { 
      shipsToIsrael: true, 
      reason: 'MIDDLE_EAST_REGION_INCLUDED',
      details: { 
        regionIncluded: regionIncluded.map(r => r.regionName)
      }
    };
  }
  
  // Rule 6: Limited Regional Shipping (Not Israel)
  return { 
    shipsToIsrael: false, 
    reason: 'LIMITED_SHIPPING_NO_ISRAEL',
    details: { 
      regionIncluded: regionIncluded.map(r => r.regionName),
      explanation: 'Ships to specific regions but Israel not confirmed'
    }
  };
};

describe('determineShippingToIsrael', () => {
  describe('Rule 1: Explicit Israel Exclusion (Highest Priority)', () => {
    test('should discard when Israel is explicitly excluded from worldwide shipping', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
          regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('ISRAEL_EXCLUDED');
      expect(result.details.regionIncluded).toContain('Worldwide');
      expect(result.details.regionExcluded).toContain('Israel');
    });

    test('should discard when Israel (IL code) is explicitly excluded', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
          regionExcluded: [{ regionName: 'IL', regionType: 'COUNTRY' }]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('ISRAEL_EXCLUDED');
    });

    test('should discard when Israel is excluded even with other inclusions', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Middle East', regionType: 'WORLD_REGION' },
            { regionName: 'Europe', regionType: 'WORLD_REGION' }
          ],
          regionExcluded: [{ regionName: 'Israel', regionType: 'COUNTRY' }]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('ISRAEL_EXCLUDED');
    });
  });

  describe('Rule 2: Explicit Israel Inclusion', () => {
    test('should include when Israel is explicitly listed', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'United States', regionType: 'COUNTRY' },
            { regionName: 'Israel', regionType: 'COUNTRY' },
            { regionName: 'Canada', regionType: 'COUNTRY' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('ISRAEL_EXPLICITLY_INCLUDED');
      expect(result.details.regionIncluded).toContain('Israel');
    });

    test('should include when Israel code (IL) is explicitly listed', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'IL', regionType: 'COUNTRY' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('ISRAEL_EXPLICITLY_INCLUDED');
    });
  });

  describe('Rule 3: Worldwide Shipping', () => {
    test('should include when ships worldwide with no exclusions', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('WORLDWIDE_SHIPPING');
      expect(result.details.regionIncluded).toContain('Worldwide');
    });

    test('should include when ships worldwide (uppercase) with no exclusions', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'WORLDWIDE', regionType: 'WORLDWIDE' }],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('WORLDWIDE_SHIPPING');
    });

    test('should include worldwide with APO/FPO exclusions (not Israel)', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
          regionExcluded: [{ regionName: 'APO/FPO', regionType: 'LOCATION' }]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('WORLDWIDE_SHIPPING');
    });
  });

  describe('Rule 4: Middle East Region Inclusion', () => {
    test('should include when Middle East region is included', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Middle East', regionType: 'WORLD_REGION' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('MIDDLE_EAST_REGION_INCLUDED');
      expect(result.details.regionIncluded).toContain('Middle East');
    });

    test('should include when Asia region is included', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Asia', regionType: 'WORLD_REGION' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('MIDDLE_EAST_REGION_INCLUDED');
    });

    test('should include when International region is included', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'International', regionType: 'WORLD_REGION' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('MIDDLE_EAST_REGION_INCLUDED');
    });
  });

  describe('Rule 5: No Shipping Information', () => {
    test('should discard when shipToLocations is null', () => {
      const item = { shipToLocations: null };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('NO_SHIPPING_INFO');
      expect(result.details.shipToLocations).toBeNull();
    });

    test('should discard when shipToLocations is undefined', () => {
      const item = {};
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('NO_SHIPPING_INFO');
    });

    test('should discard when regionIncluded is empty array', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('NO_SHIPPING_REGIONS');
    });

    test('should discard when regionIncluded is missing', () => {
      const item = {
        shipToLocations: {
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('NO_SHIPPING_REGIONS');
    });
  });

  describe('Rule 6: Limited Regional Shipping (Not Israel)', () => {
    test('should discard when ships only to United States', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'United States', regionType: 'COUNTRY' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('LIMITED_SHIPPING_NO_ISRAEL');
      expect(result.details.regionIncluded).toContain('United States');
      expect(result.details.explanation).toContain('Israel not confirmed');
    });

    test('should discard when ships to multiple countries but not Israel', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'United States', regionType: 'COUNTRY' },
            { regionName: 'Canada', regionType: 'COUNTRY' },
            { regionName: 'United Kingdom', regionType: 'COUNTRY' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('LIMITED_SHIPPING_NO_ISRAEL');
    });

    test('should discard when ships to Europe region only', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Europe', regionType: 'WORLD_REGION' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('LIMITED_SHIPPING_NO_ISRAEL');
    });
  });

  describe('Rule Priority Tests', () => {
    test('Rule 1 (exclusion) should override Rule 2 (explicit inclusion)', () => {
      // This is an edge case - exclusion should always win
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Israel', regionType: 'COUNTRY' }
          ],
          regionExcluded: [
            { regionName: 'Israel', regionType: 'COUNTRY' }
          ]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('ISRAEL_EXCLUDED');
    });

    test('Rule 1 (exclusion) should override Rule 3 (worldwide)', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Worldwide', regionType: 'WORLDWIDE' }
          ],
          regionExcluded: [
            { regionName: 'Israel', regionType: 'COUNTRY' }
          ]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('ISRAEL_EXCLUDED');
    });

    test('Rule 2 (explicit) should override Rule 3 (worldwide)', () => {
      // When both are present, explicit inclusion takes precedence
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Worldwide', regionType: 'WORLDWIDE' },
            { regionName: 'Israel', regionType: 'COUNTRY' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('ISRAEL_EXPLICITLY_INCLUDED');
    });

    test('Rule 3 (worldwide) should override Rule 4 (Middle East)', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'Worldwide', regionType: 'WORLDWIDE' },
            { regionName: 'Middle East', regionType: 'WORLD_REGION' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
      expect(result.reason).toBe('WORLDWIDE_SHIPPING');
    });
  });

  describe('Edge Cases', () => {
    test('should handle empty exclusion list', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
    });

    test('should handle missing exclusion list', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'Worldwide', regionType: 'WORLDWIDE' }]
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.shipsToIsrael).toBe(true);
    });

    test('should handle case-sensitive region names', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [{ regionName: 'israel', regionType: 'COUNTRY' }],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      // Should not match (case-sensitive)
      expect(result.shipsToIsrael).toBe(false);
      expect(result.reason).toBe('LIMITED_SHIPPING_NO_ISRAEL');
    });

    test('should return details for debugging', () => {
      const item = {
        shipToLocations: {
          regionIncluded: [
            { regionName: 'United States', regionType: 'COUNTRY' },
            { regionName: 'Canada', regionType: 'COUNTRY' }
          ],
          regionExcluded: []
        }
      };
      
      const result = determineShippingToIsrael(item);
      
      expect(result.details).toBeDefined();
      expect(result.details.regionIncluded).toEqual(['United States', 'Canada']);
    });
  });
});

