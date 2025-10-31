# Product Condition Field - Implementation Analysis (Read-Only)

**Date**: October 31, 2025  
**Analyst**: Senior Codebase Auditor  
**Status**: Read-only analysis - No code modifications  
**Goal**: Add top-level `condition` field to Product DTO across all providers

---

## Executive Summary

This analysis provides a complete, actionable plan to add a top-level `condition: string | null` field to Product DTOs returned by the marketplace aggregation endpoint (`POST /api/marketplaces`). Currently, only eBay extracts condition data (nested in `metadata.condition`), while Amazon and other providers ignore this field despite likely API availability.

**Scope**: Add `condition` to 6 DTO creation points across 3 file types (services, utilities, manager). Promote eBay's nested field to top-level, extract Amazon's condition from Rainforest API, and handle legacy providers gracefully. Total estimated changes: **~150 lines across 7 files** (6 code files + 1 test file).

**Key Decisions**:
- Normalized values: `"new"`, `"used"`, `"refurbished"`, `"open-box"`, `"for-parts"`, or `null`
- Never use string `"unknown"` — always `null` for indeterminate condition
- Reuse existing `normalizeCondition()` utility (currently unused at `src/utils/price.js:167-179`)
- Keep backward compatibility: retain eBay's `metadata.condition` for 1 release cycle

---

## 1. Architecture Map (Request → DTO → Response)

### 1.1 Request Flow Overview

```
POST /api/marketplaces (with vehicle + userQuery)
  ↓
  Route: src/routes/marketplaces.routes.js (Zod validation)
  ↓
  Controller: src/controllers/MarketplacesController.js:301-501
    - Translate query
    - Build cleanSearch
    - Call aggregateMarketplaces()
  ↓
  Manager: src/managers/MarketplacesManager.js:252-499
    - Fan-out to enabled providers (parallel)
    - Normalize items (via normalizeProviderItem fallback)
  ↓
  ┌─────────────┬─────────────┬─────────────────┐
  │ Amazon      │ eBay        │ Others          │
  │ Service     │ Service     │ (MadeInChina)   │
  └─────────────┴─────────────┴─────────────────┘
  ↓
  Controller: Assemble response (lines 436-453)
  ↓
  Response: { cleanSearch, results: { amazon: [], ebay: [], ... }, errors, telemetry }
```

### 1.2 DTO Creation Points (All 6 Paths)

| # | Path | File | Function | Lines | DTO Type | Has `condition`? |
|---|------|------|----------|-------|----------|------------------|
| **1** | Amazon Service | `src/services/AmazonService.rainforest.js` | `normalizeRainforestItem()` | 252-291 | Extended (11 fields) | ❌ No |
| **2** | eBay Service | `src/services/EbayService.official.js` | `normalizeEbayItem()` | 405-529 | Extended + metadata | ⚠️ Nested only |
| **3** | Amazon Utility | `src/utils/normalizeProduct.js` | `normalizeAmazonProduct()` | 38-93 | Basic (10 fields) | ❌ No |
| **4** | eBay Utility | `src/utils/normalizeProduct.js` | `normalizeEbayProduct()` | 104-162 | Basic + metadata | ⚠️ Nested only |
| **5** | Generic Utility | `src/utils/normalizeProduct.js` | `normalizeGenericProduct()` | 173-226 | Basic (10 fields) | ❌ No |
| **6** | Manager Legacy | `src/managers/MarketplacesManager.js` | `normalizeProviderItem()` | 68-143 | Legacy (7 fields) | ❌ No |

**Key Observations**:
- **Paths 1-2** (Service normalizers): Used by Amazon/eBay, return extended DTOs with shipping fields
- **Paths 3-5** (Utility normalizers): Called by services or standalone, return basic DTOs
- **Path 6** (Manager fallback): Used by MadeInChina/Temu/AliExpress, returns minimal DTO
- **Only eBay** currently extracts condition (line 424 in service, line 147 in utility)

---

## 2. Current DTO Shapes & Differences

### 2.1 Field Comparison Matrix

| Field | Amazon<br>Service | eBay<br>Service | Amazon<br>Utility | eBay<br>Utility | Generic<br>Utility | Manager<br>Legacy |
|-------|-------------------|-----------------|-------------------|-----------------|--------------------|--------------------|
| `url` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `title` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `titleHebrew` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| `image` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `price` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `currency` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `priceILS` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| `id` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `source` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `deliveryCountry` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| `shipsToIsrael` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `shippingStatus` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `deliveryPhrase` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `metadata.*` | ❌ | ✅ | ❌ | ✅ | ❌ | ❌ |
| **`condition`** | **❌** | **❌** | **❌** | **❌** | **❌** | **❌** |
| `metadata.condition` | ❌ | ✅ | ❌ | ✅ | ❌ | ❌ |

