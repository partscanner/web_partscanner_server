// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file defines OpenAI response schemas for marketplace vetting.
// Vetting via OpenAI is not part of the new architecture.

/**
 * OpenAI JSON Schema - Stage 2 (Listings Vetting) structured output format
 *
 * Responsibilities:
 * - Define strict JSON schema for OpenAI response_format in Stage 2
 * - Support single item and batch processing output formats
 * - Enforce evidence-based matching constraints for matchedOEM field
 * - Enable automatic JSON parsing and validation by OpenAI
 * - Ensure consistent output format for listings vetting results
 *
 * Architecture: Schema (validation at AI boundary)
 * Dependencies: None (pure schema definition)
 * Used by: OpenAIManager (Stage 2 response_format parameter)
 *
 * Schema Version: 1.0.0
 * Compatible with: OpenAI Structured Outputs API
 *
 * @module schemas/vetting.ai.schema
 */

/**
 * OpenAI JSON Schema for Stage 2 Listings Vetting (Single Item)
 * Used for individual item compatibility assessment
 *
 * Output Contract:
 * - isMatch: Boolean compatibility assessment result
 * - confidence: Numeric confidence score (0.00-1.00, precision-focused)
 * - matchedOEM: Detected OEM number (string) or null (never invent)
 * - reason: Brief explanation of assessment (≤240 chars, optional)
 *
 * Evidence Requirements:
 * - matchedOEM must be explicitly mentioned in item data
 * - isMatch requires compatibility evidence (not just keyword matching)
 * - confidence calibrated for precision (avoid false positives)
 */
const VETTING_AI_SCHEMA = {
  name: 'item_vetting_result',
  schema: {
    type: 'object',
    required: ['isMatch', 'confidence', 'matchedOEM', 'reason'],
    additionalProperties: false,
    properties: {
      isMatch: {
        type: 'boolean',
        description:
          'True if item is compatible with vehicle and search intent (≥0.7 confidence required)',
      },
      confidence: {
        type: 'number',
        minimum: 0.0,
        maximum: 1.0,
        multipleOf: 0.01,
        description:
          'Confidence in compatibility assessment (precision-focused, 2 decimal precision)',
      },
      matchedOEM: {
        type: ['string', 'null'],
        pattern: '^[A-Za-z0-9\\s\\-]{5,}$|^$',
        description:
          'Detected OEM number from item data or null (never invent - evidence required)',
      },
      reason: {
        type: 'string',
        maxLength: 240,
        minLength: 1,
        description: 'Brief explanation citing specific evidence or reasoning (≤240 chars)',
      },
    },
  },
};

/**
 * OpenAI JSON Schema for Stage 2 Listings Vetting (Batch Processing)
 * Used for efficient multiple item assessment
 *
 * Output Contract:
 * - results: Array of vetting results, one per input item
 * - Each result: {isMatch, confidence, matchedOEM, reason}
 * - Array order matches input item order
 *
 * Batch Requirements:
 * - Consistent assessment criteria across all items
 * - Maintain precision-focused confidence calibration
 * - Never invent matchedOEM values for any item
 *
 * TODO: Define complete batch vetting schema with array validation
 */
const VETTING_AI_SCHEMA_BATCH = {
  // TODO: Implement batch vetting schema:
  // {
  //   name: "batch_item_vetting",
  //   strict: true,
  //   schema: {
  //     type: "object",
  //     required: ["results"],
  //     additionalProperties: false,
  //     properties: {
  //       results: {
  //         type: "array",
  //         items: {
  //           type: "object",
  //           required: ["isMatch", "confidence", "matchedOEM"],
  //           additionalProperties: false,
  //           properties: {
  //             isMatch: { type: "boolean" },
  //             confidence: { type: "number", minimum: 0.00, maximum: 1.00, multipleOf: 0.01 },
  //             matchedOEM: { type: ["string", "null"], pattern: "^[A-Za-z0-9\\s\\-]{5,}$" },
  //             reason: { type: "string", maxLength: 240 }
  //           }
  //         },
  //         minItems: 1,
  //         maxItems: 10  // Batch size limit for token budget
  //       }
  //     }
  //   }
  // }

  name: 'TODO_batch_vetting',
  schema: { type: 'object', properties: {} },
};

/**
 * Validate Stage 2 response against appropriate schema
 * Handles both single item and batch response formats
 *
 * @param {Object} response - Raw OpenAI response to validate
 * @param {boolean} isBatch - Whether response is batch format
 * @returns {Object} Validation result with success/errors
 * @returns {boolean} returns.valid - Whether response passes validation
 * @returns {string[]} returns.errors - Array of validation error messages
 * @returns {Object|Array} returns.data - Cleaned/normalized response data
 *
 * TODO: Implement dual-format schema validation
 */
function validateVettingResponse(response, isBatch = false) {
  // TODO: Implement validation logic:
  // 1. Select appropriate schema (single vs batch)
  // 2. Validate required fields and types
  // 3. Check OEM pattern matching and evidence requirements
  // 4. Verify confidence score calibration
  // 5. Validate batch array consistency if applicable
  // 6. Return structured validation result

  return {
    valid: false,
    errors: ['Vetting schema validation not implemented yet'],
    data: isBatch ? [] : null,
  };
}

/**
 * Apply evidence-based guardrails to validated vetting response
 * Enforces strict no-invention policy and precision focus
 *
 * @param {Object|Array} validatedData - Schema-validated response data
 * @param {Object} context - Original vetting context
 * @param {Object[]} context.originalItems - Original marketplace items
 * @param {string[]} context.targetOems - Expected OEM numbers for validation
 * @returns {Object} Guardrails result with enhanced data
 * @returns {boolean} returns.passed - Whether guardrails passed
 * @returns {Object|Array} returns.data - Enhanced/corrected response data
 * @returns {string[]} returns.warnings - Non-fatal guardrail warnings
 *
 * TODO: Implement evidence-based guardrails for Stage 2 responses
 */
function applyVettingGuardrails(validatedData, context) {
  // TODO: Implement guardrails:
  // 1. Evidence validation: matchedOEM must appear in original item data
  // 2. Confidence calibration: check against historical precision metrics
  // 3. No-invention enforcement: flag suspicious matchedOEM values
  // 4. Consistency checks: batch items with similar properties should have similar results
  // 5. Precision focus: prefer null matchedOEM over low-confidence guesses

  return {
    passed: false,
    data: validatedData,
    warnings: ['Vetting guardrails not implemented yet'],
  };
}

/**
 * Select appropriate schema based on processing mode
 *
 * @param {boolean} isBatch - Whether batch processing is requested
 * @param {number} [itemCount] - Number of items for batch validation
 * @returns {Object} Selected schema object
 *
 * TODO: Implement schema selection logic with batch size validation
 */
function selectVettingSchema(isBatch = false, itemCount = 1) {
  // TODO: Implement schema selection:
  // 1. Validate batch size limits (1-10 items typical)
  // 2. Return appropriate schema based on processing mode
  // 3. Apply token budget considerations for large batches

  return isBatch ? VETTING_AI_SCHEMA_BATCH : VETTING_AI_SCHEMA_SINGLE;
}

module.exports = {
  VETTING_AI_SCHEMA,
};
