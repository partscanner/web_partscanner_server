/**
 * Validation schemas for Marketplaces endpoints using Zod.
 *
 * Responsibilities:
 * - Validate POST /api/marketplaces request body (aggregator endpoint)
 * - Validate outgoing JSON structure for GET /api/marketplaces (configuration endpoint)
 * - Ensure response consistency in development/testing
 * - Type-safe provider configuration format
 * - Privacy-first: no VIN validation or processing
 *
 * Layer: Schemas (validation at the edges)
 * Used by: Routes (validation middleware), Controllers (development response validation)
 *
 * @module schemas/marketplaces
 */

const z = require('zod');

/**
 * Schema for POST /api/marketplaces aggregated search request
 * Validates: maker, model, year, userQuery (required)
 * Optional: subModel, engine
 * VIN is explicitly NOT included for privacy
 */
const MarketplacesSearchSchema = z
  .object({
    maker: z
      .string()
      .trim()
      .min(1, 'Maker cannot be empty if provided')
      .max(50, 'Maker must be less than 50 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)),

    model: z
      .string()
      .trim()
      .min(1, 'Model cannot be empty if provided')
      .max(50, 'Model must be less than 50 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)),

    year: z.coerce
      .number()
      .int('Year must be an integer')
      .min(1990, 'Year must be 1990 or later')
      .max(new Date().getFullYear() + 2, `Year cannot be more than ${new Date().getFullYear() + 2}`)
      .optional()
      .transform(val => (val && !isNaN(val) ? val : undefined)),

    userQuery: z
      .string()
      .trim()
      .min(1, 'Search query cannot be empty if provided')
      .max(200, 'Search query must be less than 200 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)),

    subModel: z
      .string()
      .trim()
      .min(1, 'Sub-model cannot be empty if provided')
      .max(50, 'Sub-model must be less than 50 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)), // Convert empty string to undefined

    engine: z
      .string()
      .trim()
      .min(1, 'Engine specification cannot be empty if provided')
      .max(100, 'Engine specification must be less than 100 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)), // Convert empty string to undefined

    translated: z
      .string()
      .trim()
      .min(1, 'Translated query cannot be empty if provided')
      .max(300, 'Translated query must be less than 300 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)), // Convert empty string to undefined

    cleanSearch: z
      .string()
      .trim()
      .min(1, 'Clean search cannot be empty if provided')
      .max(300, 'Clean search must be less than 300 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)), // Convert empty string to undefined

    engineName: z
      .string()
      .trim()
      .min(1, 'Engine name cannot be empty if provided')
      .max(50, 'Engine name must be less than 50 characters')
      .optional()
      .transform(val => (val?.length ? val : undefined)), // Convert empty string to undefined
  })
  .refine(
    data =>
      data.translated ||
      data.cleanSearch ||
      (data.maker && data.model && data.year && data.userQuery),
    'Must provide either translated/cleanSearch fields OR structured fields (maker, model, year, userQuery)'
  );

/**
 * Schema for individual provider configuration (GET endpoint)
 */
const ProviderSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  enabled: z.boolean(),
  baseUrl: z.string().startsWith('/api/'),
  pageSize: z.number().int().min(1).max(50),
  countrySupport: z.array(z.string().length(2)).optional(),
});

/**
 * Schema for feature flags (GET endpoint)
 */
const FeaturesSchema = z.object({
  oemSearchEnabled: z.boolean(),
  queryNormalizerEnabled: z.boolean(),
});

/**
 * Schema for environment flags summary (GET endpoint)
 */
const FlagsSchema = z.object({
  MARKET_AMAZON_ENABLED: z.boolean(),
  MARKET_EBAY_ENABLED: z.boolean(),
  MARKET_TEMU_ENABLED: z.boolean(),
  MARKET_ALI_EXPRESS_ENABLED: z.boolean(),
  MARKET_MADE_IN_CHINA_ENABLED: z.boolean(),
  MARKET_DEBUG: z.boolean(),
});

/**
 * Schema for complete marketplaces configuration response (GET endpoint)
 */
const MarketplacesConfigSchema = z.object({
  enabled: z.array(z.string()).min(0),
  providers: z.record(z.string(), ProviderSchema),
  features: FeaturesSchema,
  flags: FlagsSchema,
});

/**
 * Validate marketplaces configuration response (development only)
 * @param {Object} response - Response object to validate
 * @returns {Object} Validation result with success/errors
 */
function validateMarketplacesConfig(response) {
  try {
    const result = MarketplacesConfigSchema.parse(response);
    return { success: true, data: result };
  } catch (error) {
    return {
      success: false,
      errors: error.errors?.map(err => `${err.path.join('.')}: ${err.message}`) || [error.message],
    };
  }
}

module.exports = {
  MarketplacesSearchSchema,
  MarketplacesConfigSchema,
  ProviderSchema,
  FeaturesSchema,
  FlagsSchema,
  validateMarketplacesConfig,
};