**Current State of `condition`**:
- ✅ **eBay**: Extracted but buried in `metadata.condition` (service line 424, utility line 147)
- ❌ **Amazon**: Not extracted despite likely API availability
- ❌ **Others**: Not extracted (unknown if APIs provide)

### 2.2 eBay Current Implementation

**Service** (`src/services/EbayService.official.js:424`):
```javascript
const condition = item.condition || item.conditionId || null;
// ... but NOT added to top-level DTO, only to metadata later
```

**Utility** (`src/utils/normalizeProduct.js:147`):
```javascript
metadata: {
  condition: rawItem.condition, // ⚠️ Nested, not top-level
  seller: rawItem.seller?.username,
  shippingIncluded: rawItem.shippingOptions?.length > 0,
}
```

---

## 3. Provider Field Sources for `condition`

### 3.1 eBay Browse API (Confirmed Available)

**API Fields**: `item.condition` (string) and `item.conditionId` (string/number)

**Current Code** (`src/services/EbayService.official.js:424`):
```javascript
const condition = item.condition || item.conditionId || null;
```

**Status**: ✅ Already extracted, just needs promotion to top-level

**Mapping** (from eBay documentation):
| API Value | Normalized To |
|-----------|---------------|
| `"New"`, `"Brand New"` | `"new"` |
| `"Used"`, `"Very Good"`, `"Good"`, `"Acceptable"` | `"used"` |
| `"Manufacturer refurbished"`, `"Seller refurbished"` | `"refurbished"` |
| `"New other"`, `"New with defects"` | `"open-box"` |
| `"For parts or not working"` | `"for-parts"` |

### 3.2 Amazon Rainforest API (Likely Available)

**Potential Field Paths** (to be verified during implementation):
1. `item.condition` — Item-level condition (primary)
2. `item.buybox_winner.condition` — Condition of default/featured offer
3. `item.offers[0].condition` — Condition of first available offer

**Current Code**: ❌ Not extracted anywhere

**Extraction Strategy** (proposed):
```javascript
// In normalizeRainforestItem() - line ~260
const rawCondition = 
  item.condition || 
  item.buybox_winner?.condition || 
  item.offers?.[0]?.condition || 
  null;
const condition = normalizeCondition(rawCondition);
```

**Fallback**: If all paths are undefined → `condition: null`

### 3.3 Legacy Providers (MadeInChina, Temu, AliExpress)

**Status**: ❓ Unknown if APIs provide condition field

**Current Code** (`src/managers/MarketplacesManager.js:105-122`):
```javascript
case 'madeinchina':
  url = item.product_url || item.url || item.link;
  title = item.product_title || item.title || item.name;
  // ... other fields ...
  // ❌ NO CONDITION EXTRACTION
  break;
```

**Action Required**:
1. Test live API responses to confirm field availability
2. If `item.condition` exists → extract it
3. If not → `condition: null`

**Proposed Extraction** (if available):
```javascript
case 'madeinchina':
  // ... existing fields ...
  condition = item.condition || null; // NEW
  break;
```

---

## 4. Normalization Strategy

### 4.1 Existing Normalizer (Currently Unused)

**File**: `src/utils/price.js`  
**Function**: `normalizeCondition(condition)` (Lines 167-179)  
**Status**: ✅ Exists but NOT USED anywhere in codebase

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

**Gaps**:
- ❌ Doesn't handle "open-box", "for-parts"
- ❌ Returns original string for unknown values (should return `null`)

### 4.2 Enhanced Normalization Rules

**Proposed Enhancement** (to existing function):

```javascript
function normalizeCondition(condition) {
  if (!condition || typeof condition !== 'string') return null;

  const lower = condition.toLowerCase().trim();

  // Standard mappings (exact or pattern match)
  if (lower === 'new' || lower === 'brand new') return 'new';
  if (lower.includes('used')) return 'used';
  if (lower.includes('refurb') || lower.includes('renewed')) return 'refurbished';
  if (lower.includes('open') && lower.includes('box')) return 'open-box';
  if (lower.includes('parts') || lower.includes('not working')) return 'for-parts';
  
  // ✅ NEW: Return null for ambiguous/unknown values
  logger.debug({ rawCondition: condition }, 'Unknown condition value, returning null');
  return null;
}
```

