/**
 * Application-specific error class for controlled failures
 * 
 * Responsibilities:
 * - Provide structured error format with status, code, details
 * - Enable consistent error handling across all layers
 * - Prevent leaking upstream payloads or secrets
 * - Support error codes: BAD_REQUEST, VALIDATION_ERROR, OPENAI_ERROR, UPSTREAM_ERROR, NOT_FOUND
 * 
 * Layer: Errors (foundation)
 * Used by: All layers for controlled error throwing
 * 
 * @module errors/AppError
 */

class AppError extends Error {
  /**
   * Create application error
   * @param {string} message - Human readable error message
   * @param {number} status - HTTP status code
   * @param {string} code - Error code for categorization
   * @param {Object} [details] - Additional error context (no secrets)
   */
  constructor(message, status, code, details = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.timestamp = new Date().toISOString();
    
    // Maintain proper stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, AppError);
    }
  }

  /**
   * Convert error to JSON for API responses
   * @returns {Object} JSON representation
   */
  toJSON() {
    return {
      error: this.message,
      code: this.code,
      status: this.status,
      details: this.details,
      timestamp: this.timestamp
    };
  }

  // Static factory methods for common error types
  static badRequest(message, details = {}) {
    return new AppError(message, 400, 'BAD_REQUEST', details);
  }

  static validationError(message, details = {}) {
    return new AppError(message, 400, 'VALIDATION_ERROR', details);
  }

  static notFound(message, details = {}) {
    return new AppError(message, 404, 'NOT_FOUND', details);
  }

  static upstreamError(message, details = {}) {
    return new AppError(message, 503, 'UPSTREAM_ERROR', details);
  }

  static openaiError(message, details = {}) {
    return new AppError(message, 500, 'OPENAI_ERROR', details);
  }

  static serviceUnavailable(message, details = {}) {
    return new AppError(message, 503, 'SERVICE_UNAVAILABLE', details);
  }
}

module.exports = { AppError };
