/**
 * Unit Tests - normalizeCondition() Function
 * Tests the single source of truth for condition normalization
 * 
 * @module tests/unit/normalizeCondition
 */

import { jest } from '@jest/globals';

// Mock logger to avoid console noise in tests
jest.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
}));

// Import after mocking
const { normalizeCondition } = await import('../../src/utils/price.js');

describe('normalizeCondition() - Canonical Normalization', () => {
  
  describe('Canonical value: "new"', () => {
    test('should normalize "New" to "new"', () => {
      expect(normalizeCondition('New')).toBe('new');
    });

    test('should normalize "NEW" to "new"', () => {
      expect(normalizeCondition('NEW')).toBe('new');
    });

    test('should normalize "Brand New" to "new"', () => {
      expect(normalizeCondition('Brand New')).toBe('new');
    });

    test('should normalize "brand new" to "new"', () => {
      expect(normalizeCondition('brand new')).toBe('new');
    });

    test('should handle extra whitespace', () => {
      expect(normalizeCondition('  New  ')).toBe('new');
      expect(normalizeCondition('  Brand New  ')).toBe('new');
    });
  });

  describe('Canonical value: "used"', () => {
    test('should normalize "Used" to "used"', () => {
      expect(normalizeCondition('Used')).toBe('used');
    });

    test('should normalize "USED" to "used"', () => {
      expect(normalizeCondition('USED')).toBe('used');
    });

    test('should normalize "Pre-owned" to "used"', () => {
      expect(normalizeCondition('Pre-owned')).toBe('used');
    });

    test('should normalize "Very Good" to "used"', () => {
      expect(normalizeCondition('Very Good')).toBe('used');
    });

    test('should normalize "Good" to "used"', () => {
      expect(normalizeCondition('Good')).toBe('used');
    });

    test('should normalize "Acceptable" to "used"', () => {
      expect(normalizeCondition('Acceptable')).toBe('used');
    });

    test('should handle "Used - Like New" (exclude "like")', () => {
      // "like" should NOT match used pattern
      expect(normalizeCondition('Used - Like New')).toBe('used');
    });
  });

  describe('Canonical value: "refurbished"', () => {
    test('should normalize "Refurbished" to "refurbished"', () => {
      expect(normalizeCondition('Refurbished')).toBe('refurbished');
    });

    test('should normalize "REFURBISHED" to "refurbished"', () => {
      expect(normalizeCondition('REFURBISHED')).toBe('refurbished');
    });

    test('should normalize "Manufacturer refurbished" to "refurbished"', () => {
      expect(normalizeCondition('Manufacturer refurbished')).toBe('refurbished');
    });

    test('should normalize "Seller refurbished" to "refurbished"', () => {
      expect(normalizeCondition('Seller refurbished')).toBe('refurbished');
    });

    test('should normalize "Renewed" to "refurbished"', () => {
      expect(normalizeCondition('Renewed')).toBe('refurbished');
    });

    test('should normalize "Amazon Renewed" to "refurbished"', () => {
      expect(normalizeCondition('Amazon Renewed')).toBe('refurbished');
    });
  });

  describe('Canonical value: "open-box"', () => {
    test('should normalize "Open Box" to "open-box"', () => {
      expect(normalizeCondition('Open Box')).toBe('open-box');
    });

    test('should normalize "OPEN BOX" to "open-box"', () => {
      expect(normalizeCondition('OPEN BOX')).toBe('open-box');
    });

    test('should normalize "Open-Box" to "open-box"', () => {
      expect(normalizeCondition('Open-Box')).toBe('open-box');
    });

    test('should normalize "New other (see details)" to "open-box"', () => {
      expect(normalizeCondition('New other (see details)')).toBe('open-box');
    });

    test('should normalize "New with defects" with open box keyword', () => {
      expect(normalizeCondition('New with defects - open box')).toBe('open-box');
    });
  });

  describe('Canonical value: "for-parts"', () => {
    test('should normalize "For parts" to "for-parts"', () => {
      expect(normalizeCondition('For parts')).toBe('for-parts');
    });

    test('should normalize "FOR PARTS" to "for-parts"', () => {
      expect(normalizeCondition('FOR PARTS')).toBe('for-parts');
    });

    test('should normalize "For parts or not working" to "for-parts"', () => {
      expect(normalizeCondition('For parts or not working')).toBe('for-parts');
    });

    test('should normalize "Not working" to "for-parts"', () => {
      expect(normalizeCondition('Not working')).toBe('for-parts');
    });

    test('should normalize "Parts only" to "for-parts"', () => {
      expect(normalizeCondition('Parts only')).toBe('for-parts');
    });
  });

  describe('Ambiguous values → null (never "unknown")', () => {
    test('should return null for "Like New"', () => {
      expect(normalizeCondition('Like New')).toBe(null);
    });

    test('should return null for "Excellent"', () => {
      expect(normalizeCondition('Excellent')).toBe(null);
    });

    test('should return null for "Fair"', () => {
      expect(normalizeCondition('Fair')).toBe(null);
    });

    test('should return null for "Nearly New"', () => {
      expect(normalizeCondition('Nearly New')).toBe(null);
    });

    test('should return null for marketing terms', () => {
      expect(normalizeCondition('Premium Quality')).toBe(null);
      expect(normalizeCondition('Certified')).toBe(null);
      expect(normalizeCondition('Factory Sealed')).toBe(null);
    });

    test('should return null for non-English terms', () => {
      expect(normalizeCondition('Neu')).toBe(null); // German
      expect(normalizeCondition('Usado')).toBe(null); // Spanish
      expect(normalizeCondition('Nouveau')).toBe(null); // French
    });

    test('should NEVER return "unknown" string', () => {
      const ambiguous = ['Like New', 'Excellent', 'Custom', 'Unknown'];
      ambiguous.forEach(value => {
        const result = normalizeCondition(value);
        expect(result).not.toBe('unknown');
        expect(result === null || ['new', 'used', 'refurbished', 'open-box', 'for-parts'].includes(result)).toBe(true);
      });
    });
  });

  describe('Edge cases and invalid inputs', () => {
    test('should return null for null input', () => {
      expect(normalizeCondition(null)).toBe(null);
    });

    test('should return null for undefined input', () => {
      expect(normalizeCondition(undefined)).toBe(null);
    });

    test('should return null for empty string', () => {
      expect(normalizeCondition('')).toBe(null);
    });

    test('should return null for whitespace-only string', () => {
      expect(normalizeCondition('   ')).toBe(null);
    });

    test('should return null for non-string types', () => {
      expect(normalizeCondition(123)).toBe(null);
      expect(normalizeCondition(true)).toBe(null);
      expect(normalizeCondition({})).toBe(null);
      expect(normalizeCondition([])).toBe(null);
    });

    test('should handle special characters', () => {
      expect(normalizeCondition('New!')).toBe('new');
      expect(normalizeCondition('Used (Grade A)')).toBe('used');
      expect(normalizeCondition('Refurb.')).toBe('refurbished');
    });

    test('should handle very long strings', () => {
      const longString = 'This is a very long condition description that goes on and on with lots of marketing text but contains the word used somewhere';
      expect(normalizeCondition(longString)).toBe('used');
    });
  });

  describe('Case sensitivity and spacing', () => {
    test('should be case-insensitive', () => {
      expect(normalizeCondition('nEw')).toBe('new');
      expect(normalizeCondition('UsEd')).toBe('used');
      expect(normalizeCondition('ReFuRbIsHeD')).toBe('refurbished');
    });

    test('should trim leading/trailing whitespace', () => {
      expect(normalizeCondition('   new   ')).toBe('new');
      expect(normalizeCondition('\tused\t')).toBe('used');
      expect(normalizeCondition('\nrefurbished\n')).toBe('refurbished');
    });

    test('should handle mixed spacing', () => {
      expect(normalizeCondition('  Brand   New  ')).toBe('new');
      expect(normalizeCondition('  Open  Box  ')).toBe('open-box');
    });
  });
});

