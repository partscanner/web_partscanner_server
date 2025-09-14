// src/routes/temu.js
const express = require('express');
const router = express.Router();

const TEMU_HOST = process.env.TEMU_RAPIDAPI_HOST;
const TEMU_BASE = process.env.TEMU_RAPIDAPI_BASE_URL;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;

function badEnv(res) {
  if (!RAPIDAPI_KEY || !TEMU_HOST || !TEMU_BASE) {
    return res.status(500).json({ error: 'Missing RAPIDAPI env for Temu' });
  }
  return false;
}

router.get('/health', async (_req, res) => {
  if (badEnv(res)) return;
  try {
    const url = `${TEMU_BASE}/search?query=test&page=1`;
    const u = await fetch(url, {
      headers: {
        'x-rapidapi-key': RAPIDAPI_KEY,
        'x-rapidapi-host': TEMU_HOST,
        accept: 'application/json',
      },
    });
    const text = await u.text();
    res.status(u.status).type('application/json').send(text);
  } catch (e) {
    console.error('[TEMU][HEALTH]', e);
    res.status(500).json({ error: 'Proxy error' });
  }
});

router.get('/search', async (req, res) => {
  if (badEnv(res)) return;
  const { query = '', page = '1' } = req.query;

  try {
    const params = new URLSearchParams({
      query: String(query),
      page: String(page),
    });
    const url = `${TEMU_BASE}/search?${params.toString()}`;
    const u = await fetch(url, {
      headers: {
        'x-rapidapi-key': RAPIDAPI_KEY,
        'x-rapidapi-host': TEMU_HOST,
        accept: 'application/json',
      },
    });
    const text = await u.text();
    res.status(u.status).type('application/json').send(text);
  } catch (e) {
    console.error('[TEMU][SEARCH]', e);
    res.status(500).json({ error: 'Proxy error' });
  }
});

router.get('/details', async (req, res) => {
  if (badEnv(res)) return;

  // soporta ?product_id=... O raw="product_id=xxx&foo=bar"
  const { product_id, raw } = req.query;
  const qs = raw ? String(raw) : new URLSearchParams({ product_id: String(product_id || '') }).toString();

  try {
    const url = `${TEMU_BASE}/product-details?${qs}`;
    const u = await fetch(url, {
      headers: {
        'x-rapidapi-key': RAPIDAPI_KEY,
        'x-rapidapi-host': TEMU_HOST,
        accept: 'application/json',
      },
    });
    const text = await u.text();
    res.status(u.status).type('application/json').send(text);
  } catch (e) {
    console.error('[TEMU][DETAILS]', e);
    res.status(500).json({ error: 'Proxy error' });
  }
});

module.exports = router;
