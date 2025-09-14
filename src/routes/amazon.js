// src/routes/amazon.js
const express = require("express");
const router = express.Router();

// En Node 18+ fetch está disponible globalmente.
// Si usas Node <18, instala node-fetch y haz: const fetch = require('node-fetch');

const RAPIDAPI_KEY =
  process.env.RAPIDAPI_KEY ||
  "4f74e3bbbdmshcc1ba97f0bdbcacp19b0b8jsn40705ed42734";
const AMAZON_RAPIDAPI_HOST =
  process.env.AMAZON_RAPIDAPI_HOST || "real-time-amazon-data.p.rapidapi.com";
const AMAZON_RAPIDAPI_BASE_URL =
  process.env.AMAZON_RAPIDAPI_BASE_URL ||
  "https://real-time-amazon-data.p.rapidapi.com";

function requireKey(res) {
  if (!RAPIDAPI_KEY) {
    console.error("[AMAZON] RAPIDAPI_KEY missing in backend");
    res.status(500).json({ error: "RAPIDAPI_KEY missing in backend" });
    return false;
  }
  return true;
}

router.get("/health", async (_req, res) => {
  if (!requireKey(res)) return;
  try {
    const url = `${AMAZON_RAPIDAPI_BASE_URL}/search?query=test&page=1&country=US`;
    const upstream = await fetch(url, {
      method: "GET",
      headers: {
        "x-rapidapi-key": "4f74e3bbbdmshcc1ba97f0bdbcacp19b0b8jsn40705ed42734",
        "x-rapidapi-host": "real-time-amazon-data.p.rapidapi.com",
        accept: "application/json",
      },
    });
    const text = await upstream.text();
    console.log(
      "[AMAZON][HEALTH] status:",
      upstream.status,
      "body snippet:",
      text.slice(0, 120)
    );
    res.status(upstream.status).type("application/json").send(text);
  } catch (e) {
    console.error("[AMAZON][HEALTH] error:", e);
    res.status(500).json({ error: "Health check failed" });
  }
});

router.get("/search", async (req, res) => {
  if (!requireKey(res)) return;

  const {
    query = "",
    page = "1",
    country = "US",
    sort_by = "RELEVANCE",
    product_condition = "ALL",
  } = req.query;

  try {
    const params = new URLSearchParams({
      query: String(query),
      page: String(page),
      country: String(country),
      sort_by: String(sort_by),
      product_condition: String(product_condition),
    });

    const url = `${AMAZON_RAPIDAPI_BASE_URL}/search?${params.toString()}`;
    console.log("[AMAZON][SEARCH] →", url);

    const upstream = await fetch(url, {
      method: "GET",
      headers: {
        "x-rapidapi-key": "4f74e3bbbdmshcc1ba97f0bdbcacp19b0b8jsn40705ed42734",
        "x-rapidapi-host": "real-time-amazon-data.p.rapidapi.com",
        accept: "application/json",
        "accept-language": "en-US,en;q=0.9",
      },
    });

    const text = await upstream.text();
    console.log("[AMAZON][SEARCH] status:", upstream.status);

    // Reenviamos exactamente el status y el cuerpo de RapidAPI
    res.status(upstream.status).type("application/json").send(text);
  } catch (e) {
    console.error("[AMAZON][SEARCH] error:", e);
    res.status(500).json({ error: "Proxy error" });
  }
});

router.get("/details", async (req, res) => {
  if (!requireKey(res)) return;

  const { asin = "", country = "US" } = req.query;

  try {
    const params = new URLSearchParams({
      asin: String(asin),
      country: String(country),
    });
    const url = `${AMAZON_RAPIDAPI_BASE_URL}/product-details?${params.toString()}`;
    console.log("[AMAZON][DETAILS] →", url);

    const upstream = await fetch(url, {
      method: "GET",
      headers: {
        "x-rapidapi-key": "4f74e3bbbdmshcc1ba97f0bdbcacp19b0b8jsn40705ed42734",
        "x-rapidapi-host": "real-time-amazon-data.p.rapidapi.com",
        accept: "application/json",
        "accept-language": "en-US,en;q=0.9",
      },
    });

    const text = await upstream.text();
    console.log("[AMAZON][DETAILS] status:", upstream.status);
    res.status(upstream.status).type("application/json").send(text);
  } catch (e) {
    console.error("[AMAZON][DETAILS] error:", e);
    res.status(500).json({ error: "Proxy error" });
  }
});

module.exports = router;
