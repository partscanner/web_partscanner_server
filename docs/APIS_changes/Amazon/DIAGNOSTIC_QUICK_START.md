# Diagnostic Mode – Quick Start

**🔍 Purpose:** Inspect raw Rainforest API responses for shipping analysis

---

## Enable

```bash
DEBUG_SHIPPING_ANALYSIS=true npm start
```

---

## Verify It's On

Look for startup log:
```
[AMAZON-RAINFOREST] 🔍 DIAGNOSTIC MODE – Full raw product inspection ENABLED
```

---

## Make Test Request

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"CAMRY","year":"2020","engine":"2.5L","userQuery":"air filter"}'
```

---

## Check Logs

```bash
tail -500 server.log | grep -A 100 "SHIPPING ANALYSIS"
```

Or watch in real-time:
```bash
tail -f server.log | grep --line-buffered -A 100 "SHIPPING ANALYSIS"
```

---

## What You'll See

```
================================================================================
🔍 [DEBUG][SHIPPING ANALYSIS] Raw Rainforest API Products (Before Normalization)
================================================================================

────────────────────────────────────────────────────────────────────────────────
📦 Raw Product #1 of 18
   Title: A-Premium Engine Air Filter...
   ASIN: B0BLYPK9NJ
────────────────────────────────────────────────────────────────────────────────
{
  "delivery": { ... },
  "availability": { ... },
  "price": { ... },
  ... full JSON ...
}
────────────────────────────────────────────────────────────────────────────────
```

Shows **first 5 products** with complete, untruncated JSON.

---

## What to Look For

**Shipping indicators:**
- `delivery.tagline` - Delivery message text
- `delivery.text` - Detailed shipping info
- `shipping` field - Dedicated shipping object
- `offers` array - Alternative offers with shipping
- `buybox_winner.shipping` - Primary offer shipping
- Any text mentioning "Israel" or specific countries

**Current finding:** `amazon.co.uk` responses **DO NOT** include these fields! 😞

---

## Try Different Domain

Update `.env`:
```bash
AMAZON_DOMAIN=amazon.com  # Try US site instead of UK
```

Restart and test again.

---

## Disable

Just restart normally:
```bash
npm start  # Diagnostic mode OFF
```

---

## Full Documentation

See: `docs/APIS_changes/DIAGNOSTIC_SHIPPING_ANALYSIS.md`

---

**⚠️ WARNING:** Only use in development - NOT production!

