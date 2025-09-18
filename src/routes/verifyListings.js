import { Router } from "express";
import { verifyListings } from "../services/chatGptService.js";

const router = Router();

router.post("/verify", async (req, res, next) => {
  try {
    const { targetOEM, vehicle, listings } = req.body;
    const result = await verifyListings({ targetOEM, vehicle, listings });
    return res.status(200).json(result);
  } catch (e) {
    next(e);
  }
});

export default router;