**Mapping Examples**:
| Raw Value | Normalized To |
|-----------|---------------|
| `"New"`, `"Brand New"`, `"NEW"` | `"new"` |
| `"Used"`, `"Very Good"`, `"Pre-owned"` | `"used"` |
| `"Manufacturer refurbished"`, `"Renewed"` | `"refurbished"` |
| `"Open Box"`, `"New other"` | `"open-box"` |
| `"For parts"`, `"Not working"` | `"for-parts"` |
| `"Like New"`, `"Excellent"`, ambiguous | `null` (indeterminate) |
| `null`, `undefined`, empty string | `null` |

**Policy Enforcement**: ✅ Never returns string `"unknown"` — always `null` for indeterminate

---

## 5. Injection Points (File-by-File Plan)

### 5.1 Amazon Service (Priority: HIGH)

**File**: `src/services/AmazonService.rainforest.js`  
**Function**: `normalizeRainforestItem(item)` (Lines 252-291)

**Current Code Structure**:
```javascript
async function normalizeRainforestItem(item) {
  const title = item.title || '';
  const titleHebrew = title ? await translateToHebrew(title) : '';
  const shippingInfo = await detectIsraelShipping(item);
  
  const normalizedProduct = normalizeAmazonProduct(item, {
    titleHebrew,
    deliveryCountry: rainforestConfig.deliveryCountry,
  });

  if (normalizedProduct) {
    normalizedProduct.shipsToIsrael = shippingInfo.shipsToIsrael;
    normalizedProduct.shippingStatus = shippingInfo.shippingStatus;
    normalizedProduct.deliveryPhrase = shippingInfo.deliveryPhrase;
  }

  return normalizedProduct;
}
```

**Injection Point 1** (Line ~260, BEFORE calling utility):
```diff
+ import { normalizeCondition } from '../utils/price.js';

  async function normalizeRainforestItem(item) {
    const title = item.title || '';
    const titleHebrew = title ? await translateToHebrew(title) : '';
    const shippingInfo = await detectIsraelShipping(item);
    
+   // Extract condition from various API locations
+   const rawCondition = 
+     item.condition || 
+     item.buybox_winner?.condition || 
+     item.offers?.[0]?.condition || 
+     null;
+   const condition = normalizeCondition(rawCondition);
    
    const normalizedProduct = normalizeAmazonProduct(item, {
      titleHebrew,
      deliveryCountry: rainforestConfig.deliveryCountry,
+     condition, // Pass to utility
    });
    
    // ... rest unchanged
  }
```

**Injection Point 2** (`src/utils/normalizeProduct.js:38-93`):
```diff
  export function normalizeAmazonProduct(rawItem, options = {}) {
    // ... existing extraction ...
    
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
+     condition: options.condition || null, // NEW: Top-level field
    };
  }
```

### 5.2 eBay Service (Priority: HIGH)

**File**: `src/services/EbayService.official.js`  
**Function**: `normalizeEbayItem(item)` (Lines 405-529)

**Current Code** (Line 424):
```javascript
const condition = item.condition || item.conditionId || null;
// ... but not added to returned DTO
```

**Injection Point** (Lines 500-517, in return statement):
```diff
+ import { normalizeCondition } from '../utils/price.js';

  async function normalizeEbayItem(item) {
    // ... existing field extraction ...
    
-   const condition = item.condition || item.conditionId || null;
+   const rawCondition = item.condition || item.conditionId || null;
+   const condition = normalizeCondition(rawCondition);
    
    // ... price conversion, translation ...
    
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
+     condition, // ✅ NEW: Top-level field
    };
  }
```

**Backward Compatibility** (Optional, for 1 release):
```diff
    return {
      // ... all fields ...
      condition, // ✅ NEW: Top-level
+     metadata: {
+       condition: rawCondition, // ⚠️ DEPRECATED: Keep for backward compat
+       // Note: Remove in next major version
+     },
    };
```

**Injection Point 2** (`src/utils/normalizeProduct.js:104-162`):
```diff
  export function normalizeEbayProduct(rawItem, options = {}) {
    // ... existing extraction ...
    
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
+     condition: rawItem.condition || null, // ✅ NEW: Top-level
      metadata: {
-       condition: rawItem.condition, // ❌ REMOVE or mark deprecated
        seller: rawItem.seller?.username,
        shippingIncluded: rawItem.shippingOptions?.length > 0,
      },
    };
  }
```

### 5.3 Generic Utility (Priority: MEDIUM)

**File**: `src/utils/normalizeProduct.js`  
**Function**: `normalizeGenericProduct(rawItem, source, options)` (Lines 173-226)

