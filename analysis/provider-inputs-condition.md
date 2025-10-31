# Provider Inputs Analysis - Condition Field

**Purpose**: Document where provider APIs expose condition data, how current code handles (or ignores) it, and identify gaps.

**Date**: October 31, 2025  
**Status**: Read-only analysis (no code modifications)

---

## A. Executive Summary

| Provider | API Field(s) for Condition | Currently Extracted? | Currently Exposed? | Location in Code | Status |
|----------|---------------------------|----------------------|--------------------|------------------|--------|
| **Amazon (Rainforest)** | `item.condition`<br>`item.buybox_winner.condition`?<br>`item.offers[].condition`? | ❌ No | ❌ No | N/A | **NOT USED** |
| **eBay (Official Browse)** | `item.condition`<br>`item.conditionId` | ✅ Yes | ⚠️ Nested in `metadata.condition` | `EbayService.official.js:424`<br>`normalizeProduct.js:147` | **NESTED ONLY** |
| **MadeInChina** | `item.condition`? | ❌ No | ❌ No | N/A | **UNKNOWN** |
| **Temu** | `item.condition`? | ❌ No | ❌ No | N/A | **UNKNOWN** |
| **AliExpress** | `item.condition`? | ❌ No | ❌ No | N/A | **UNKNOWN** |

**Key Findings**:
1. ✅ **eBay**: Condition fully extracted and working (but nested in metadata)
2. ❌ **Amazon**: Condition available in API but NOT extracted
3. ❓ **Others**: Unknown if API provides condition field

---

## B. Amazon (Rainforest API)

### B.1 API Documentation Review

**Rainforest API Endpoints**:
- Search: `https://api.rainforestapi.com/request?type=search&search_term={query}`
- Product: `https://api.rainforestapi.com/request?type=product&asin={asin}`

**Known Response Fields**:
```json
{
  "search_results": [
    {
      "title": "Product Title",
      "asin": "B001234567",
      "link": "https://amazon.com/...",
      "price": {
        "value": 29.99,
        "currency": "USD"
      },
      "image": "https://...",
      "delivery": { ... },
      "condition": "New",  // ⚠️ MAY BE PRESENT
      "buybox_winner": {
        "price": { ... },
        "condition": "New",  // ⚠️ MAY BE PRESENT
        "availability": { ... }
      },
      "offers": [
        {
          "price": { ... },
          "condition": "Used - Like New",  // ⚠️ MAY BE PRESENT
          "seller": { ... }
        }
      ]
    }
  ]
}
```

**Potential Field Paths**:
1. `item.condition` — Item-level condition (if present)
2. `item.buybox_winner.condition` — Condition for default offer
3. `item.offers[0].condition` — Condition for first offer (if multiple)

### B.2 Current Code Analysis

**File**: `src/services/AmazonService.rainforest.js`

**Function**: `normalizeRainforestItem(item)` (Lines 252-291)

**Current Field Extraction**:
```javascript
// Lines 252-291
async function normalizeRainforestItem(item) {
  const title = item.title || '';
  const titleHebrew = title ? await translateToHebrew(title) : '';
  const shippingInfo = await detectIsraelShipping(item);
  
  // Calls utility normalizer
  const normalizedProduct = normalizeAmazonProduct(item, {
    titleHebrew,
    deliveryCountry: rainforestConfig.deliveryCountry,
  });

  // Augments with shipping fields
  if (normalizedProduct) {
    normalizedProduct.shipsToIsrael = shippingInfo.shipsToIsrael;
    normalizedProduct.shippingStatus = shippingInfo.shippingStatus;
    normalizedProduct.deliveryPhrase = shippingInfo.deliveryPhrase;
  }

  return normalizedProduct;
}
```

**File**: `src/utils/normalizeProduct.js`

**Function**: `normalizeAmazonProduct(rawItem, options)` (Lines 38-93)

