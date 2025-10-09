/**
 * Request ID Middleware - Attach unique IDs for request tracing
 * 
 * Responsibilities:
 * - Generate or extract X-Request-ID header for each request
 * - Attach requestId to req object for downstream logging
 * - Support client-provided request IDs or auto-generate UUIDs
 * 
 * Architecture: Middleware (request augmentation)
 * Dependencies: crypto (Node.js built-in)
 * Used by: Express app (global middleware)
 * 
 * @module middlewares/requestId
 */

const { randomUUID } = require('crypto');

/**
 * Request ID middleware
 * Extracts or generates a unique request ID for tracing
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
function requestIdMiddleware(req, res, next) {
  // Use client-provided request ID or generate new one
  req.requestId = req.headers['x-request-id'] || randomUUID();
  
  // Optionally set response header for debugging
  res.setHeader('X-Request-ID', req.requestId);
  
  next();
}

module.exports = requestIdMiddleware;

