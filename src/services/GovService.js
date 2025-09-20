/**
 * Business logic for GOV IL vehicle lookups. Handles DTO mapping and response processing.
 * 
 * Responsibilities:
 * - Accept business domain input from Controllers
 * - Call GovClient for raw data retrieval
 * - Map GOV API response to standardized VehicleDTO
 * - Handle business logic (not found cases, data validation)
 * - NO raw HTTP calls, NO API credentials
 * 
 * Input: { carNumber }
 * Output: { vehicle: VehicleDTO | null, telemetry: Object }
 * 
 * Layer: Services (business logic & DTO mapping)
 * Dependencies: clients/gov, utils/logger
 * 
 * @module services/GovService
 */

const GovClient = require('../clients/gov.client');
const { AppError } = require('../errors/AppError');
const { logger } = require('../utils/logger');

/**
 * Map GOV API record to standardized VehicleDTO
 * @param {Object} record - Raw GOV API record
 * @returns {Object} VehicleDTO
 */
function mapToVehicleDTO(record) {
  // Extract and normalize fields from GOV response
  // GOV fields may have Hebrew names, so we map them carefully
  const year = record.shnat_yitzur ? Number(record.shnat_yitzur) : null;
  
  // Parse kinuy_mishari to separate manufacturer and model
  let manufacturer = null;
  let model = null;
  
  if (record.kinuy_mishari) {
    const fullName = record.kinuy_mishari.trim();
    
    // Common manufacturer names to separate
    const manufacturers = ['TOYOTA', 'HONDA', 'NISSAN', 'MAZDA', 'SUBARU', 'MITSUBISHI', 
                          'ALFA ROMEO', 'BMW', 'MERCEDES', 'AUDI', 'VOLKSWAGEN', 'VOLVO',
                          'FORD', 'CHEVROLET', 'KIA', 'HYUNDAI', 'LEXUS', 'INFINITI'];
    
    // Try to find manufacturer at start of string
    const foundManufacturer = manufacturers.find(mfg => 
      fullName.toUpperCase().startsWith(mfg.toUpperCase())
    );
    
    if (foundManufacturer) {
      manufacturer = foundManufacturer;
      model = fullName.substring(foundManufacturer.length).trim();
    } else {
      // Fallback: use full name for both (current behavior)
      manufacturer = fullName;
      model = fullName;
    }
  }
  
  // Fallback to tozeret_cd if no kinuy_mishari
  if (!manufacturer) {
    manufacturer = record.tozeret_cd || null;
  }
  
  return {
    licenseNumber: record.mispar_rechev ? String(record.mispar_rechev) : null,
    manufacturer: manufacturer,
    model: model,
    year: (year && !isNaN(year)) ? year : null,
    color: record.tzeva_rechev || null,
    vin: record.misgeret || null,
    engine: record.degem_manoa || null
  };
}

/**
 * Create telemetry metadata for service operations
 * @param {string} carNumber - Input car number
 * @param {number} startTime - Request start timestamp
 * @param {boolean} found - Whether vehicle was found
 * @returns {Object} Telemetry object
 */
function createTelemetry(carNumber, startTime, found) {
  return {
    carNumber,
    found,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString()
  };
}

/**
 * Get vehicle information by Israeli license number
 * @param {Object} params - Service parameters
 * @param {string} params.carNumber - Israeli vehicle license number
 * @returns {Promise<{vehicle: Object|null, telemetry: Object}>}
 */
async function getVehicle({ carNumber }) {
  const startTime = Date.now();
  
  try {
    logger.debug({
      carNumber
    }, 'gov-service:getVehicle:start');

    // Step 1: Call client layer for raw data
    const rawResponse = await GovClient.searchVehicle(carNumber);

    // Step 2: Process response and extract records
    let vehicle = null;
    let found = false;

    if (rawResponse.success && 
        rawResponse.result && 
        rawResponse.result.records && 
        Array.isArray(rawResponse.result.records) &&
        rawResponse.result.records.length > 0) {
      
      // Take the first record (should be unique for license number)
      const record = rawResponse.result.records[0];
      vehicle = mapToVehicleDTO(record);
      found = true;

      logger.debug({
        carNumber,
        vehicleFound: true,
        manufacturer: vehicle.manufacturer,
        year: vehicle.year
      }, 'gov-service:getVehicle:mapped');
    }

    const telemetry = createTelemetry(carNumber, startTime, found);
    
    logger.info({
      carNumber,
      found,
      ...telemetry
    }, 'gov-service:getVehicle:success');

    return {
      vehicle,
      telemetry
    };

  } catch (error) {
    const telemetry = createTelemetry(carNumber, startTime, false);
    
    logger.error({
      carNumber,
      error: error.message,
      code: error.code,
      ...telemetry
    }, 'gov-service:getVehicle:error');

    // Re-throw client errors (they're already properly typed)
    if (error instanceof AppError) {
      throw error;
    }

    // Handle unexpected errors
    throw new AppError('UPSTREAM_ERROR', 500, 'Vehicle lookup failed', {
      service: 'gov',
      reason: 'service_error',
      message: error.message
    });
  }
}

module.exports = {
  getVehicle
};
