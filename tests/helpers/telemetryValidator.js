/**
 * Telemetry Contract Validator
 * 
 * Phase 09: Testing & Validation
 * 
 * Purpose: Enforce telemetry shape per tools/BackendArchitecture.md
 * 
 * Expected telemetry contract:
 * {
 *   "languageDetected": "en" | "non-en",
 *   "translatedUsed": true | false,
 *   "cleanSearch": "string"
 * }
 * 
 * Legacy fields that should NOT be present:
 * - dictHit
 * - fallbackUsed
 * - language (should be languageDetected)
 * 
 * @module tests/helpers/telemetryValidator
 */

/**
 * Validate telemetry object against architecture spec
 * @param {Object} telemetry - Telemetry object to validate
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateTelemetry(telemetry) {
  const errors = [];

  // Check if telemetry exists
  if (!telemetry) {
    errors.push('Telemetry object is missing');
    return { valid: false, errors };
  }

  // Check required fields
  if (!telemetry.hasOwnProperty('languageDetected')) {
    errors.push('Missing required field: languageDetected');
  } else {
    // Validate languageDetected enum
    if (telemetry.languageDetected !== 'en' && telemetry.languageDetected !== 'non-en') {
      errors.push(`Invalid languageDetected value: ${telemetry.languageDetected} (expected "en" or "non-en")`);
    }
  }

  if (!telemetry.hasOwnProperty('translatedUsed')) {
    errors.push('Missing required field: translatedUsed');
  } else {
    // Validate translatedUsed type
    if (typeof telemetry.translatedUsed !== 'boolean') {
      errors.push(`Invalid translatedUsed type: ${typeof telemetry.translatedUsed} (expected boolean)`);
    }
  }

  if (!telemetry.hasOwnProperty('cleanSearch')) {
    errors.push('Missing required field: cleanSearch');
  } else {
    // Validate cleanSearch type
    if (typeof telemetry.cleanSearch !== 'string') {
      errors.push(`Invalid cleanSearch type: ${typeof telemetry.cleanSearch} (expected string)`);
    }
  }

  // Check for legacy fields that should NOT be present
  const legacyFields = ['dictHit', 'fallbackUsed', 'language'];
  legacyFields.forEach((field) => {
    if (telemetry.hasOwnProperty(field)) {
      errors.push(`Legacy field present (should be removed): ${field}`);
    }
  });

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Assert telemetry is valid (for use in tests)
 * @param {Object} telemetry - Telemetry object to validate
 * @throws {Error} If telemetry is invalid
 */
export function assertValidTelemetry(telemetry) {
  const result = validateTelemetry(telemetry);
  
  if (!result.valid) {
    throw new Error(`Telemetry validation failed:\n${result.errors.join('\n')}`);
  }
}

/**
 * Validate telemetry using Jest matchers
 * @param {Object} telemetry - Telemetry object to validate
 */
export function expectValidTelemetry(telemetry) {
  expect(telemetry).toBeDefined();
  expect(telemetry).toHaveProperty('languageDetected');
  expect(['en', 'non-en']).toContain(telemetry.languageDetected);
  expect(telemetry).toHaveProperty('translatedUsed');
  expect(typeof telemetry.translatedUsed).toBe('boolean');
  expect(telemetry).toHaveProperty('cleanSearch');
  expect(typeof telemetry.cleanSearch).toBe('string');

  // No legacy fields
  expect(telemetry).not.toHaveProperty('dictHit');
  expect(telemetry).not.toHaveProperty('fallbackUsed');
  expect(telemetry).not.toHaveProperty('language');
}

/**
 * Create a telemetry snapshot for testing
 * @param {Object} options - Telemetry options
 * @returns {Object} Valid telemetry object
 */
export function createTelemetrySnapshot(options = {}) {
  return {
    languageDetected: options.languageDetected || 'en',
    translatedUsed: options.translatedUsed || false,
    cleanSearch: options.cleanSearch || 'TOYOTA CAMRY 2020 brake pads 2.5L',
  };
}

