/**
 * HTTP mapping for Temu endpoints. Attaches validation middleware then calls TemuController.
 *
 * Responsibilities:
 * - Define GET endpoints (/search, /details, /health)
 * - Attach validate(schema) middleware for input validation
 * - Route to TemuController methods (no business logic here)
 *
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 *
 * @module routes/temu.routes
 */

const express = require('express');
const TemuController = require('../controllers/TemuController');
const { validateQuery } = require('../middlewares/validation');
const { TemuSearchSchema, TemuDetailsSchema } = require('../schemas/temu.schema');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * GET /search - Search Temu marketplace
 * Query params: searchClean (required), oemNumbers?, country?, page?
 */
router.get('/search',
  validateQuery(TemuSearchSchema),
  TemuController.search
);

/**
 * GET /details - Get Temu product details (TODO: Confirm if actively used)
 * Query params: itemId (required), country?
 */
router.get('/details',
  validateQuery(TemuDetailsSchema),
  TemuController.details
);

// NOTE: Provider-specific health endpoints removed to minimize API surface
// Use global /health endpoint instead

module.exports = router;
