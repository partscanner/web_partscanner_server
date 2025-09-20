/**
 * Validation schemas for GOV IL vehicle endpoints using Zod.
 * 
 * Responsibilities:
 * - Validate all HTTP inputs (body/query/params) at route level
 * - Normalize inputs (trim, type coercion)
 * - Enforce Israeli license number format constraints
 * - Services assume inputs are valid and do not re-validate
 * 
 * Layer: Schemas (validation at the edges)
 * Used by: Routes (validation middleware)
 * 
 * @module schemas/gov
 */

const z = require('zod');

/**
 * Schema for GOV IL vehicle lookup endpoint
 * Validates: carNumber (required) - Israeli license number format
 */
const GovVehicleSchema = z.object({
  carNumber: z
    .string()
    .trim()
    .min(7, 'Car number must be at least 7 digits')
    .max(8, 'Car number must be at most 8 digits')
    .regex(
      /^[0-9]{7,8}$/,
      'Car number must contain only digits (7-8 characters)'
    )
});

module.exports = {
  GovVehicleSchema
};