**Injection Point** (Line ~203):
```diff
  export function normalizeGenericProduct(rawItem, source, options = {}) {
    // ... existing extraction ...
    
    return {
      url,
      title,
      titleHebrew: options.titleHebrew || title,
      image,
      price,
      currency,
      priceILS,
      id,
      source,
      deliveryCountry: options.deliveryCountry || 'IL',
+     condition: rawItem.condition || null, // NEW: Extract if available
    };
  }
```

### 5.4 Manager Legacy Fallback (Priority: LOW)

**File**: `src/managers/MarketplacesManager.js`  
**Function**: `normalizeProviderItem(item, source)` (Lines 68-143)

**Injection Point** (Lines 88-122, in each case block):
```diff
+ import { normalizeCondition } from '../utils/price.js';

  function normalizeProviderItem(item, source) {
    // Check if already normalized
    if (item.source === source && item.url && item.title) {
      return item; // Pass through (Amazon/eBay pre-normalized)
    }

    // Legacy normalization
-   let url, title, image, price, currency, itemId;
+   let url, title, image, price, currency, itemId, condition;

    switch (source) {
      case 'amazon':
        // ... existing field extraction ...
+       condition = item.condition || null;
        break;

      case 'ebay':
        // ... existing field extraction ...
+       condition = item.condition || null;
        break;
        
      case 'madeinchina':
        // ... existing field extraction ...
+       condition = item.condition || null;
        break;

      default:
        // ... existing field extraction ...
+       condition = item.condition || null;
    }

    // Validate required fields
    if (!url || !title) {
      return null;
    }
    
+   const normalizedCondition = normalizeCondition(condition);

    return {
      url,
      title: String(title).trim() || 'No title',
      image: image || null,
      price: price || null,
      currency: currency || 'USD',
      id: itemId || null,
      source: source,
+     condition: normalizedCondition, // NEW
    };
  }
```

### 5.5 JSDoc Type Definition Update

**File**: `src/utils/normalizeProduct.js`  
**Location**: Lines 13-27 (JSDoc typedef)

**Update**:
```diff
  /**
   * Standard product DTO schema
   * @typedef {Object} NormalizedProduct
   * @property {string} url - Product URL
   * @property {string} title - Product title (English)
   * @property {string} titleHebrew - Product title (Hebrew translation)
   * @property {string|null} image - Product image URL
   * @property {number|null} price - Product price (original currency)
   * @property {string} currency - Price currency code (USD, ILS, etc.)
   * @property {number|null} priceILS - Price converted to ILS
   * @property {string} id - Product ID or ASIN
   * @property {string} source - Marketplace source (amazon, ebay, etc.)
   * @property {string} deliveryCountry - Delivery country code
+  * @property {string|null} condition - Product condition (new, used, refurbished, open-box, for-parts, or null)
   * @property {Object} [metadata] - Additional marketplace-specific data
   */
```

### 5.6 Optional: Zod Schema (Future Enhancement)

**Proposed File**: `src/schemas/product.schema.js` (NEW, not created in this pass)

**Purpose**: Runtime validation (development mode only)

**Proposed Schema**:
```javascript
import { z } from 'zod';

export const ProductDTOSchema = z.object({
  // ... existing fields ...
  condition: z.enum(['new', 'used', 'refurbished', 'open-box', 'for-parts']).nullable().optional(),
});
```

**Note**: NOT part of this implementation pass. Document for future enhancement.

---

## 6. Null/Serialization Policy

### 6.1 Confirmed Policy

**Requirement**: If condition cannot be determined → `condition: null` (never `"unknown"`)

**Current Behavior**: ✅ Services already return `null` for missing/invalid data
- Amazon service (line 54-59): Returns `null` for entire item if required fields missing
- eBay service (line 432-434): Returns `null` for entire item if required fields missing
- Manager (line 180): Filters `null` items via `.filter(item => item !== null)`

**For `condition` Field**:
- ✅ `null` is valid and expected
- ✅ Express.js includes `null` in JSON output (not omitted)
- ✅ Frontend can type as `condition: string | null`

### 6.2 Serialization

**Current**: No serialization middleware. Express.js auto-serializes with `JSON.stringify()`

**Behavior**:
- `condition: null` → included in JSON as `"condition": null`
- `condition: undefined` → omitted from JSON
- `condition: "new"` → included as `"condition": "new"`

**Recommendation**: Use `null` (not `undefined`) for explicit absence

**Unused Utility**: `cleanProduct()` exists (`src/utils/normalizeProduct.js:302`) but NOT used. Strips `null`/`undefined` fields. **Do NOT use** — keep explicit `null` for type safety.

---

## 7. Backward Compatibility & Risks

