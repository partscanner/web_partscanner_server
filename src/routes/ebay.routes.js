/**
 * HTTP mapping for eBay endpoints. Attaches validation middleware then calls EbayController.
 *
 * Responsibilities:
 * - Define GET endpoints (/search, /details, /health)
 * - Attach validate(schema) middleware for input validation
 * - Route to EbayController methods (no business logic here)
 *
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 *
 * @module routes/ebay.routes
 */

const express = require('express');
const EbayController = require('../controllers/EbayController');
const { validateQuery } = require('../middlewares/validation');
const { EbaySearchSchema, EbayDetailsSchema } = require('../schemas/ebay.schema');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * GET /search - Search eBay marketplace
 * Query params: searchClean (required), oemNumbers?, country?, page?
 */
router.get('/search',
  validateQuery(EbaySearchSchema),
  EbayController.search
);

/**
 * GET /details - Get eBay product details (TODO: Confirm if actively used)
 * Query params: itemId (required), country?
 */
router.get('/details',
  validateQuery(EbayDetailsSchema),
  EbayController.details
);

// NOTE: Provider-specific health endpoints removed to minimize API surface
// Use global /health endpoint instead

module.exports = router;
