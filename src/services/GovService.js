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

import { searchVehicle as GovClientSearchVehicle } from '../clients/gov.client.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { normalizeMakeModel } from '../utils/normalizeMakeModel.js';

/**
 * Map GOV API record to standardized VehicleDTO
 * @param {Object} record - Raw GOV API record
 * @param {string} requestedCarNumber - Original requested license number for DTO
 * @returns {Object} VehicleDTO
 */
function mapToVehicleDTO(record, requestedCarNumber) {
  // Extract and normalize manufacturer/model using dedicated utility
  const { make, model } = normalizeMakeModel({
    tozeret_nm: record.tozeret_nm,
    kinuy_mishari: record.kinuy_mishari,
  });

  // Extract other fields
  const year = record.shnat_yitzur ? Number(record.shnat_yitzur) : null;

  // Build VehicleDTO with corrected mapping
  const vehicleDTO = {
    licenseNumber: requestedCarNumber
      ? String(requestedCarNumber)
      : record.mispar_rechev
        ? String(record.mispar_rechev)
        : null,
    manufacturer: make,
    model: model,
    year: year && !isNaN(year) ? year : null,
    color: record.tzeva_rechev || null,
    vin: record.misgeret || null,
    engine: record.degem_manoa || null,
  };

  // Privacy-safe logging (mask VIN)
  const maskedVin = vehicleDTO.vin ? `${vehicleDTO.vin.substring(0, 4)}****` : null;

  logger.debug(
    {
      carNumber: requestedCarNumber,
      manufacturer: vehicleDTO.manufacturer,
      model: vehicleDTO.model,
      year: vehicleDTO.year,
      hasEngine: Boolean(vehicleDTO.engine),
      vinMasked: maskedVin,
    },
    'gov-service:vehicleDTO-mapped'
  );

  return vehicleDTO;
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
    timestamp: new Date().toISOString(),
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
    logger.debug(
      {
        carNumber,
      },
      'gov-service:getVehicle:start'
    );

    // Step 1: Call client layer for raw data
    const rawResponse = await GovClientSearchVehicle(carNumber);

    // Step 2: Process response and extract records
    let vehicle = null;
    let found = false;

    if (
      rawResponse.success &&
      rawResponse.result &&
      rawResponse.result.records &&
      Array.isArray(rawResponse.result.records) &&
      rawResponse.result.records.length > 0
    ) {
      // Take the first record (should be unique for license number)
      const record = rawResponse.result.records[0];
      vehicle = mapToVehicleDTO(record, carNumber);
      found = true;

      logger.debug(
        {
          carNumber,
          vehicleFound: true,
          manufacturer: vehicle.manufacturer,
          year: vehicle.year,
        },
        'gov-service:getVehicle:mapped'
      );
    }

    const telemetry = createTelemetry(carNumber, startTime, found);

    logger.info(
      {
        carNumber,
        found,
        ...telemetry,
      },
      'gov-service:getVehicle:success'
    );

    return {
      vehicle,
      telemetry,
    };
  } catch (error) {
    const telemetry = createTelemetry(carNumber, startTime, false);

    logger.error(
      {
        carNumber,
        error: error.message,
        code: error.code,
        ...telemetry,
      },
      'gov-service:getVehicle:error'
    );

    // Re-throw client errors (they're already properly typed)
    if (error instanceof AppError) {
      throw error;
    }

    // Handle unexpected errors
    throw new AppError('UPSTREAM_ERROR', 500, 'Vehicle lookup failed', {
      service: 'gov',
      reason: 'service_error',
      message: error.message,
    });
  }
}

export { getVehicle };