### 7.1 eBay: Moving `metadata.condition` to Top-Level

**Risk**: Frontend code may rely on `item.metadata.condition`

**Mitigation Strategy** (2-release transition):

**Release 1** (this implementation):
```javascript
{
  condition: "new",        // ✅ NEW: Top-level
  metadata: {
    condition: "new",      // ⚠️ DEPRECATED: Kept for backward compat
    seller: "...",
    shippingIncluded: true
  }
}
```

**Release 2** (future cleanup):
```javascript
{
  condition: "new",        // ✅ PRIMARY
  metadata: {
    // condition removed
    seller: "...",
    shippingIncluded: true
  }
}
```

**Frontend Migration**:
- Release 1: Update frontend to read `item.condition` (with fallback to `item.metadata?.condition`)
- Release 2: Remove fallback, rely only on top-level

### 7.2 Amazon: No Breaking Changes

**Risk**: Low — adding new field is non-breaking

**Validation**:
- ✅ All existing fields unchanged
- ✅ `condition: null` if API doesn't provide → frontend handles gracefully
- ✅ No impact on current filtering/sorting logic

### 7.3 Legacy Providers: Unknown API Support

**Risk**: Medium — APIs may not provide condition field

**Handling**:
1. **Phase 1** (this implementation): Extract if available, default to `null`
2. **Phase 2** (post-release): Test live APIs, document which providers support condition
3. **Phase 3** (future): Consider API documentation requests or alternate sources

**Fallback**: Always `condition: null` for unsupported providers (non-breaking)

### 7.4 Type Safety (Frontend)

**Risk**: Frontend TypeScript may not expect new field

**Mitigation**:
- Update frontend types: `interface Product { condition: string | null; ... }`
- Optional chaining: `item.condition?.toLowerCase()`
- Default rendering: `condition ?? 'Not specified'`

---

## 8. Test Plan (High Level)

### 8.1 Unit Tests to Add

**File**: `tests/utils/normalizeCondition.spec.js` (NEW)

**Test Cases**:
```javascript
describe('normalizeCondition()', () => {
  test('should normalize "New" to "new"', () => {
    expect(normalizeCondition('New')).toBe('new');
    expect(normalizeCondition('Brand New')).toBe('new');
    expect(normalizeCondition('NEW')).toBe('new');
  });

  test('should normalize used variations', () => {
    expect(normalizeCondition('Used')).toBe('used');
    expect(normalizeCondition('Pre-owned')).toBe('used');
    expect(normalizeCondition('Very Good')).toBe('used');
  });

  test('should normalize refurbished', () => {
    expect(normalizeCondition('Manufacturer refurbished')).toBe('refurbished');
    expect(normalizeCondition('Renewed')).toBe('refurbished');
  });

  test('should normalize open-box', () => {
    expect(normalizeCondition('Open Box')).toBe('open-box');
    expect(normalizeCondition('New other')).toBe('open-box');
  });

  test('should normalize for-parts', () => {
    expect(normalizeCondition('For parts')).toBe('for-parts');
    expect(normalizeCondition('Not working')).toBe('for-parts');
  });

  test('should return null for ambiguous/unknown', () => {
    expect(normalizeCondition('Like New')).toBe(null);
    expect(normalizeCondition('Excellent')).toBe(null);
    expect(normalizeCondition('')).toBe(null);
    expect(normalizeCondition(null)).toBe(null);
    expect(normalizeCondition(undefined)).toBe(null);
  });
});
```

**File**: `tests/services/amazon/normalizeRainforestItem.spec.js` (NEW)

**Test Cases**:
```javascript
describe('Amazon normalizeRainforestItem() - condition extraction', () => {
  test('should extract condition from item.condition', async () => {
    const rawItem = {
      title: 'Test Product',
      link: 'https://...',
      asin: 'B001',
      price: { value: 29.99, currency: 'USD' },
      condition: 'New',
    };
    
    const normalized = await normalizeRainforestItem(rawItem);
    expect(normalized.condition).toBe('new');
  });

  test('should fallback to buybox_winner.condition', async () => {
    const rawItem = {
      // ... core fields ...
      buybox_winner: { condition: 'Used - Like New' },
    };
    
    const normalized = await normalizeRainforestItem(rawItem);
    expect(normalized.condition).toBe('used');
  });

  test('should return null if no condition available', async () => {
    const rawItem = {
      // ... core fields, no condition ...
    };
    
    const normalized = await normalizeRainforestItem(rawItem);
    expect(normalized.condition).toBe(null);
  });
});
```

