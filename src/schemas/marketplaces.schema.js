/**
 * Validation schemas for Marketplaces configuration endpoints using Zod.
 * 
 * Responsibilities:
 * - Validate outgoing JSON structure for /api/marketplaces endpoint
 * - Ensure response consistency in development/testing
 * - Type-safe provider configuration format
 * - Used only in development for response validation
 * 
 * Layer: Schemas (validation at the edges)
 * Used by: Controllers (development response validation)
 * 
 * @module schemas/marketplaces
 */

const z = require('zod');

/**
 * Schema for individual provider configuration
 */
const ProviderSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  enabled: z.boolean(),
  baseUrl: z.string().startsWith('/api/'),
  pageSize: z.number().int().min(1).max(50),
  countrySupport: z.array(z.string().length(2)).optional()
});

/**
 * Schema for feature flags
 */
const FeaturesSchema = z.object({
  oemSearchEnabled: z.boolean(),
  queryNormalizerEnabled: z.boolean()
});

/**
 * Schema for environment flags summary
 */
const FlagsSchema = z.object({
  MARKET_AMAZON_ENABLED: z.boolean(),
  MARKET_EBAY_ENABLED: z.boolean(),
  MARKET_TEMU_ENABLED: z.boolean(),
  MARKET_ALI_EXPRESS_ENABLED: z.boolean(),
  MARKET_MADE_IN_CHINA_ENABLED: z.boolean(),
  MARKET_DEBUG: z.boolean()
});

/**
 * Schema for complete marketplaces configuration response
 */
const MarketplacesConfigSchema = z.object({
  enabled: z.array(z.string()).min(0),
  providers: z.record(z.string(), ProviderSchema),
  features: FeaturesSchema,
  flags: FlagsSchema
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
      errors: error.errors?.map(err => `${err.path.join('.')}: ${err.message}`) || [error.message]
    };
  }
}

module.exports = {
  MarketplacesConfigSchema,
  ProviderSchema,
  FeaturesSchema,
  FlagsSchema,
  validateMarketplacesConfig
};
