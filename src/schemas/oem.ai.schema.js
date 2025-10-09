// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file defines OpenAI response schemas for OEM extraction.
// The OEM feature (/api/oem endpoint) is not part of the new architecture.

/**
 * OpenAI JSON Schema - Stage 1 (OEM Resolution) structured output format
 *
 * Responsibilities:
 * - Define strict JSON schema for OpenAI response_format in Stage 1
 * - Enforce field types, constraints, and required properties
 * - Support OpenAI structured outputs with field validation
 * - Ensure consistent output format for OEM resolution results
 * - Enable automatic JSON parsing and validation by OpenAI
 *
 * Architecture: Schema (validation at AI boundary)
 * Dependencies: None (pure schema definition)
 * Used by: OpenAIManager (Stage 1 response_format parameter)
 *
 * Schema Version: 1.0.0
 * Compatible with: OpenAI Structured Outputs API
 *
 * @module schemas/oem.ai.schema
 */

/**
 * OpenAI JSON Schema for Stage 1 OEM Resolution
 * Used as response_format parameter in OpenAI API calls
 * 
 * Output Contract:
 * - partNumber: OEM part number (string) or null if none found
 * - cleanSearch: Clean marketplace search phrase (3-120 chars, includes make/model/year)
 * - translated: Hebrew + English translation or empty string
 * - confidence: Numeric confidence score (0.00-1.00, 2 decimal precision)
 * 
 * Validation Rules:
 * - partNumber: Alphanumeric with optional dashes/spaces, ≥5 chars when present
 * - cleanSearch: ASCII tokens, no quotes/symbols, must include vehicle context
 * - translated: UTF-8 string for Hebrew translations
 * - confidence: Decimal range 0.00-1.00 with 2-digit precision
 */
const OEM_AI_SCHEMA = {
  name: "oem_resolution_result",
  schema: {
    type: "object",
    required: ["partNumber", "cleanSearch", "translated", "confidence"],
    additionalProperties: false,
    properties: {
      partNumber: {
        type: ["string", "null"],
        description: "OEM part number or null if none found"
      },
      cleanSearch: {
        type: "string",
        minLength: 3,
        maxLength: 120,
        description: "Clean marketplace search phrase with vehicle context"
      },
      translated: {
        type: "string",
        description: "Hebrew + English translation or empty string"
      },
      confidence: {
        type: "number",
        minimum: 0,
        maximum: 1,
        description: "Confidence score for OEM resolution (0.00-1.00)"
      }
    }
  }
};

/**
 * Validate Stage 1 response against schema
 * Used for post-processing validation and guardrails
 * 
 * @param {Object} response - Raw OpenAI response to validate
 * @returns {Object} Validation result with success/errors
 * @returns {boolean} returns.valid - Whether response passes validation
 * @returns {string[]} returns.errors - Array of validation error messages
 * @returns {Object} returns.data - Cleaned/normalized response data
 * 
 * TODO: Implement schema validation with detailed error reporting
 */
function validateOemResponse(response) {
  // TODO: Implement validation logic:
  // 1. Check required fields presence
  // 2. Validate field types and constraints
  // 3. Apply OEM part number pattern matching
  // 4. Verify confidence score range and precision
  // 5. Return structured validation result
  
  return {
    valid: false,
    errors: ['Schema validation not implemented yet'],
    data: null
  };
}

/**
 * Apply post-processing guardrails to validated response
 * Ensures business rules beyond schema validation
 * 
 * @param {Object} validatedData - Schema-validated response data
 * @param {Object} originalPayload - Original request payload for context
 * @returns {Object} Guardrails result with enhanced data
 * @returns {boolean} returns.passed - Whether guardrails passed
 * @returns {Object} returns.data - Enhanced/corrected response data
 * @returns {string[]} returns.warnings - Non-fatal guardrail warnings
 * 
 * TODO: Implement business rule guardrails for Stage 1 responses
 */
function applyOemGuardrails(validatedData, originalPayload) {
  // TODO: Implement guardrails:
  // 1. Ensure cleanSearch contains vehicle make/model/year
  // 2. Validate OEM format against known patterns (exclude ASIN/EAN/UPC)
  // 3. Check confidence calibration against historical data
  // 4. Apply Hebrew translation validation if applicable
  // 5. Enhance cleanSearch with missing vehicle context if needed
  
  return {
    passed: false,
    data: validatedData,
    warnings: ['Guardrails not implemented yet']
  };
}

module.exports = {
  OEM_AI_SCHEMA
};
