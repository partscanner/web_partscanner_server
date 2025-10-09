// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This controller implements the /api/oem endpoint for OEM extraction via OpenAI.
// The OEM feature is not part of the new architecture (only /api/gov and /api/marketplaces).

/**
 * OEM Controller - Handles OEM part number extraction and vehicle identification
 *
 * Responsibilities:
 * - Validate OEM extraction requests
 * - Call OpenAIManager.resolveOEM() for Stage 1 processing
 * - Map inputs/outputs and handle errors consistently
 * - Respect feature flags (OPENAI_ENABLED, OPENAI_USE_WEB_SEARCH)
 * - Log structured telemetry without exposing VIN
 *
 * Architecture: Controllers (request orchestration)
 * Dependencies: OpenAIManager, logger, AppError
 * Used by: OEM routes (/api/oem/extract, /api/oem)
 *
 * @module controllers/OEMController
 */

const { logger } = require('../utils/logger');
const { resolveOEM } = require('../managers/OpenAIManager');
const { AppError } = require('../errors/AppError');

/**
 * Extract OEM part information from vehicle and search query
 * Handles POST /api/oem/extract and POST /api/oem
 *
 * @param {Object} req - Express request with validated body
 * @param {Object} req.body - Request body
 * @param {string} req.body.manufacturer - Vehicle manufacturer (mapped to make)
 * @param {string} req.body.model - Vehicle model
 * @param {number} req.body.year - Vehicle year
 * @param {string} [req.body.engine] - Vehicle engine specification
 * @param {string} [req.body.vin] - Vehicle VIN (misgeret from government)
 * @param {string} req.body.userQuery - User search query for parts
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>}
 */
async function extract(req, res, next) {
  const startTime = Date.now();
  const reqId = req.id;
  // Correlation tracking removed for simplicity

  try {
    // Extract and validate required fields
    const { manufacturer, model, year, engine, vin, userQuery } = req.body;
    console.log('req.body', req.body);

    // Validate required fields (additional to schema validation)
    if (!manufacturer?.trim()) {
      throw new AppError('VALIDATION_ERROR', 400, 'manufacturer is required and cannot be empty');
    }
    if (!model?.trim()) {
      throw new AppError('VALIDATION_ERROR', 400, 'model is required and cannot be empty');
    }
    if (!userQuery?.trim()) {
      throw new AppError('VALIDATION_ERROR', 400, 'userQuery is required and cannot be empty');
    }

    // Detect Hebrew content for locale hint
    const text = [manufacturer, model, userQuery].filter(Boolean).join(' ');
    const hasHebrew = /[\u0590-\u05FF]/.test(text);
    const locale = hasHebrew ? 'he-IL' : undefined;

    // Build vehicle object for OpenAI Manager
    const vehicle = {
      make: String(manufacturer).trim(),
      model: String(model).trim(),
      year: year ? Number(year) : undefined,
      engine: engine ? String(engine).trim() : undefined,
      vin: vin ? String(vin).trim() : undefined,
    };

    // Observability hook: OEM extraction start
    const openaiEnabled = process.env.OPENAI_ENABLED !== 'false';
    const useWebSearch = process.env.OPENAI_USE_WEB_SEARCH === 'true';

    logger.info(
      {
        operation: 'oem_extract',
        flags: { openaiEnabled, useWebSearch },
        hasVehicle: Boolean(manufacturer || model || year || engine || vin),
        hasVin: Boolean(vin),
      },
      'oem:extract:start'
    );

    // Log request start (never log raw VIN)
    logger.info(
      {
        reqId,
        vehicle: {
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          hasEngine: Boolean(vehicle.engine),
          hasVin: Boolean(vehicle.vin), // Log presence, not value
        },
        userQueryLength: userQuery.length,
        locale,
        flags: {
          openaiEnabled,
          useWebSearch,
        },
      },
      'oem-controller:extract:start'
    );

    // Call OpenAI Manager for Stage 1 OEM resolution
    const result = await resolveOEM({
      vehicle,
      userQuery: String(userQuery).trim(),
      locale,
    });

    const totalLatency = Date.now() - startTime;

    // Observability hook: OEM extraction complete
    logger.info(
      {
        operation: 'oem_extract',
        detected: Boolean(result.partNumber),
        confidence: result.confidence,
        latencyMs: totalLatency,
        usedWebSearch: result.usedWebSearch || false, // If Manager exposes this
      },
      'oem:extract:done'
    );

    // Classify outcome for logging
    const outcome = result.partNumber ? 'withOEM' : 'withoutOEM';
    const outcomeReason = !result.partNumber
      ? result.confidence === 0.0
        ? 'no_evidence_or_timeout'
        : 'low_confidence'
      : 'oem_found';

    // Log successful extraction (never log VIN or partNumber values)
    logger.info(
      {
        reqId,
        hasPartNumber: Boolean(result.partNumber),
        confidence: result.confidence,
        confidenceBucket: getConfidenceBucket(result.confidence),
        hasTranslation: Boolean(result.translated),
        cleanSearchLength: result.cleanSearch?.length || 0,
        totalLatencyMs: totalLatency,
        outcome,
        outcomeReason,
        oemRequired: process.env.OEM_REQUIRED !== 'false' && process.env.NODE_ENV === 'production',
      },
      'oem-controller:extract:success'
    );

    // Return Stage 1 DTO (never expose VIN)
    const response = {
      partNumber: result.partNumber,
      cleanSearch: result.cleanSearch,
      translated: result.translated,
      confidence: result.confidence,
    };

    res.status(200).json(response);
  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error(
      {
        reqId,
        error: error.message,
        code: error.code,
        totalLatencyMs: totalLatency,
      },
      'oem-controller:extract:error'
    );

    // Map known errors to appropriate HTTP responses
    if (error instanceof AppError) {
      // AppError already has proper status and structure
      next(error);
    } else {
      // Wrap unknown errors
      next(
        new AppError('INTERNAL_ERROR', 500, 'OEM extraction failed', {
          originalError: error.message,
        })
      );
    }
  }
}

/**
 * Get confidence bucket for telemetry
 * @param {number} confidence - Confidence score 0.00-1.00
 * @returns {string} Confidence bucket label
 */
function getConfidenceBucket(confidence) {
  if (confidence >= 0.9) return 'high';
  if (confidence >= 0.6) return 'medium';
  if (confidence >= 0.3) return 'low';
  return 'none';
}

/**
 * Health check for OEM extraction capability
 * Returns service readiness and feature flag status
 *
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware function
 * @returns {Promise<void>}
 */
async function health(req, res, next) {
  try {
    const flags = {
      openaiEnabled: process.env.OPENAI_ENABLED !== 'false',
      useWebSearch: process.env.OPENAI_USE_WEB_SEARCH === 'true',
    };

    const status = {
      service: 'oem-extraction',
      status: 'healthy',
      flags,
      timestamp: new Date().toISOString(),
    };

    res.status(200).json(status);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  extract,
  health,
};
