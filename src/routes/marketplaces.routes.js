/**
 * HTTP mapping for Marketplaces endpoints. Routes to MarketplacesController.
 * 
 * Responsibilities:
 * - Define POST /api/marketplaces for aggregated search with validation
 * - Define GET endpoints (/capabilities, /health) for configuration
 * - Route to MarketplacesController methods (no business logic here)
 * - Apply validation middleware for POST requests only
 * 
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 * 
 * @module routes/marketplaces.routes
 */

const express = require('express');
const MarketplacesController = require('../controllers/MarketplacesController');
const { validateBody } = require('../middlewares/validation');
const { MarketplacesSearchSchema } = require('../schemas/marketplaces.schema');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * POST / - Aggregated marketplace search
 * Body: { maker, model, year, userQuery, subModel?, engine? }
 * Response: { cleanSearch, translated, results: { provider: items[] } }
 * Note: VIN is explicitly excluded from the schema for privacy
 */
router.post('/',
  validateBody(MarketplacesSearchSchema),
  MarketplacesController.search
);

/**
 * GET / - Get marketplace provider capabilities and configuration
 * No query parameters - returns current environment-based configuration
 */
router.get('/', 
  MarketplacesController.getCapabilities
);

/**
 * GET /health - Marketplaces service health check
 */
router.get('/health',
  MarketplacesController.health
);

module.exports = router;