describe('normalizeCondition() - Contract Guarantees', () => {
  test('OUTPUT CONTRACT: Only returns canonical values or null', () => {
    const testInputs = [
      'New', 'Used', 'Refurbished', 'Open Box', 'For parts',
      'Like New', 'Excellent', 'Unknown', null, undefined, '', 123
    ];
    
    const validOutputs = ['new', 'used', 'refurbished', 'open-box', 'for-parts', null];
    
    testInputs.forEach(input => {
      const result = normalizeCondition(input);
      expect(validOutputs).toContain(result);
    });
  });

  test('IDEMPOTENCY: Normalizing twice produces same result', () => {
    const inputs = ['New', 'Used', 'Refurbished', 'Open Box', 'For parts'];
    
    inputs.forEach(input => {
      const first = normalizeCondition(input);
      const second = normalizeCondition(first);
      expect(first).toBe(second);
    });
  });

  test('NULL CONTRACT: Never emits "unknown" string', () => {
    const randomInputs = [
      'Like New', 'Nearly New', 'Mint', 'Perfect', 'Custom',
      'Unknown', 'N/A', 'Not specified', 'See description'
    ];
    
    randomInputs.forEach(input => {
      const result = normalizeCondition(input);
      expect(result).not.toBe('unknown');
      expect(result).not.toBe('Unknown');
      expect(result).not.toBe('UNKNOWN');
    });
  });
});

