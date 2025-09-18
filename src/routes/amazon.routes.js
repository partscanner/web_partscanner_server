/**
 * HTTP mapping for Amazon endpoints. Attaches validation middleware then calls AmazonController.
 * 
 * Responsibilities:
 * - Define GET endpoints (/search, /details, /health)
 * - Attach validate(schema) middleware for input validation
 * - Route to AmazonController methods (no business logic here)
 * 
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 * 
 * @module routes/amazon.routes
 */

const express = require('express');
const AmazonController = require('../controllers/AmazonController');
const { validateQuery } = require('../middlewares/validation');
const { AmazonSearchSchema, AmazonDetailsSchema } = require('../schemas/amazon.schema');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * GET /search - Search Amazon marketplace
 * Query params: searchClean (required), oemNumbers?, country?, page?
 */
router.get('/search', 
  validateQuery(AmazonSearchSchema),
  AmazonController.search
);

/**
 * GET /details - Get Amazon product details (TODO: Confirm if actively used)
 * Query params: asin (required), country?
 */
router.get('/details',
  validateQuery(AmazonDetailsSchema),
  AmazonController.details
);

// NOTE: Provider-specific health endpoints removed to minimize API surface
// Use global /health endpoint instead

module.exports = router;
