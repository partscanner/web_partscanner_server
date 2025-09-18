/**
 * Validation schemas for Amazon endpoints using Zod.
 * 
 * Responsibilities:
 * - Validate all HTTP inputs (body/query/params) at route level
 * - Normalize inputs (trim, defaults, type coercion)
 * - Enforce business constraints (page limits, search length)
 * - Services assume inputs are valid and do not re-validate
 * 
 * Layer: Schemas (validation at the edges)
 * Used by: Routes (validation middleware)
 * 
 * @module schemas/amazon
 */

const z = require('zod');

/**
 * Schema for Amazon search endpoint
 * Validates: searchClean (required), oemNumbers (optional), country, page
 */
const AmazonSearchSchema = z.object({
  searchClean: z
    .string()
    .trim()
    .min(2, 'Search query must be at least 2 characters')
    .max(200, 'Search query must be less than 200 characters'),
  
  oemNumbers: z
    .array(
      z.string()
        .regex(
          /^[A-Za-z0-9\s\-]{5,20}$/,
          'OEM number must be 5-20 alphanumeric characters with optional spaces/dashes'
        )
    )
    .optional(),
  
  country: z
    .string()
    .trim()
    .toUpperCase()
    .default('US')
    .refine(
      (val) => ['US', 'UK', 'CA', 'DE'].includes(val),
      'Country must be one of: US, UK, CA, DE'
    ),
  
  page: z
    .coerce
    .number()
    .int('Page must be an integer')
    .min(1, 'Page must be at least 1')
    .max(5, 'Page must be at most 5')
    .default(1)
});

/**
 * Schema for Amazon details endpoint  
 * Validates: asin (required), country (optional)
 */
const AmazonDetailsSchema = z.object({
  asin: z
    .string()
    .trim()
    .min(5, 'ASIN must be at least 5 characters')
    .regex(
      /^[A-Z0-9]{10}$/,
      'ASIN must be exactly 10 uppercase alphanumeric characters'
    ),
  
  country: z
    .string()
    .trim()
    .toUpperCase()
    .default('US')
    .refine(
      (val) => ['US', 'UK', 'CA', 'DE'].includes(val),
      'Country must be one of: US, UK, CA, DE'
    )
});

module.exports = {
  AmazonSearchSchema,
  AmazonDetailsSchema
};
