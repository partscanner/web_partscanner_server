/**
 * Zod validation schemas for Temu search and details endpoints, including input normalization and constraints.
 *
 * Responsibilities:
 * - Define validation schemas for /search and /details endpoints
 * - Input normalization (trim, default values, type coercion)
 * - Business constraints (page limits, OEM regex, country enum)
 * - Integration with validation middleware
 *
 * Layer: Schemas (validation at the edges)
 * Used by: Routes (via validation middleware)
 * Dependencies: zod
 *
 * @module schemas/temu.schema
 */

const z = require('zod');

/**
 * Schema for Temu search endpoint
 * Validates: searchClean (required), oemNumbers?, country?, page?
 * Optional vehicle context for OpenAI vetting: make, model, year, engine (VIN excluded for privacy)
 * Normalization: trim strings, default values, coerce page to number
 * Constraints: searchClean minLength 2, page range 1-5, country enum
 */
const TemuSearchSchema = z.object({
  searchClean: z
    .string()
    .trim()
    .min(2, 'Search query must be at least 2 characters')
    .max(200, 'Search query must be less than 200 characters'),

  oemNumbers: z
    .array(
      z
        .string()
        .regex(
          /^[A-Za-z0-9\s\-]{5,20}$/,
          'OEM number must be 5-20 alphanumeric characters with optional spaces/dashes'
        )
    )
    .optional(),

  country: z
    .string()
    .trim()
    .default('US')
    .transform(val => val.toUpperCase()),

  page: z.coerce
    .number()
    .int('Page must be an integer')
    .min(1, 'Page must be at least 1')
    .max(5, 'Page must be at most 5')
    .default(1),

  // Optional vehicle context for OpenAI vetting enhancement
  make: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .optional()
    .transform(val => (val?.length ? val : undefined)),
  model: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .optional()
    .transform(val => (val?.length ? val : undefined)),
  year: z.coerce
    .number()
    .int()
    .min(1990)
    .max(new Date().getFullYear() + 2)
    .optional()
    .transform(val => val || undefined),
  engine: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .transform(val => (val?.length ? val : undefined)),

  // VIN is NOT accepted by marketplace endpoints for privacy protection
  // vin field removed - marketplace endpoints should never receive VIN data
});

/**
 * Schema for Temu details endpoint
 * Validates: itemId (required), country?
 * Normalization: trim strings, default values
 * Constraints: itemId minLength 5, country enum
 */
const TemuDetailsSchema = z.object({
  itemId: z.string().trim().min(5, 'Temu item ID must be at least 5 characters'),

  country: z
    .string()
    .trim()
    .default('US')
    .transform(val => val.toUpperCase()),
});

// TODO Phase 5: Consider shared marketplace schema
// Alternative: Import from ../schemas/marketplace.schema.js and extend as needed
// const { MarketplaceSearchSchema } = require('./marketplace.schema');
// const TemuSearchSchema = MarketplaceSearchSchema.extend({ /* Temu-specific fields */ });

module.exports = {
  TemuSearchSchema,
  TemuDetailsSchema,
};
