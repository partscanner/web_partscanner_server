/**
 * HTTP mapping for Made-in-China endpoints. Attaches validation middleware then calls MadeInChinaController.
 * 
 * Responsibilities:
 * - Define GET endpoints (/search, /details, /health)
 * - Attach validate(schema) middleware for input validation
 * - Route to MadeInChinaController methods (no business logic here)
 * 
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 * 
 * @module routes/madeinchina.routes
 */

const express = require('express');
const MadeInChinaController = require('../controllers/MadeInChinaController');
const { validateQuery } = require('../middlewares/validation');
const { MadeInChinaSearchSchema, MadeInChinaDetailsSchema } = require('../schemas/madeinchina.schema');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * GET /search - Search Made-in-China marketplace
 * Query params: searchClean (required), oemNumbers?, country?, page?
 * Optional vehicle context: make, model, year, engine, vin (for AI vetting)
 */
router.get('/search', 
  validateQuery(MadeInChinaSearchSchema),
  MadeInChinaController.search
);

/**
 * GET /details - Get Made-in-China product details
 * Query params: productId (required), country?
 */
router.get('/details',
  validateQuery(MadeInChinaDetailsSchema),
  MadeInChinaController.details // This will return not implemented error for now
);

/**
 * GET /health - Made-in-China service health check
 */
router.get('/health',
  MadeInChinaController.health
);

module.exports = router;
