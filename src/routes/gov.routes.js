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

import express from 'express';
import * as GovController from '../controllers/GovController.js';
import { validateParams } from '../middlewares/validation.js';
import { GovVehicleSchema } from '../schemas/gov.schema.js';

const router = express.Router();

/**
 * GET /vehicle/:carNumber - Lookup vehicle by Israeli license number
 * Params: carNumber (required) - Israeli vehicle license number
 */
router.get('/vehicle/:carNumber', validateParams(GovVehicleSchema), GovController.getVehicle);

export default router;