**File**: `tests/services/ebay/normalizeEbayItem.spec.js` (NEW)

**Test Cases**:
```javascript
describe('eBay normalizeEbayItem() - condition promotion', () => {
  test('should promote condition to top-level', async () => {
    const rawItem = {
      itemId: '123',
      title: 'Test',
      itemWebUrl: 'https://...',
      price: { value: '29.99', currency: 'USD' },
      condition: 'New',
    };
    
    const normalized = await normalizeEbayItem(rawItem);
    expect(normalized.condition).toBe('new');
  });

  test('should handle conditionId fallback', async () => {
    const rawItem = {
      // ... core fields ...
      conditionId: '3000', // Used
    };
    
    const normalized = await normalizeEbayItem(rawItem);
    expect(normalized.condition).toBe('used');
  });

  test('should normalize refurbished', async () => {
    const rawItem = {
      // ... core fields ...
      condition: 'Manufacturer refurbished',
    };
    
    const normalized = await normalizeEbayItem(rawItem);
    expect(normalized.condition).toBe('refurbished');
  });
});
```

### 8.2 Integration Tests

**File**: `tests/integration/marketplaces/condition-field.test.js` (NEW)

**Test Cases**:
```javascript
describe('POST /api/marketplaces - condition field', () => {
  test('should return condition for Amazon items', async () => {
    const response = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'Honda',
        model: 'Civic',
        year: 2020,
        userQuery: 'brake pads',
      });

    expect(response.status).toBe(200);
    const amazonItems = response.body.results.amazon;
    
    if (amazonItems.length > 0) {
      expect(amazonItems[0]).toHaveProperty('condition');
      expect(typeof amazonItems[0].condition === 'string' || amazonItems[0].condition === null).toBe(true);
    }
  });

  test('should return condition for eBay items', async () => {
    // Similar test for eBay
  });

  test('should handle null condition gracefully', async () => {
    // Test items without condition field
  });
});
```

### 8.3 Edge Cases to Test

| Case | Expected Behavior |
|------|-------------------|
| Multilingual condition (e.g., "Nouveau" in French) | Return `null` (only English supported) |
| Numeric conditionId (eBay) | Normalize to enum value via mapping |
| Empty string condition | Return `null` |
| Very long condition string | Normalize if matches pattern, else `null` |
| Special characters in condition | Strip and normalize |
| Case variations ("NEW", "NeW") | Normalize to lowercase enum |

---

## 9. Step-by-Step Implementation Plan

### Phase 1: Preparation (Day 1)

**Commit 1**: Enhance condition normalizer
- [ ] File: `src/utils/price.js` (lines 167-179)
- [ ] Add "open-box" and "for-parts" mappings
- [ ] Change unknown value handling: return `null` instead of original string
- [ ] Add debug logging for unknown values
- [ ] Export as named export (already exported line 212)

**Commit 2**: Add unit tests for normalizer
- [ ] File: `tests/utils/normalizeCondition.spec.js` (NEW)
- [ ] Test all 5 enum values + null cases
- [ ] Run: `npm test -- normalizeCondition.spec.js`

### Phase 2: Amazon Implementation (Day 2)

**Commit 3**: Add condition to Amazon service
- [ ] File: `src/services/AmazonService.rainforest.js`
- [ ] Import `normalizeCondition` from `../utils/price.js`
- [ ] Extract condition (line ~260): `item.condition || buybox_winner?.condition || offers?.[0]?.condition || null`
- [ ] Pass to utility: `condition: condition` in options
- [ ] File: `src/utils/normalizeProduct.js`
- [ ] Add `condition: options.condition || null` to returned DTO (line ~79)

**Commit 4**: Add tests for Amazon condition
- [ ] File: `tests/services/amazon/normalizeRainforestItem.spec.js` (NEW)
- [ ] Test primary path (`item.condition`)
- [ ] Test buybox fallback
- [ ] Test null case
- [ ] Run: `npm test -- amazon`

### Phase 3: eBay Implementation (Day 3)

**Commit 5**: Promote eBay condition to top-level
- [ ] File: `src/services/EbayService.official.js`
- [ ] Import `normalizeCondition` from `../utils/price.js`
- [ ] Apply normalizer to extracted condition (line 424)
- [ ] Add `condition` to returned DTO (line ~500)
- [ ] KEEP `metadata.condition` for backward compat (mark with TODO comment)
- [ ] File: `src/utils/normalizeProduct.js`
- [ ] Promote `condition` to top-level in eBay utility (line ~135)
- [ ] Keep `metadata.condition` temporarily

