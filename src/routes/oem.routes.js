// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file defines the /api/oem endpoint routes for OEM extraction.
// The OEM feature is not part of the new architecture (only /api/gov and /api/marketplaces).

/**
 * OEM Routes - Vehicle parts identification and OEM resolution
 * 
 * Responsibilities:
 * - Define HTTP endpoints for OEM extraction
 * - Apply request validation (body schema)
 * - Route to OEMController methods
 * - No business logic - pure HTTP mapping
 *
 * Architecture: Routes (HTTP mapping only)
 * Dependencies: OEMController, validation middleware
 * Endpoints: POST /api/oem/extract, POST /api/oem
 *
 * @module routes/oem.routes
 */

const { Router } = require('express');
const OEMController = require('../controllers/OEMController');
const { validateBody } = require('../middlewares/validation');
const { OEMExtractionSchemaWithValidation } = require('../schemas/oem.schema');

const router = Router();

// POST /api/oem/extract - Primary OEM extraction endpoint
router.post('/extract', 
  validateBody(OEMExtractionSchemaWithValidation),
  OEMController.extract
);

// POST /api/oem - Alias for backward compatibility
router.post('/', 
  validateBody(OEMExtractionSchemaWithValidation),
  OEMController.extract  
);

// Health endpoint removed - use global /health instead

module.exports = router;
