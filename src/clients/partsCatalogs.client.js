/**
 * Parts-Catalogs.com HTTP client (SCAFFOLDED - NOT IMPLEMENTED)
 *
 * This is a placeholder client for future Parts-Catalogs.com integration.
 * Currently returns null results until implementation is completed.
 *
 * Responsibilities:
 * - Raw HTTP requests to Parts-Catalogs.com API (when implemented)
 * - Handle timeouts, basic error handling
 * - Return raw API responses
 * - No business logic or data transformation
 *
 * Layer: Clients (HTTP transport)
 * Next Layer: Services
 *
 * @module clients/partsCatalogs.client
 */

const { logger } = require('../utils/logger');

/**
 * Search parts by VIN (PLACEHOLDER IMPLEMENTATION)
 * @param {string} vin - Vehicle identification number
 * @param {Object} [options={}] - Additional options
 * @returns {Promise<Object>} Placeholder response (always null)
 */
async function searchByVin(vin, options = {}) {
  if (!vin || typeof vin !== 'string') {
    throw new Error('VIN is required and must be a string');
  }

  // Mask VIN for logging (show first 3 and last 3 characters)
  const maskedVin =
    vin.length > 6 ? `${vin.substring(0, 3)}***${vin.substring(vin.length - 3)}` : '***';

  logger.debug(
    {
      vin: maskedVin,
      scaffolded: true,
      implementation: 'placeholder',
    },
    'parts-catalogs-client:search-by-vin-placeholder'
  );

  // PLACEHOLDER: Always return null until implementation
  return {
    status: 200,
    data: { oemPart: null }, // Placeholder response
    scaffolded: true,
  };
}

module.exports = {
  searchByVin,
};
