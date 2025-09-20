/**
 * Parts-Catalogs.com service
 * 
 * Responsibilities:
 * - Business logic for Parts-Catalogs.com API integration
 * - VIN-based OEM part lookup
 * - Return normalized DTOs
 * - Handle errors and provide fallback responses
 * - No HTTP transport (delegates to client)
 * 
 * Layer: Services (business logic + I/O)
 * Next Layer: Managers
 * 
 * @module services/PartsCatalogsService
 */

const partsCatalogsClient = require('../clients/partsCatalogs.client');
const partsCatalogsConfig = require('../config/partsCatalogs.config');
const { logger } = require('../utils/logger');
const { AppError } = require('../errors/AppError');

/**
 * Normalize Parts-Catalogs API response to standard DTO
 * @param {Object} rawResponse - Raw API response
 * @param {string} vin - Original VIN for context
 * @returns {Object} Normalized DTO
 */
function normalizePartsCatalogsResponse(rawResponse, vin) {
  if (!rawResponse || !rawResponse.data) {
    return {
      oemPart: null,
      source: null,
      confidence: 0,
      raw: null
    };
  }

  // Extract OEM part number from response
  // Note: This will need to be adjusted based on actual API response structure
  let oemPart = null;
  let confidence = 0;

  try {
    const data = rawResponse.data;
    
    // Try different possible response structures
    if (data.parts && Array.isArray(data.parts) && data.parts.length > 0) {
      // Array of parts structure
      oemPart = data.parts[0].oem || data.parts[0].partNumber || data.parts[0].part_number || null;
      confidence = data.parts.length > 0 ? 0.85 : 0;
    } else if (data.oem) {
      // Direct OEM field
      oemPart = data.oem;
      confidence = 0.85;
    } else if (data.partNumber || data.part_number) {
      // Direct part number field
      oemPart = data.partNumber || data.part_number;
      confidence = 0.85;
    } else if (data.results && Array.isArray(data.results) && data.results.length > 0) {
      // Results array structure
      const firstResult = data.results[0];
      oemPart = firstResult.oem || firstResult.partNumber || firstResult.part_number || null;
      confidence = data.results.length > 0 ? 0.85 : 0;
    }

    // Validate OEM format (alphanumeric with optional dashes/spaces, min 5 chars)
    if (oemPart && typeof oemPart === 'string') {
      const cleanOem = oemPart.trim();
      if (cleanOem.length >= 5 && /^[A-Z0-9\-\s]+$/i.test(cleanOem)) {
        oemPart = cleanOem;
      } else {
        logger.debug({
          vin: vin.substring(0, 3) + '***' + vin.substring(vin.length - 3),
          invalidOem: cleanOem
        }, 'parts-catalogs-service:invalid-oem-format');
        oemPart = null;
        confidence = 0;
      }
    }
  } catch (parseError) {
    logger.warn({
      vin: vin.substring(0, 3) + '***' + vin.substring(vin.length - 3),
      parseError: parseError.message
    }, 'parts-catalogs-service:response-parse-error');
  }

  return {
    oemPart,
    source: oemPart ? 'parts-catalogs' : null,
    confidence,
    raw: rawResponse.data // Keep raw response for debugging
  };
}

/**
 * Search for OEM parts by VIN
 * @param {string} vin - Vehicle identification number
 * @param {Object} [options={}] - Additional options
 * @param {string} [options.correlationId] - Request correlation ID
 * @returns {Promise<Object>} Normalized DTO with OEM part information
 */
async function searchPartsByVin(vin, options = {}) {
  const startTime = Date.now();
  const { correlationId } = options;
  
  // Mask VIN for logging
  const maskedVin = vin.length > 6 ? `${vin.substring(0, 3)}***${vin.substring(vin.length - 3)}` : '***';

  try {
    // Check if service is enabled
    if (!partsCatalogsConfig.enabled) {
      logger.debug({
        vin: maskedVin,
        correlationId
      }, 'parts-catalogs-service:disabled');
      
      return {
        oemPart: null,
        source: null,
        confidence: 0,
        raw: null,
        latency: Date.now() - startTime,
        disabled: true
      };
    }

    // Validate VIN format
    if (!vin || typeof vin !== 'string' || vin.length < 10) {
      throw new AppError(
        'PARTS_CATALOGS_INVALID_VIN',
        400,
        'Invalid VIN format',
        { vin: maskedVin }
      );
    }

    logger.info({
      vin: maskedVin,
      correlationId
    }, 'parts-catalogs-service:search-start');

    // Make API request
    const response = await partsCatalogsClient.searchByVin(vin, { correlationId });
    
    // Normalize response
    const normalizedResult = normalizePartsCatalogsResponse(response, vin);
    
    const latency = Date.now() - startTime;
    
    logger.info({
      vin: maskedVin,
      correlationId,
      hasOemPart: Boolean(normalizedResult.oemPart),
      oemPart: normalizedResult.oemPart ? `${normalizedResult.oemPart.substring(0, 5)}***` : null,
      confidence: normalizedResult.confidence,
      source: normalizedResult.source,
      latency
    }, 'parts-catalogs-service:search-success');

    return {
      ...normalizedResult,
      latency
    };

  } catch (error) {
    const latency = Date.now() - startTime;
    
    // Log error but don't fail the entire OEM extraction flow
    logger.warn({
      vin: maskedVin,
      correlationId,
      error: error.message,
      errorCode: error.code,
      latency
    }, 'parts-catalogs-service:search-error');

    // Return fallback response instead of throwing
    return {
      oemPart: null,
      source: null,
      confidence: 0,
      raw: null,
      latency,
      error: error.message
    };
  }
}

/**
 * Health check for Parts-Catalogs service
 * @returns {Promise<Object>} Service health status
 */
async function healthCheck() {
  try {
    if (!partsCatalogsConfig.enabled) {
      return {
        status: 'disabled',
        enabled: false,
        baseURL: partsCatalogsConfig.baseURL
      };
    }

    // Simple health check - could make a lightweight API call
    return {
      status: 'enabled',
      enabled: true,
      baseURL: partsCatalogsConfig.baseURL,
      timeout: partsCatalogsConfig.timeoutMs,
      hasApiKey: Boolean(partsCatalogsConfig.apiKey)
    };
  } catch (error) {
    return {
      status: 'error',
      enabled: partsCatalogsConfig.enabled,
      error: error.message
    };
  }
}

module.exports = {
  searchPartsByVin,
  healthCheck,
  
  // Export for testing
  normalizePartsCatalogsResponse
};
