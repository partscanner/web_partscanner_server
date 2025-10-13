# Diagnostic Feature – Raw Rainforest API Inspection

**Purpose:** Temporary observability tool to analyze full Rainforest API response structure for shipping indicators  
**Date Added:** 2025-10-12  
**Status:** ✅ Active (Temporary Feature)

---

## 🎯 What It Does

Prints complete, untruncated JSON for each raw product returned by the Rainforest API **before normalization**.  
This allows developers to inspect all available fields and identify potential indicators for "ships to Israel" detection.

---

## ⚙️ How to Enable

### Environment Variable
```bash
DEBUG_SHIPPING_ANALYSIS=true npm start
```

### Startup Confirmation
When enabled, you'll see:
```
[AMAZON-RAINFOREST] 🔍 DIAGNOSTIC MODE – Full raw product inspection ENABLED (DEBUG_SHIPPING_ANALYSIS=true)
```

---

## 📊 Output Format

For each API request, the logs will show:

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
  "link": "https://www.amazon.co.uk/...",
  "rating": 4.7,
  "price": {
    "value": 17.34,
    "raw": "£17.34",
    "currency": "GBP"
  },
  "delivery": {
    "price": {
      "value": 17.34,
      "raw": "£17.34",
      "currency": "GBP",
      "is_free": false
    }
  },
  "availability": {
    "raw": null
  },
  ... full JSON ...
}
────────────────────────────────────────────────────────────────────────────────
```

---

## 🔍 Key Findings (Initial Analysis)

### Current Rainforest API Response Structure (amazon.co.uk)

**Fields Present:**
- ✅ `link`, `title`, `asin`, `rating`, `ratings_total`
- ✅ `price` (object with `value`, `raw`, `symbol`, `currency`)
- ✅ `delivery` (object with `price` only - no tagline or text)
- ✅ `availability` (object with `raw: null`)
- ✅ `image`, `position`, `is_prime`, `is_amazon_fresh`, `is_whole_foods_market`
- ✅ `categories`, `prices` (array)

**Fields NOT Present:**
- ❌ `delivery.tagline` - No delivery message (e.g., "Ships to Israel")
- ❌ `delivery.text` - No detailed shipping info
- ❌ `shipping` - No dedicated shipping field
- ❌ `offers` - No offers array
- ❌ `buybox_winner` - No buybox data
- ❌ Location-specific delivery info

### Critical Discovery 🚨

**The current Rainforest API responses from `amazon.co.uk` do NOT include shipping destination information!**

The `delivery` object only contains pricing info, not destination/location text.  
The `availability.raw` field is consistently `null`.

This explains why Phase 6B shipping detection returns:
- `shipsToIsrael: false`
- `shippingStatus: "Unknown or not available"` or `"Delivery available (Israel not mentioned)"`

---

## 💡 Implications for Phase 6C

### Option 1: Use Different Amazon Domain
Try `amazon.com` instead of `amazon.co.uk` - US site may include more detailed shipping info.

**Test:**
```bash
# Update .env
AMAZON_DOMAIN=amazon.com

# Test with diagnostic mode
DEBUG_SHIPPING_ANALYSIS=true npm start
```

### Option 2: Use Different Rainforest API Endpoint
Check if Rainforest offers a `/product` or `/offers` endpoint with more detailed shipping data.

### Option 3: Accept Current Limitation
Document that shipping detection is not reliable with current API responses and disable the filter by default.

### Option 4: Hybrid Approach
- Use price + availability as proxy indicators
- Only enable Israel filter when explicitly requested by users
- Frontend shows "Shipping info not available" badge

---

## 🧪 Testing Notes

### Observations from Test Run (2025-10-12)

**Query:** `TOYOTA CAMRY 2020 AIR 2.5l FILTER`  
**Domain:** `amazon.co.uk`  
**Results:** 18 products

**Sample Product Structure:**
```json
{
  "delivery": {
    "price": {
      "value": 17.34,
      "is_free": false
    }
  },
  "availability": {
    "raw": null  // ← Always null in all products tested
  }
}
```

**Detection Results:**
- 0 products detected as shipping to Israel
- 18 products marked as "Unknown or not available"

**Conclusion:** Current API responses lack shipping destination data.

---

## 📈 Performance Impact

**Minimal when disabled** (default):
- Zero overhead
- No logging
- No performance cost

**When enabled:**
- ~50-100ms additional console logging time per request
- Logs limited to first 5 products to reduce noise
- Indented JSON (~5-10KB per product)
- **Recommendation:** Use only in development/testing

---

## 🔧 Implementation Details

### File Modified
`src/services/AmazonService.rainforest.js`

### Changes Made

1. **Added Config Variable** (line 50)
```javascript
debugShippingAnalysis: process.env.DEBUG_SHIPPING_ANALYSIS === 'true',
```

2. **Startup Log** (lines 65-69)
```javascript
if (rainforestConfig.debugShippingAnalysis) {
  console.log(
    `[AMAZON-RAINFOREST] 🔍 DIAGNOSTIC MODE – Full raw product inspection ENABLED (DEBUG_SHIPPING_ANALYSIS=true)`
  );
}
```

3. **Diagnostic Logging Block** (lines 440-466)
- Checks if `debugShippingAnalysis` is enabled
- Limits to first 5 products
- Prints clear headers and full JSON
- Uses `JSON.stringify(item, null, 2)` for readability

---

## 🚀 Usage Examples

### Enable for Single Test
```bash
DEBUG_SHIPPING_ANALYSIS=true npm start
```

### Enable with Other Flags
```bash
DEBUG_SHIPPING_ANALYSIS=true FILTER_SHIP_ISRAEL=false MARKET_DEBUG=true npm start
```

### Disable (Default)
```bash
npm start  # Diagnostic mode OFF by default
```

---

## 🧹 Removal Instructions

When this diagnostic feature is no longer needed, remove:

1. **Config variable** (line 50)
2. **Startup log** (lines 65-69)
3. **Diagnostic logging block** (lines 440-466)
4. **This documentation file**

---

## ✅ Acceptance Criteria Review

| Criterion | Status | Notes |
|-----------|--------|-------|
| Prints full JSON per product | ✅ | Clear formatting with headers |
| Controlled by env variable | ✅ | `DEBUG_SHIPPING_ANALYSIS=true` |
| Disabled by default | ✅ | Zero overhead when OFF |
| No DTO alteration | ✅ | Read-only inspection |
| Console-only output | ✅ | Not included in API responses |
| Limits output (3-5 items) | ✅ | First 5 products shown |
| Clear separation | ✅ | Visual separators and headers |

**Overall Status:** ✅ **All criteria met**

---

## 📊 Next Steps

1. **Test with `amazon.com` domain** to see if US site has better shipping data
2. **Review Rainforest API documentation** for alternative endpoints
3. **Consider Phase 6C improvements** based on findings
4. **Document shipping detection limitations** in Phase 6B docs

---

## 🔗 Related Documentation

- **Phase 6B – Shipping Detection:** `PHASE_6B_shipping_detection.md`
- **Rainforest API Service:** `src/services/AmazonService.rainforest.js`
- **Backend Architecture:** `tools/BackendArchitecture.md`

---

**Status:** ✅ Diagnostic feature ready for use  
**Temporary:** Yes - remove after shipping analysis complete  
**Production:** ❌ Do NOT enable in production (development/testing only)