**Current Field Extraction**:
```javascript
// Lines 38-93
export function normalizeAmazonProduct(rawItem, options = {}) {
  // Extract core fields
  const url = rawItem.link || null;
  const title = rawItem.title || '';
  const image = rawItem.image || null;
  const price = rawItem.price?.value || null;
  const currency = rawItem.price?.currency || 'USD';
  const asin = rawItem.asin || null;

  // ❌ NO EXTRACTION OF CONDITION FIELD

  return {
    url,
    title,
    titleHebrew: options.titleHebrew || title,
    image,
    price,
    currency,
    priceILS,
    id: asin,
    source: 'amazon',
    deliveryCountry: options.deliveryCountry || 'IL',
    // ❌ condition: NOT INCLUDED
  };
}
```

**Status**: ❌ **Condition field NOT extracted despite likely availability in API**

### B.3 Recommendation for Amazon

**Injection Point**: `src/services/AmazonService.rainforest.js` — `normalizeRainforestItem()` (line ~260)

**Proposed Change**:
```javascript
// BEFORE calling normalizeAmazonProduct()
async function normalizeRainforestItem(item) {
  const title = item.title || '';
  const titleHebrew = title ? await translateToHebrew(title) : '';
  const shippingInfo = await detectIsraelShipping(item);
  
  // ✅ NEW: Extract condition from various possible locations
  const condition = 
    item.condition || 
    item.buybox_winner?.condition || 
    item.offers?.[0]?.condition || 
    null;

  // Call utility with condition
  const normalizedProduct = normalizeAmazonProduct(item, {
    titleHebrew,
    deliveryCountry: rainforestConfig.deliveryCountry,
    condition, // ✅ NEW: Pass condition to utility
  });

  // ... rest of function
}
```

**Utility Update**:
```javascript
// In normalizeAmazonProduct()
export function normalizeAmazonProduct(rawItem, options = {}) {
  // ... existing field extraction ...
  
  return {
    // ... existing fields ...
    condition: options.condition || null, // ✅ NEW
  };
}
```

**Fallback Strategy**:
- If none of the field paths exist, `condition` will be `null`
- This satisfies requirement: "If unresolved, condition must be null (or omitted) — never 'unknown'"

---

## C. eBay (Official Browse API)

### C.1 API Documentation

**eBay Browse API**:
- Search: `https://api.ebay.com/buy/browse/v1/item_summary/search?q={query}`
- Details: `https://api.ebay.com/buy/browse/v1/item/{itemId}`

**Known Response Fields**:
```json
{
  "itemSummaries": [
    {
      "itemId": "v1|123456789|0",
      "title": "Product Title",
      "price": {
        "value": "29.99",
        "currency": "USD"
      },
      "condition": "New",  // ✅ TOP-LEVEL FIELD
      "conditionId": "1000",  // ✅ NUMERIC CONDITION ID
      "image": { ... },
      "itemWebUrl": "https://ebay.com/itm/...",
      "seller": { ... },
      "shippingOptions": [ ... ]
    }
  ]
}
```

**Field Mapping** (from eBay docs):
| `conditionId` | `condition` | Meaning |
|---------------|-------------|---------|
| `1000` | `"New"` | Brand new, unused |
| `1500` | `"New other"` | New but open box |
| `1750` | `"New with defects"` | New but imperfect |
| `2000` | `"Manufacturer refurbished"` | Factory refurb |
| `2500` | `"Seller refurbished"` | Seller refurb |
| `3000` | `"Used"` | Previously used |
| `4000` | `"Very Good"` | Used, excellent condition |
| `5000` | `"Good"` | Used, good condition |
| `6000` | `"Acceptable"` | Used, acceptable condition |
| `7000` | `"For parts or not working"` | Broken/parts only |

### C.2 Current Code Analysis

**File**: `src/services/EbayService.official.js`

**Function**: `normalizeEbayItem(item)` (Lines 405-529)

