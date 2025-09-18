// src/routes/oem.js
import { Router } from "express";
import { resolveOEM } from "../services/chatGptService.js";

const router = Router();

async function extractHandler(req, res, next) {
  try {
    const { manufacturer, model, year, engine, vin, userQuery } = req.body;

    // detección hebreo: manufacturer/model/query
    const text = [manufacturer, model, userQuery].filter(Boolean).join(" ");
    const hasHebrew = /[\u0590-\u05FF]/.test(text);

    const payload = {
      make: manufacturer,
      model,
      year,
      actualEngine: engine,
      actualVin: vin,
      cleanQuery: userQuery,
      hasHebrew,
      translatedQuery: "" // el modelo traduce; lo dejamos vacío
    };

    const result = await resolveOEM(payload);
    return res.status(200).json(result);
  } catch (e) {
    next(e);
  }
}

router.post("/extract", extractHandler);
// Alias for backward/alternate clients:
router.post("/", extractHandler);

export default router;
