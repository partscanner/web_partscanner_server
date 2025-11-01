/**
 * Unit Tests: Condition Helpers (Rainforest API Format Support)
 */

import { jest } from '@jest/globals';

// Mock logger to avoid console noise
jest.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
}));

// Import after mocking
const { canonicalFromRFCondition, rawStringFromRFCondition } = await import('../../src/utils/condition.js');

describe('canonicalFromRFCondition() - String inputs', () => {
  test('should handle "New" string', () => {
    expect(canonicalFromRFCondition('New')).toBe('new');
  });

  test('should handle "Used - Good" string', () => {
    expect(canonicalFromRFCondition('Used - Good')).toBe('used');
  });

  test('should handle "Renewed" string', () => {
    expect(canonicalFromRFCondition('Renewed')).toBe('refurbished');
  });

  test('should handle "Amazon Renewed" string', () => {
    expect(canonicalFromRFCondition('Amazon Renewed')).toBe('refurbished');
  });

  test('should handle "Open Box" string', () => {
    expect(canonicalFromRFCondition('Open Box')).toBe('open-box');
  });

  test('should handle "For parts or not working" string', () => {
    expect(canonicalFromRFCondition('For parts or not working')).toBe('for-parts');
  });

  test('should return null for ambiguous string', () => {
    expect(canonicalFromRFCondition('Like New')).toBeNull();
  });

  test('should return null for null input', () => {
    expect(canonicalFromRFCondition(null)).toBeNull();
  });

  test('should return null for undefined input', () => {
    expect(canonicalFromRFCondition(undefined)).toBeNull();
  });
});

describe('canonicalFromRFCondition() - Object inputs', () => {
  test('should handle { is_new: true }', () => {
    expect(canonicalFromRFCondition({ is_new: true })).toBe('new');
  });

  test('should handle { is_refurbished: true }', () => {
    expect(canonicalFromRFCondition({ is_refurbished: true })).toBe('refurbished');
  });

  test('should handle { renewed: true }', () => {
    expect(canonicalFromRFCondition({ renewed: true })).toBe('refurbished');
  });

  test('should handle { is_open_box: true }', () => {
    expect(canonicalFromRFCondition({ is_open_box: true })).toBe('open-box');
  });

  test('should handle { is_for_parts: true }', () => {
    expect(canonicalFromRFCondition({ is_for_parts: true })).toBe('for-parts');
  });

  test('should handle { is_used: true }', () => {
    expect(canonicalFromRFCondition({ is_used: true })).toBe('used');
  });

  test('should handle object with raw string { raw: "New" }', () => {
    expect(canonicalFromRFCondition({ raw: 'New' })).toBe('new');
  });

  test('should prefer is_new over raw field', () => {
    expect(canonicalFromRFCondition({ is_new: true, raw: 'Used' })).toBe('new');
  });

  test('should fallback to raw if no flags set', () => {
    expect(canonicalFromRFCondition({ raw: 'Renewed' })).toBe('refurbished');
  });

  test('should return null for empty object', () => {
    expect(canonicalFromRFCondition({})).toBeNull();
  });

  test('should return null for object with no usable fields', () => {
    expect(canonicalFromRFCondition({ some_other_field: true })).toBeNull();
  });
});

describe('canonicalFromRFCondition() - Precedence', () => {
  test('should prioritize is_for_parts over is_new', () => {
    expect(canonicalFromRFCondition({ is_for_parts: true, is_new: true })).toBe('for-parts');
  });

  test('should prioritize is_open_box over is_refurbished', () => {
    expect(canonicalFromRFCondition({ is_open_box: true, is_refurbished: true })).toBe('open-box');
  });

  test('should prioritize is_refurbished over is_new', () => {
    expect(canonicalFromRFCondition({ is_refurbished: true, is_new: true })).toBe('refurbished');
  });

  test('should prioritize is_new over is_used', () => {
    expect(canonicalFromRFCondition({ is_new: true, is_used: true })).toBe('new');
  });
});

describe('rawStringFromRFCondition() - String inputs', () => {
  test('should return string as-is', () => {
    expect(rawStringFromRFCondition('New')).toBe('New');
  });

  test('should return "Used - Good" as-is', () => {
    expect(rawStringFromRFCondition('Used - Good')).toBe('Used - Good');
  });

  test('should return null for null input', () => {
    expect(rawStringFromRFCondition(null)).toBeNull();
  });
});

describe('rawStringFromRFCondition() - Object inputs', () => {
  test('should prefer raw field', () => {
    expect(rawStringFromRFCondition({ raw: 'New', is_new: true })).toBe('New');
  });

  test('should return "New" for { is_new: true }', () => {
    expect(rawStringFromRFCondition({ is_new: true })).toBe('New');
  });

  test('should return "Refurbished" for { is_refurbished: true }', () => {
    expect(rawStringFromRFCondition({ is_refurbished: true })).toBe('Refurbished');
  });

  test('should return "Refurbished" for { renewed: true }', () => {
    expect(rawStringFromRFCondition({ renewed: true })).toBe('Refurbished');
  });

  test('should return "Open Box" for { is_open_box: true }', () => {
    expect(rawStringFromRFCondition({ is_open_box: true })).toBe('Open Box');
  });

  test('should return "For parts or not working" for { is_for_parts: true }', () => {
    expect(rawStringFromRFCondition({ is_for_parts: true })).toBe('For parts or not working');
  });

  test('should return "Used" for { is_used: true }', () => {
    expect(rawStringFromRFCondition({ is_used: true })).toBe('Used');
  });

  test('should return null for empty object', () => {
    expect(rawStringFromRFCondition({})).toBeNull();
  });

  test('should return null for object with no usable fields', () => {
    expect(rawStringFromRFCondition({ some_other_field: true })).toBeNull();
  });
});