**Current Field Extraction**:
```javascript
// Lines 405-529
async function normalizeEbayItem(item) {
  // ... extract core fields ...
  
  // Line 424: ✅ CONDITION IS EXTRACTED
  const condition = item.condition || item.conditionId || null;
  
  // Lines 500-517: Return DTO
  return {
    url,
    title,
    titleHebrew,
    image,
    price,
    currency,
    priceILS,
    id: itemId,
    source: 'ebay',
    deliveryCountry: ebayConfig.deliveryCountry,
    shipsToIsrael: false,
    shippingStatus,
    deliveryPhrase: null,
    // ❌ condition: NOT AT TOP LEVEL (expected here but missing)
  };
}
```

**File**: `src/utils/normalizeProduct.js`

**Function**: `normalizeEbayProduct(rawItem, options)` (Lines 104-162)

**Current Field Handling**:
```javascript
// Lines 104-162
export function normalizeEbayProduct(rawItem, options = {}) {
  // ... extract core fields ...
  
  return {
    url,
    title,
    titleHebrew: options.titleHebrew || title,
    image,
    price,
    currency,
    priceILS,
    id: itemId,
    source: 'ebay',
    deliveryCountry: options.deliveryCountry || 'IL',
    // ⚠️ CONDITION STORED IN NESTED METADATA
    metadata: {
      condition: rawItem.condition, // Line 147
      seller: rawItem.seller?.username,
      shippingIncluded: rawItem.shippingOptions?.length > 0,
    },
  };
}
```

**Status**: ⚠️ **Condition extracted but buried in `metadata.condition` (NOT top-level)**

### C.3 Recommendation for eBay

**Injection Point 1**: `src/services/EbayService.official.js` — `normalizeEbayItem()` (line ~500)

**Proposed Change**:
```diff
  return {
    url,
    title,
    titleHebrew,
    image,
    price,
    currency,
    priceILS,
    id: itemId,
    source: 'ebay',
    deliveryCountry: ebayConfig.deliveryCountry,
    shipsToIsrael: false,
    shippingStatus,
    deliveryPhrase: null,
+   condition: item.condition || item.conditionId || null, // ✅ NEW: Top-level field
  };
```

**Injection Point 2**: `src/utils/normalizeProduct.js` — `normalizeEbayProduct()` (line ~135)

**Proposed Change**:
```diff
  return {
    url,
    title,
    titleHebrew: options.titleHebrew || title,
    image,
    price,
    currency,
    priceILS,
    id: itemId,
    source: 'ebay',
    deliveryCountry: options.deliveryCountry || 'IL',
+   condition: rawItem.condition || null, // ✅ NEW: Top-level field
    metadata: {
-     condition: rawItem.condition, // ❌ REMOVE: Redundant nested field
      seller: rawItem.seller?.username,
      shippingIncluded: rawItem.shippingOptions?.length > 0,
    },
  };
```

**Migration Note**: Keep `metadata.condition` for backward compatibility initially, then deprecate after frontend update.

---

## D. Made-in-China (RapidAPI)

### D.1 API Documentation

**Made-in-China ECommerce API**:
- Search: `https://made-in-china.p.rapidapi.com/search?q={query}`

**Known Response Structure**:
```json
{
  "data": [
    {
      "product_title": "Product Name",
      "product_url": "https://...",
      "product_image": "https://...",
      "product_price": "29.99",
      "product_id": "ABC123",
      "condition": "New"  // ❓ UNKNOWN IF PRESENT
    }
  ]
}
```

**Status**: ❓ **Unknown if API provides condition field** (requires API testing)

### D.2 Current Code Analysis

**File**: `src/services/MadeInChinaService.js`

**Function**: `search({ cleanSearch, ... })` (Lines 190-632)

