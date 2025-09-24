/**
 * HTTP mapping for AliExpress endpoints. Attaches validation middleware then calls AliExpressController.
 * 
 * Responsibilities:
 * - Define GET endpoints (/search, /details)
 * - Attach validate(schema) middleware for input validation
 * - Route to AliExpressController methods (no business logic here)
 * 
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 * 
 * @module routes/aliexpress.routes
 */

const express = require('express');
const AliExpressController = require('../controllers/AliExpressController');
const { validateQuery } = require('../middlewares/validation');
const { AliExpressSearchSchema, AliExpressDetailsSchema } = require('../schemas/aliexpress.schema');

const router = express.Router();

/**
 * GET /search - Search AliExpress marketplace
 * Query params: searchClean (required), oemNumbers?, country?, page?
 * Optional vehicle context: make?, model?, year?, engine?, vin?
 */
router.get('/search', 
  validateQuery(AliExpressSearchSchema),
  AliExpressController.search
);

/**
 * GET /details - Get AliExpress product details (stub for future use)
 * Query params: itemId (required), country?
 */
router.get('/details',
  validateQuery(AliExpressDetailsSchema),
  AliExpressController.details
);

// NOTE: Provider-specific health endpoints removed to minimize API surface
// Use global /health endpoint instead

module.exports = router;
