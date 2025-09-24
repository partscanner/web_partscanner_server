/**
 * Validation schemas for AliExpress endpoints using Zod.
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
 * @module schemas/aliexpress
 */

const z = require('zod');

/**
 * Schema for AliExpress search endpoint
 * Validates: searchClean (required), oemNumbers (optional), country, page
 * Optional vehicle context for OpenAI vetting: make, model, year, engine, vin
 */
const AliExpressSearchSchema = z.object({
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
      (val) => ['US', 'UK', 'CA', 'DE', 'AU', 'FR', 'ES', 'IT', 'NL', 'RU'].includes(val),
      'Country must be one of: US, UK, CA, DE, AU, FR, ES, IT, NL, RU'
    ),
  
  page: z
    .coerce
    .number()
    .int('Page must be an integer')
    .min(1, 'Page must be at least 1')
    .max(5, 'Page must be at most 5')
    .default(1),

  // Optional vehicle context for OpenAI vetting enhancement
  make: z
    .string()
    .trim()
    .min(1, 'Make must not be empty if provided')
    .max(50, 'Make must be less than 50 characters')
    .optional()
    .transform(val => val?.length ? val : undefined),

  model: z
    .string()
    .trim()
    .min(1, 'Model must not be empty if provided')
    .max(50, 'Model must be less than 50 characters')
    .optional()
    .transform(val => val?.length ? val : undefined),

  year: z
    .coerce
    .number()
    .int('Year must be an integer')
    .min(1990, 'Year must be 1990 or later')
    .max(new Date().getFullYear() + 2, `Year cannot be more than ${new Date().getFullYear() + 2}`)
    .optional()
    .transform(val => val || undefined),

  engine: z
    .string()
    .trim()
    .min(1, 'Engine specification cannot be empty if provided')
    .max(100, 'Engine specification must be less than 100 characters')
    .optional()
    .transform(val => val?.length ? val : undefined),

  vin: z
    .string()
    .trim()
    .toUpperCase()
    .min(9, 'VIN must be at least 9 characters')
    .max(20, 'VIN must be less than 20 characters')
    .regex(
      /^[A-HJ-NPR-Z0-9]+$/,
      'VIN contains invalid characters (I, O, Q not allowed in VINs)'
    )
    .optional()
    .transform(val => val?.length ? val : undefined)
});

/**
 * Schema for AliExpress details endpoint  
 * Validates: itemId (required), country (optional)
 */
const AliExpressDetailsSchema = z.object({
  itemId: z
    .string()
    .trim()
    .min(5, 'Item ID must be at least 5 characters')
    .max(50, 'Item ID must be less than 50 characters')
    .regex(
      /^[A-Za-z0-9\-_]+$/,
      'Item ID must contain only alphanumeric characters, hyphens, and underscores'
    ),
  
  country: z
    .string()
    .trim()
    .toUpperCase()
    .default('US')
    .refine(
      (val) => ['US', 'UK', 'CA', 'DE', 'AU', 'FR', 'ES', 'IT', 'NL', 'RU'].includes(val),
      'Country must be one of: US, UK, CA, DE, AU, FR, ES, IT, NL, RU'
    )
});

module.exports = {
  AliExpressSearchSchema,
  AliExpressDetailsSchema
};
