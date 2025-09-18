/**
 * Application Error - Standardized error class for controlled failures
 *
 * Responsibilities:
 * - Provide consistent error structure across the application
 * - Support HTTP status codes and error codes for API responses
 * - Enable error categorization and handling
 * - Support additional context/details for debugging
 *
 * Architecture: Utils (error handling)
 * Dependencies: None
 * Used by: All modules for throwing structured errors
 *
 * @module errors/AppError
 */

/**
 * Application Error class for controlled failures
 * Extends native Error with additional context for API responses
 */
class AppError extends Error {
  /**
   * Create an application error
   * @param {string} code - Error code (e.g., 'OPENAI_ERROR', 'VALIDATION_ERROR')
   * @param {number} status - HTTP status code (e.g., 400, 500)
   * @param {string} message - Human-readable error message
   * @param {Object} [details] - Additional error context/details
   */
  constructor(code, status, message, details = null) {
    super(message);
    
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.timestamp = new Date().toISOString();
    
    // Capture stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, AppError);
    }
  }

  /**
   * Convert error to JSON for API responses
   * @returns {Object} Error object suitable for JSON response
   */
  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
        timestamp: this.timestamp
      }
    };
  }
}

module.exports = {
  AppError
};