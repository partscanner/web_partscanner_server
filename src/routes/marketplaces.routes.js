/**
 * HTTP mapping for Marketplaces configuration endpoints. Routes to MarketplacesController.
 * 
 * Responsibilities:
 * - Define GET endpoints (/capabilities, /health)
 * - Route to MarketplacesController methods (no business logic here)
 * - No validation needed - read-only configuration endpoint
 * 
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 * 
 * @module routes/marketplaces.routes
 */

const express = require('express');
const MarketplacesController = require('../controllers/MarketplacesController');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * GET / - Get marketplace provider capabilities and configuration
 * No query parameters - returns current environment-based configuration
 */
router.get('/', 
  MarketplacesController.getCapabilities
);

/**
 * GET /health - Marketplaces configuration service health check
 */
router.get('/health',
  MarketplacesController.health
);

module.exports = router;
