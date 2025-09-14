// src/routes/ebay.js
const express = require('express');
const router = express.Router();

const EBAY_HOST = process.env.EBAY_RAPIDAPI_HOST;
const EBAY_BASE = process.env.EBAY_RAPIDAPI_BASE_URL;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;

function badEnv(res) {
  if (!RAPIDAPI_KEY || !EBAY_HOST || !EBAY_BASE) {
    return res.status(500).json({ error: 'Missing RAPIDAPI env for eBay' });
  }
  return false;
}

// Health (ping simple)
router.get('/health', async (_req, res) => {
  if (badEnv(res)) return;
  try {
    const url = `${EBAY_BASE}/search?query=test&page=1`;
    const u = await fetch(url, {
      headers: {
        'x-rapidapi-key': RAPIDAPI_KEY,
        'x-rapidapi-host': EBAY_HOST,
        accept: 'application/json',
      },
    });
    const text = await u.text();
    res.status(u.status).type('application/json').send(text);
  } catch (e) {
    console.error('[EBAY][HEALTH]', e);
    res.status(500).json({ error: 'Proxy error' });
  }
});

// Búsqueda
router.get('/search', async (req, res) => {
  if (badEnv(res)) return;
  const { query = '', page = '1' } = req.query;

  try {
    const params = new URLSearchParams({
      query: String(query),
      page: String(page),
    });

    // algunos proveedores aceptan &country=US, &sort_by=..., agrega según tu proveedor
    const url = `${EBAY_BASE}/search?${params.toString()}`;
    const u = await fetch(url, {
      headers: {
        'x-rapidapi-key': RAPIDAPI_KEY,
        'x-rapidapi-host': EBAY_HOST,
        accept: 'application/json',
      },
    });
    const text = await u.text();
    res.status(u.status).type('application/json').send(text);
  } catch (e) {
    console.error('[EBAY][SEARCH]', e);
    res.status(500).json({ error: 'Proxy error' });
  }
});

// Detalle (flexible por proveedor)
router.get('/details', async (req, res) => {
  if (badEnv(res)) return;

  // soporta ?item_id=... (común) O bien pasar raw="item_id=123&foo=bar"
  const { item_id, raw } = req.query;
  const qs = raw ? String(raw) : new URLSearchParams({ item_id: String(item_id || '') }).toString();

  try {
    const url = `${EBAY_BASE}/product-details?${qs}`;
    const u = await fetch(url, {
      headers: {
        'x-rapidapi-key': RAPIDAPI_KEY,
        'x-rapidapi-host': EBAY_HOST,
        accept: 'application/json',
      },
    });
    const text = await u.text();
    res.status(u.status).type('application/json').send(text);
  } catch (e) {
    console.error('[EBAY][DETAILS]', e);
    res.status(500).json({ error: 'Proxy error' });
  }
});

module.exports = router;