**Commit 6**: Add tests for eBay condition
- [ ] File: `tests/services/ebay/normalizeEbayItem.spec.js` (NEW)
- [ ] Test condition promotion
- [ ] Test conditionId fallback
- [ ] Test normalization (refurbished, etc.)
- [ ] Run: `npm test -- ebay`

### Phase 4: Legacy Providers (Day 4)

**Commit 7**: Add condition to manager fallback
- [ ] File: `src/managers/MarketplacesManager.js`
- [ ] Import `normalizeCondition` (line ~26)
- [ ] Add `condition` variable declaration (line ~85)
- [ ] Extract in each case block (lines ~88-122): `condition = item.condition || null`
- [ ] Normalize before return: `const normalizedCondition = normalizeCondition(condition)`
- [ ] Add to returned DTO (line ~136)

**Commit 8**: Add condition to generic utility
- [ ] File: `src/utils/normalizeProduct.js`
- [ ] Add `condition: rawItem.condition || null` to generic normalizer (line ~203)

### Phase 5: Documentation & Integration Tests (Day 5)

**Commit 9**: Update JSDoc and types
- [ ] File: `src/utils/normalizeProduct.js`
- [ ] Update `@typedef NormalizedProduct` (line ~15)
- [ ] Add `@property {string|null} condition` line

**Commit 10**: Add integration tests
- [ ] File: `tests/integration/marketplaces/condition-field.test.js` (NEW)
- [ ] Test Amazon items have `condition`
- [ ] Test eBay items have `condition`
- [ ] Test null handling
- [ ] Run: `npm test -- integration`

### Phase 6: Validation & Deployment (Day 6)

**Commit 11**: Run full test suite
- [ ] Run: `npm test`
- [ ] Fix any lint errors: `npm run lint:fix`
- [ ] Verify no regressions in existing tests

**Commit 12**: Test live APIs (manual)
- [ ] POST `/api/marketplaces` with real query
- [ ] Verify Amazon items include `condition` (or `null`)
- [ ] Verify eBay items include top-level `condition`
- [ ] Verify other providers handle gracefully

**Commit 13**: Create PR
- [ ] Title: "feat: Add top-level condition field to Product DTO"
- [ ] Body: Link to this analysis document
- [ ] Reviewers: Tag for review

### Rollback Plan

**If regressions detected**:
1. Revert commits in reverse order (13 → 1)
2. Git: `git revert <commit-hash>` for each commit
3. Alternative: `git reset --hard <commit-before-changes>`
4. Re-deploy previous version
5. Document issues for future retry

**Safe Rollback Points**:
- After Commit 2 (normalizer tests only)
- After Commit 4 (Amazon only)
- After Commit 6 (Amazon + eBay)
- Before Commit 13 (all changes tested)

---

## 10. Risks & Mitigations

### Risk 1: Amazon API Doesn't Provide Condition

**Likelihood**: Medium  
**Impact**: Medium (Amazon items would all have `condition: null`)

**Mitigation**:
- Test with live Rainforest API during development
- Check API documentation for condition field paths
- If not available: Accept `null` as valid state (non-breaking)
- Future: Contact Rainforest API support to request field

### Risk 2: Frontend Breaking Changes

**Likelihood**: Low (adding field is non-breaking)  
**Impact**: Low to Medium

**Mitigation**:
- **eBay**: Keep `metadata.condition` for 1 release (backward compat)
- **Frontend**: Update types to include `condition: string | null`
- **Coordination**: Deploy backend first, then frontend update
- **Fallback**: Frontend uses optional chaining: `item.condition ?? 'Not specified'`

### Risk 3: Ambiguous Condition Values

**Likelihood**: Medium (providers use varied terminology)  
**Impact**: Low (handled by normalizer)

**Mitigation**:
- Enhanced `normalizeCondition()` with comprehensive mappings
- Return `null` for ambiguous values (not "unknown" string)
- Log unknown values for monitoring: `logger.debug({ rawCondition }, '...')`
- Iterate based on production logs

### Risk 4: Performance Impact

**Likelihood**: Very Low  
**Impact**: Negligible

**Analysis**:
- Adding single field extraction: ~1-2ms per item
- Normalizer function: O(1) complexity (string operations only)
- No additional API calls required
- Total impact: <10ms per request (50 items max)

**Mitigation**: None needed (performance impact negligible)

### Risk 5: Test Coverage Gaps

**Likelihood**: Medium  
**Impact**: Medium (could miss edge cases)

**Mitigation**:
- Comprehensive unit tests (15+ cases)
- Integration tests per provider
- Manual testing with live APIs
- Monitor production logs for unexpected values

---

## 11. Tests Checklist