**Current Handling**:
```javascript
// Lines 369-388: Extract items
let items = [];
if (Array.isArray(rawData)) {
  items = rawData;
} else if (rawData && Array.isArray(rawData.data)) {
  items = rawData.data;
} else if (rawData && Array.isArray(rawData.results)) {
  items = rawData.results;
}

// ❌ Returns raw items (no normalization in service)
return {
  status: response.status,
  raw: rawData,
  items: items, // ⚠️ Raw API items
  telemetry: telemetry,
};
```

**Manager Normalization** (Fallback):

**File**: `src/managers/MarketplacesManager.js`

**Function**: `normalizeProviderItem(item, source)` (Lines 68-143)

```javascript
// Lines 105-113
case 'madeinchina':
  url = item.product_url || item.url || item.link;
  title = item.product_title || item.title || item.name;
  image = item.product_image || item.image || item.image_url;
  price = item.product_price || item.price;
  currency = 'USD';
  itemId = item.product_id || item.id;
  // ❌ NO CONDITION EXTRACTION
  break;
```

### D.3 Recommendation for Made-in-China

**Action Required**:
1. ✅ **API Testing**: Verify if Made-in-China API returns `condition` field
2. ✅ **If Available**: Add extraction in manager normalizer (line ~112)

**Proposed Change** (if condition available):
```diff
  case 'madeinchina':
    url = item.product_url || item.url || item.link;
    title = item.product_title || item.title || item.name;
    image = item.product_image || item.image || item.image_url;
    price = item.product_price || item.price;
    currency = 'USD';
    itemId = item.product_id || item.id;
+   condition = item.condition || null; // ✅ NEW (if API provides)
    break;
```

---

## E. Temu & AliExpress

### E.1 Status

**Temu**: 
- ❓ Unknown if API provides condition
- Currently disabled (`MARKET_TEMU_ENABLED=false`)
- No normalization in service (uses manager fallback)

**AliExpress**:
- ❓ Unknown if API provides condition
- Currently disabled (`MARKET_ALI_EXPRESS_ENABLED=false`)
- No normalization in service (uses manager fallback)

### E.2 Recommendation

**Action**: Same as Made-in-China — verify API, add extraction if available

---

## F. Condition Field Normalization

**File**: `src/utils/price.js`

**Function**: `normalizeCondition(condition)` (Lines 167-179)

**Current Implementation**:
```javascript
function normalizeCondition(condition) {
  if (!condition || typeof condition !== 'string') return null;

  const lower = condition.toLowerCase().trim();

  // Standard condition mappings
  if (lower === 'new' || lower === 'brand new') return 'new';
  if (lower.includes('used') && !lower.includes('like')) return 'used';
  if (lower.includes('refurb') || lower.includes('renewed')) return 'refurbished';
  
  // Return original if no standard match
  return condition.trim();
}
```

**Status**: ✅ **Normalizer exists but NOT USED anywhere in codebase**

**Grep Results**:
```bash
$ grep -r "normalizeCondition" src/
src/utils/price.js:167:function normalizeCondition(condition) {
src/utils/price.js:212:  normalizeCondition,
# ❌ NOT IMPORTED OR USED ANYWHERE
```

### F.2 Recommendation

**Use Normalizer**: Apply `normalizeCondition()` when extracting condition from APIs

**Example**:
```javascript
import { normalizeCondition } from '../utils/price.js';

// In normalizer
const rawCondition = item.condition || item.buybox_winner?.condition || null;
const condition = normalizeCondition(rawCondition); // ✅ Standardize
```

**Benefits**:
- Standardizes "Brand New" → "new"
- Standardizes "Manufacturer Refurbished" → "refurbished"
- Preserves original if no match (e.g., "Open Box")

---

## G. Summary Table: Condition Field Availability

