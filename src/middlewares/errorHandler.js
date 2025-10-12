/**
 * Global error handler middleware
 *
 * Responsibilities:
 * - Convert AppError instances to consistent JSON responses
 * - Handle unexpected errors gracefully without leaking internals
 * - Log errors with proper redaction (no secrets/PII)
 * - Include correlation IDs for debugging
 * - Return appropriate HTTP status codes
 *
 * Layer: Middlewares (error handling)
 * Used by: Server (global error handling)
 *
 * @module middlewares/errorHandler
 */

import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Global error handling middleware
 * @param {Error} err - Error instance
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Express next middleware
 * @returns {void}
 */
function errorHandler(err, req, res, next) {
  const reqId = req.id || 'unknown';

  // If response already sent, delegate to default Express error handler
  if (res.headersSent) {
    return next(err);
  }

  // Handle AppError instances (controlled failures)
  if (err instanceof AppError) {
    logger.warn(
      {
        reqId,
        code: err.code,
        status: err.status,
        message: err.message,
        details: err.details,
      },
      'controlled-error'
    );

    return res.status(err.status).json(err.toJSON());
  }

  // Handle Zod validation errors
  if (err.name === 'ZodError') {
    const validationError = new AppError('VALIDATION_ERROR', 400, 'Invalid request parameters', {
      errors: err.errors.map(e => ({
        field: e.path.join('.'),
        message: e.message,
        received: e.received,
      })),
    });

    logger.warn(
      {
        reqId,
        validationErrors: err.errors,
      },
      'validation-error'
    );

    return res.status(400).json(validationError.toJSON());
  }

  // Handle unexpected errors (don't leak internals)
  logger.error(
    {
      reqId,
      error: err.message,
      stack: err.stack,
      url: req.originalUrl,
      method: req.method,
    },
    'unexpected-error'
  );

  // Generic 500 response (don't expose error details)
  const genericError = new AppError('INTERNAL_SERVER_ERROR', 500, 'Internal server error', {
    reqId,
    timestamp: new Date().toISOString(),
  });

  res.status(500).json(genericError.toJSON());
}

/**
 * 404 Not Found handler
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @returns {void}
 */
function notFoundHandler(req, res) {
  const reqId = req.id || 'unknown';

  logger.warn(
    {
      reqId,
      url: req.originalUrl,
      method: req.method,
    },
    'route-not-found'
  );

  const notFoundError = new AppError(
    'NOT_FOUND',
    404,
    `Route ${req.method} ${req.originalUrl} not found`
  );
  res.status(404).json(notFoundError.toJSON());
}

export { errorHandler, notFoundHandler };