### Unit Tests

- [ ] `normalizeCondition()` - "new" variations (3 cases)
- [ ] `normalizeCondition()` - "used" variations (3 cases)
- [ ] `normalizeCondition()` - "refurbished" variations (2 cases)
- [ ] `normalizeCondition()` - "open-box" variations (2 cases)
- [ ] `normalizeCondition()` - "for-parts" variations (2 cases)
- [ ] `normalizeCondition()` - null/undefined/empty (3 cases)
- [ ] `normalizeCondition()` - ambiguous values (2 cases)
- [ ] Amazon service - `item.condition` extraction
- [ ] Amazon service - `buybox_winner.condition` fallback
- [ ] Amazon service - `offers[0].condition` fallback
- [ ] Amazon service - all paths null → `null`
- [ ] eBay service - `item.condition` extraction
- [ ] eBay service - `item.conditionId` fallback
- [ ] eBay service - normalization applied

### Integration Tests

- [ ] POST `/api/marketplaces` - Amazon items have `condition` field
- [ ] POST `/api/marketplaces` - eBay items have `condition` field
- [ ] POST `/api/marketplaces` - condition is string or null (type check)
- [ ] POST `/api/marketplaces` - null condition handled gracefully
- [ ] POST `/api/marketplaces` - other providers don't break

### Manual Tests

- [ ] Live Amazon API - verify condition extraction works
- [ ] Live eBay API - verify condition extraction works
- [ ] Frontend - verify new field renders correctly
- [ ] Frontend - verify null condition displays fallback text

---

## 12. Open Questions

### Q1: Should we filter out items with unknown condition?

**Status**: ❌ No, keep all items

**Rationale**: Filtering by condition is a frontend concern. Backend should return all available items with `condition: null` for unknown cases.

### Q2: Should we support multilingual conditions?

**Status**: ❌ No, English only for now

**Rationale**: All provider APIs return English condition values. Translation to Hebrew (if needed) is a frontend concern.

### Q3: Should we add condition filtering to the API?

**Status**: ⏸️ Out of scope for this implementation

**Future Enhancement**: Add query parameter `?condition=new,used` to filter results. Requires:
- Schema update (add optional `condition` array to request validation)
- Manager filtering logic (after normalization)
- Documentation update

### Q4: What if eBay conditionId doesn't map to our enum?

**Status**: ✅ Resolved

**Solution**: `normalizeCondition()` returns `null` for unmapped values. No "unknown" string.

---

## 13. Success Criteria

**Implementation is considered successful when**:

✅ All 6 DTO creation paths include `condition` field  
✅ Amazon extracts condition from API (or `null` if unavailable)  
✅ eBay promotes condition to top-level (from nested)  
✅ Legacy providers extract condition if available (or `null`)  
✅ `normalizeCondition()` returns only enum values or `null`  
✅ No "unknown" string used anywhere  
✅ All unit tests pass (20+ test cases)  
✅ All integration tests pass  
✅ No regressions in existing tests  
✅ Live API testing confirms field extraction  
✅ Frontend can consume new field without breaking

---

## 14. File Change Summary

| File | Lines Changed | Type | Priority |
|------|---------------|------|----------|
| `src/utils/price.js` | ~10 | Enhancement | HIGH |
| `src/services/AmazonService.rainforest.js` | ~15 | Feature | HIGH |
| `src/services/EbayService.official.js` | ~5 | Feature | HIGH |
| `src/utils/normalizeProduct.js` | ~20 | Feature | HIGH |
| `src/managers/MarketplacesManager.js` | ~15 | Feature | MEDIUM |
| `tests/utils/normalizeCondition.spec.js` | ~100 | Test | HIGH |
| `tests/services/amazon/*.spec.js` | ~60 | Test | HIGH |
| `tests/services/ebay/*.spec.js` | ~60 | Test | HIGH |
| `tests/integration/condition-field.test.js` | ~80 | Test | MEDIUM |

**Total Estimated Changes**: ~365 lines across 9 files

**Estimated Effort**: 5-6 days (including testing and review)

---

## 15. References

- Existing Product DTO mapping analysis: `docs/architecture/product-dto-map.md`
- eBay condition mapping: [eBay Developer Docs - Condition IDs](https://developer.ebay.com/devzone/finding/callref/Enums/conditionIdList.html)
- Zod validation examples: `src/schemas/marketplaces.schema.js`
- Current normalizer utility: `src/utils/price.js:167-179`

---

**End of Analysis Document**

**Next Steps**: Review this document with team → Approve implementation plan → Create feature branch → Execute Phase 1 commits