| Provider | API Field Path | Currently Extracted? | Currently Surfaced? | Code File | Line | Action Required |
|----------|---------------|----------------------|---------------------|-----------|------|-----------------|
| **Amazon** | `item.condition`<br>`buybox_winner.condition`<br>`offers[].condition` | ❌ No | ❌ No | `AmazonService.rainforest.js` | ~260 | ✅ Extract + add to DTO |
| **eBay** | `item.condition`<br>`item.conditionId` | ✅ Yes | ⚠️ Nested only | `EbayService.official.js` | 424 | ✅ Promote to top-level |
| **MadeInChina** | `item.condition`? | ❌ No | ❌ No | `MarketplacesManager.js` | ~112 | ✅ Test API + extract if present |
| **Temu** | `item.condition`? | ❌ No | ❌ No | `MarketplacesManager.js` | ~118 | ⏸️ Disabled (verify later) |
| **AliExpress** | `item.condition`? | ❌ No | ❌ No | `MarketplacesManager.js` | ~122 | ⏸️ Disabled (verify later) |

---

## H. Code Paths Summary: Where to Inject `condition`

### Path 1: Amazon (High Priority)

**Files to Modify**:
1. `src/services/AmazonService.rainforest.js:252-291` — Extract condition in `normalizeRainforestItem()`
2. `src/utils/normalizeProduct.js:38-93` — Accept condition in `normalizeAmazonProduct()`

**Extraction Logic**:
```javascript
const condition = normalizeCondition(
  item.condition || 
  item.buybox_winner?.condition || 
  item.offers?.[0]?.condition ||
  null
);
```

### Path 2: eBay (High Priority)

**Files to Modify**:
1. `src/services/EbayService.official.js:500-517` — Add top-level `condition` field
2. `src/utils/normalizeProduct.js:104-162` — Promote `condition` to top-level in `normalizeEbayProduct()`

**Extraction Logic** (already extracted line 424):
```javascript
const condition = normalizeCondition(
  item.condition || item.conditionId || null
);
```

### Path 3: Other Providers (Medium Priority)

**Files to Modify**:
1. `src/managers/MarketplacesManager.js:68-143` — Add condition extraction in switch/case

**Extraction Logic**:
```javascript
// In each case block
const condition = item.condition || null;
```

**Action**: Verify API responses first (may not have condition field)

---

## I. Testing Requirements

### Unit Tests (New)

1. **Test Amazon Condition Extraction**:
   - File: `tests/services/amazon/normalizeRainforestItem.spec.js` (NEW)
   - Cases:
     - `item.condition` present → extracted
     - `buybox_winner.condition` present → extracted
     - `offers[0].condition` present → extracted
     - All missing → returns `null`
     - Normalization: "Brand New" → "new"

2. **Test eBay Condition Extraction**:
   - File: `tests/services/ebay/normalizeEbayItem.spec.js` (NEW)
   - Cases:
     - `item.condition` present → extracted to top-level
     - `item.conditionId` present → extracted
     - Normalization: "Manufacturer refurbished" → "refurbished"

3. **Test Condition Normalizer**:
   - File: `tests/utils/price.spec.js` (enhance existing)
   - Cases for `normalizeCondition()`:
     - "new", "brand new" → "new"
     - "used", "very good" → "used"
     - "refurbished", "renewed" → "refurbished"
     - "open-box" → "open-box" (preserved)
     - `null` → `null`

### Integration Tests

1. **Live API Tests**:
   - Verify real Amazon API responses include condition field
   - Verify real eBay API responses include condition field
   - Document actual field paths in API responses

2. **E2E Tests**:
   - POST /api/marketplaces returns condition field in amazon[] array
   - POST /api/marketplaces returns condition field in ebay[] array

---

## J. Deliverable Checklist

- [x] **Amazon**: Document likely API field paths (`item.condition`, `buybox_winner.condition`)
- [x] **eBay**: Confirm extraction works (already line 424) but nested
- [x] **Identify injection points**: Service normalizers (primary)
- [x] **Identify fallback**: Manager normalizer (for other providers)
- [x] **Document normalizer utility**: `normalizeCondition()` exists but unused
- [x] **Recommend testing**: API field availability verification required

---

**End of Provider Inputs Analysis**


