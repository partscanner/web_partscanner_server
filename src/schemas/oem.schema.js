/**
 * Validation schemas for OEM endpoints using Zod.
 * 
 * Responsibilities:
 * - Validate OEM extraction request body
 * - Normalize vehicle information (trim, uppercase, type coercion)
 * - Enforce business constraints (VIN format, year ranges, text lengths)
 * - Services assume inputs are valid and do not re-validate
 * 
 * Layer: Schemas (validation at the edges)
 * Used by: OEM Routes (validation middleware)
 * 
 * @module schemas/oem
 */

const z = require('zod');

/**
 * Schema for OEM extraction endpoints
 * Validates: manufacturer, model, year, userQuery (required)
 * Optional: engine, vin (misgeret from government)
 */
const OEMExtractionSchema = z.object({
  manufacturer: z
    .string()
    .trim()
    .min(1, 'Manufacturer is required')
    .max(50, 'Manufacturer must be less than 50 characters')
    .refine(
      (val) => !/^\s*$/.test(val),
      'Manufacturer cannot be only whitespace'
    ),
    
  model: z
    .string()
    .trim()
    .min(1, 'Model is required')
    .max(50, 'Model must be less than 50 characters')
    .refine(
      (val) => !/^\s*$/.test(val),
      'Model cannot be only whitespace'
    ),
    
  year: z
    .coerce
    .number()
    .int('Year must be an integer')
    .min(1990, 'Year must be 1990 or later')
    .max(new Date().getFullYear() + 2, `Year cannot be more than ${new Date().getFullYear() + 2}`)
    .refine(
      (val) => !isNaN(val),
      'Year must be a valid number'
    ),
    
  userQuery: z
    .string()
    .trim()
    .min(2, 'Search query must be at least 2 characters')
    .max(200, 'Search query must be less than 200 characters')
    .refine(
      (val) => !/^\s*$/.test(val),
      'Search query cannot be only whitespace'
    ),
    
  engine: z
    .string()
    .trim()
    .min(1, 'Engine specification cannot be empty if provided')
    .max(100, 'Engine specification must be less than 100 characters')
    .optional()
    .transform((val) => val?.length ? val : undefined), // Convert empty string to undefined
    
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
    .transform((val) => val?.length ? val : undefined) // Convert empty string to undefined
});

/**
 * Refined schema with additional cross-field validation
 */
const OEMExtractionSchemaWithValidation = OEMExtractionSchema
  .refine(
    (data) => {
      // Additional validation: if VIN is provided, it should be reasonable length
      if (data.vin && (data.vin.length < 12 || data.vin.length > 17)) {
        return false;
      }
      return true;
    },
    {
      message: 'VIN should typically be 12-17 characters for most vehicles',
      path: ['vin']
    }
  )
  .refine(
    (data) => {
      // Hebrew detection for manufacturer/model/query - log but don't reject
      const text = [data.manufacturer, data.model, data.userQuery].filter(Boolean).join(' ');
      const hasHebrew = /[\u0590-\u05FF]/.test(text);
      
      // Store Hebrew detection result for controller use
      if (hasHebrew) {
        data._detectedHebrew = true;
      }
      
      return true; // Always pass - this is just for detection
    },
    {
      message: 'Text processing validation', // Should never be triggered
      path: ['userQuery']
    }
  );

/**
 * Schema for OEM health check endpoint (empty body)
 */
const OEMHealthSchema = z.object({});

module.exports = {
  OEMExtractionSchema,
  OEMExtractionSchemaWithValidation,
  OEMHealthSchema
};
