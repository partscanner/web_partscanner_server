/**
 * Validation middleware using Zod schemas
 *
 * Responsibilities:
 * - Validate HTTP inputs (query params, body, params) at route level
 * - Transform and normalize inputs (trim, defaults, type coercion)
 * - Return structured validation errors
 * - Services assume inputs are valid after this middleware
 *
 * Layer: Middlewares (validation at the edges)
 * Used by: Routes
 *
 * @module middlewares/validation
 */

import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Create validation middleware for Zod schema
 * @param {Object} schema - Zod schema object
 * @param {string} [source='query'] - Request property to validate (query, body, params)
 * @returns {Function} Express middleware function
 */
function validate(schema, source = 'query') {
  return (req, res, next) => {
    try {
      const data = req[source];
      const result = schema.safeParse(data);

      if (!result.success) {
        const errors = result.error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          received: err.received,
        }));

        logger.warn(
          {
            reqId: req.id,
            validationErrors: errors,
            source,
            data: Object.keys(data || {}),
          },
          'validation:failed'
        );

        throw new AppError('VALIDATION_ERROR', 400, 'Invalid request parameters', { errors });
      }

      // Replace request data with parsed/transformed data
      req[source] = result.data;

      logger.debug(
        {
          reqId: req.id,
          source,
          keys: Object.keys(result.data),
        },
        'validation:success'
      );

      next();
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
      } else {
        logger.error({ reqId: req.id, error: error.message }, 'validation:error');
        next(new AppError('VALIDATION_ERROR', 400, 'Validation failed', { error: error.message }));
      }
    }
  };
}

/**
 * Validation middleware specifically for query parameters
 * @param {Object} schema - Zod schema for query validation
 * @returns {Function} Express middleware function
 */
function validateQuery(schema) {
  return validate(schema, 'query');
}

/**
 * Validation middleware specifically for request body
 * @param {Object} schema - Zod schema for body validation
 * @returns {Function} Express middleware function
 */
function validateBody(schema) {
  return validate(schema, 'body');
}

/**
 * Validation middleware specifically for route parameters
 * @param {Object} schema - Zod schema for params validation
 * @returns {Function} Express middleware function
 */
function validateParams(schema) {
  return validate(schema, 'params');
}

export { validate, validateQuery, validateBody, validateParams };
