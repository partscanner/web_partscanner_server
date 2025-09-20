/**
 * HTTP mapping for GOV IL vehicle endpoints. Attaches validation middleware then calls GovController.
 * 
 * Responsibilities:
 * - Define GET endpoint (/vehicle/:carNumber)
 * - Attach validate(schema) middleware for input validation
 * - Route to GovController methods (no business logic here)
 * 
 * Layer: Routes (HTTP mapping only)
 * Next Layer: Controllers
 * 
 * @module routes/gov.routes
 */

const express = require('express');
const GovController = require('../controllers/GovController');
const { validateParams } = require('../middlewares/validation');
const { GovVehicleSchema } = require('../schemas/gov.schema');

const router = express.Router();

/**
 * GET /vehicle/:carNumber - Lookup vehicle by Israeli license number
 * Params: carNumber (required) - Israeli vehicle license number
 */
router.get('/vehicle/:carNumber', 
  validateParams(GovVehicleSchema),
  GovController.getVehicle
);

module.exports = router;
