/**
 * Orchestration only. Validated input → GovService (business logic) → normalized DTO response.
 *
 * Responsibilities:
 * - Orchestrate single use case per handler
 * - Translate validated HTTP input into domain input
 * - Call GovService for vehicle lookup
 * - Choose HTTP status codes and return normalized DTO
 * - NEVER build external API calls or business logic directly
 *
 * Input: req.params (validated), req.id (correlation)
 * Output: Standardized VehicleDTO
 *
 * Layer: Controllers (request orchestration)
 * Next Layer: Services
 *
 * @module controllers/GovController
 */

import * as GovService from '../services/GovService.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Get vehicle information by Israeli license number
 * @param {Object} req - Express request with validated params
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware
 * @returns {Promise<void>}
 */
async function getVehicle(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id;

  try {
    // Extract validated parameters
    const { carNumber } = req.params;

    logger.info(
      {
        reqId,
        carNumber,
      },
      'gov-controller:vehicle:start'
    );

    // Step 1: Call service layer for vehicle lookup
    const serviceResult = await GovService.getVehicle({ carNumber });

    const totalLatency = Date.now() - startTime;

    logger.info(
      {
        reqId,
        carNumber,
        found: Boolean(serviceResult.vehicle),
        totalLatencyMs: totalLatency,
      },
      'gov-controller:vehicle:success'
    );

    // Step 2: Return normalized DTO
    if (serviceResult.vehicle) {
      res.status(200).json(serviceResult.vehicle);
    } else {
      res.status(404).json({
        error: 'Vehicle not found',
      });
    }
  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error(
      {
        reqId,
        carNumber: req.params?.carNumber,
        error: error.message,
        code: error.code,
        totalLatencyMs: totalLatency,
      },
      'gov-controller:vehicle:error'
    );

    next(error);
  }
}

export { getVehicle };
