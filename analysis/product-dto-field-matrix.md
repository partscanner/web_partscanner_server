# Product DTO Field Matrix

**Purpose**: Comprehensive field-by-field comparison across all Product DTO creation paths.

**Date**: October 31, 2025  
**Status**: Read-only analysis (no code modifications)

---

## A. DTO Creation Paths Overview

| Path | File | Function | Lines | DTO Type |
|------|------|----------|-------|----------|
| **Path 1** | `src/services/AmazonService.rainforest.js` | `normalizeRainforestItem()` | 252-291 | Extended (11 fields) |
| **Path 2** | `src/services/EbayService.official.js` | `normalizeEbayItem()` | 405-529 | Extended + metadata |
| **Path 3** | `src/utils/normalizeProduct.js` | `normalizeAmazonProduct()` | 38-93 | Basic (10 fields) |
| **Path 4** | `src/utils/normalizeProduct.js` | `normalizeEbayProduct()` | 104-162 | Basic + metadata |
| **Path 5** | `src/utils/normalizeProduct.js` | `normalizeGenericProduct()` | 173-226 | Basic (10 fields) |
| **Path 6** | `src/managers/MarketplacesManager.js` | `normalizeProviderItem()` | 68-143 | Legacy (7 fields) |

---

## B. Complete Field Matrix

| Field | Type | Path 1<br>Amazon Service | Path 2<br>eBay Service | Path 3<br>Amazon Utility | Path 4<br>eBay Utility | Path 5<br>Generic Utility | Path 6<br>Manager Legacy |
|-------|------|--------------------------|------------------------|--------------------------|------------------------|---------------------------|--------------------------|
| **`url`** | `string` | ✅ Required | ✅ Required | ✅ Required | ✅ Required | ✅ Required | ✅ Required |
| **`title`** | `string` | ✅ Required | ✅ Required | ✅ Required | ✅ Required | ✅ Required | ✅ (fallback: "No title") |
| **`titleHebrew`** | `string` | ✅ Translated | ✅ Translated | ✅ From options | ✅ From options | ✅ From options | ❌ **MISSING** |
| **`image`** | `string\|null` | ✅ Optional | ✅ Optional | ✅ Optional | ✅ Optional | ✅ Optional | ✅ Optional |
| **`price`** | `number\|null` | ✅ Number | ✅ Number | ✅ Number | ✅ Number | ✅ Number | ✅ Number |
| **`currency`** | `string` | ✅ From API | ✅ From API | ✅ From API | ✅ From API | ✅ From API | ✅ (default: "USD") |
| **`priceILS`** | `number\|null` | ✅ Converted | ✅ Converted | ✅ Converted | ✅ Converted | ✅ Converted | ❌ **MISSING** |
| **`id`** | `string` | ✅ ASIN | ✅ itemId | ✅ ASIN | ✅ itemId | ✅ From API | ✅ (nullable) |
| **`source`** | `string` | ✅ "amazon" | ✅ "ebay" | ✅ "amazon" | ✅ "ebay" | ✅ Parameter | ✅ Parameter |
| **`deliveryCountry`** | `string` | ✅ From config | ✅ From config | ✅ From options | ✅ From options | ✅ From options | ❌ **MISSING** |
| **`shipsToIsrael`** | `boolean` | ✅ Detected | ✅ false (hard-coded) | ❌ **MISSING** | ❌ **MISSING** | ❌ **MISSING** | ❌ **MISSING** |
| **`shippingStatus`** | `string` | ✅ Translated | ✅ Translated | ❌ **MISSING** | ❌ **MISSING** | ❌ **MISSING** | ❌ **MISSING** |
| **`deliveryPhrase`** | `string\|null` | ✅ Translated | ✅ null (no data) | ❌ **MISSING** | ❌ **MISSING** | ❌ **MISSING** | ❌ **MISSING** |
| **`metadata`** | `object?` | ❌ None | ✅ Object | ❌ None | ✅ Object | ❌ None | ❌ None |
| **`metadata.condition`** | `string\|null` | ❌ N/A | ✅ Extracted | ❌ N/A | ✅ Extracted | ❌ N/A | ❌ N/A |
| **`metadata.seller`** | `string\|null` | ❌ N/A | ✅ Username | ❌ N/A | ✅ Username | ❌ N/A | ❌ N/A |
| **`metadata.shippingIncluded`** | `boolean` | ❌ N/A | ✅ Computed | ❌ N/A | ✅ Computed | ❌ N/A | ❌ N/A |

---

## C. Field Presence Summary

### Core Fields (Required for all paths)
✅ **Present in all paths**:
- `url`
- `title`
- `image`
- `price`
- `currency`
- `id`
- `source`

### Localization Fields
❌ **Missing in manager legacy path**:
- `titleHebrew` (missing in Path 6)
- `priceILS` (missing in Path 6)
- `deliveryCountry` (missing in Path 6)

### Shipping Fields (Phase 6B+)
✅ **Only in service layer**:
- `shipsToIsrael` (Path 1, Path 2 only)
- `shippingStatus` (Path 1, Path 2 only)
- `deliveryPhrase` (Path 1, Path 2 only)

❌ **Missing in utility + manager**:
- Paths 3, 4, 5, 6 do NOT include shipping fields

### Metadata Fields
✅ **Only in eBay paths**:
- `metadata.condition` (Path 2, Path 4)
- `metadata.seller` (Path 2, Path 4)
- `metadata.shippingIncluded` (Path 2, Path 4)

❌ **Missing for Amazon**:
- No metadata object

---

## D. Condition Field Analysis

### Current State: `condition` Field

| Path | Location | Source | Value | Type |
|------|----------|--------|-------|------|
| **Amazon Service** | ❌ Not extracted | `item.condition` (if exists in API) | N/A | N/A |
| **eBay Service** | ✅ `metadata.condition` | `item.condition \|\| item.conditionId` | "new", "used", etc. | `string\|null` |
| **Amazon Utility** | ❌ Not extracted | N/A | N/A | N/A |
| **eBay Utility** | ✅ `metadata.condition` | `rawItem.condition` | "new", "used", etc. | `string\|null` |
| **Generic Utility** | ❌ Not extracted | N/A | N/A | N/A |
| **Manager Legacy** | ❌ Not extracted | N/A | N/A | N/A |

**Key Finding**: `condition` exists ONLY in eBay metadata, buried in nested object. Not top-level. Not in Amazon at all.

---

## E. Field Drift Details

### 1. Shipping Fields Drift

**Amazon Service vs Utility**:
```diff
  // Amazon Service (Extended DTO)
  {
    ...basicFields,
+   shipsToIsrael: boolean,
+   shippingStatus: string,
+   deliveryPhrase: string|null
  }

  // Amazon Utility (Basic DTO)
  {
    ...basicFields,
-   // Missing shipping fields
  }
```

**Impact**: Utility cannot be used standalone for Amazon (missing 3 fields).

### 2. Metadata Drift

**eBay Service vs Amazon Service**:
```diff
  // eBay Service
  {
    ...coreFields,
+   metadata: {
+     condition: string|null,
+     seller: string|null,
+     shippingIncluded: boolean
+   }
  }

  // Amazon Service
  {
    ...coreFields,
-   // No metadata object
  }
```

**Impact**: Frontend must handle optional metadata. Cannot assume `item.metadata` exists.

### 3. Legacy Manager Drift

**Manager Legacy vs Service DTOs**:
```diff
  // Service DTOs (Amazon/eBay)
  {
    url, title, titleHebrew, image, price, currency, priceILS,
    id, source, deliveryCountry, shipsToIsrael, shippingStatus,
    deliveryPhrase
  }

  // Manager Legacy DTO
  {
    url, title, image, price, currency, id, source
-   // Missing: titleHebrew, priceILS, deliveryCountry
-   // Missing: All shipping fields
  }
```

**Impact**: Other providers (MadeInChina, Temu, AliExpress) return inferior DTOs. Frontend must handle missing fields.

---

## F. Type Consistency

### ✅ Correct Types (All Paths)

| Field | Correct Type | All Paths Consistent? |
|-------|--------------|----------------------|
| `url` | `string` | ✅ Yes |
| `title` | `string` | ✅ Yes |
| `price` | `number\|null` | ✅ Yes (NOT string) |
| `priceILS` | `number\|null` | ✅ Yes (where present) |
| `currency` | `string` | ✅ Yes |
| `shipsToIsrael` | `boolean` | ✅ Yes (where present) |

**Note**: eBay service explicitly enforces number types with `parseFloat()` and warnings (lines 419-430, 453).

---

## G. Field Sources (Provider API → DTO)

### Amazon (Rainforest API)

| DTO Field | API Field | Transform | File | Lines |
|-----------|-----------|-----------|------|-------|
| `url` | `item.link` | Direct | Amazon Service | 267 |
| `title` | `item.title` | Direct | Amazon Utility | 46 |
| `titleHebrew` | `item.title` | `translateToHebrew()` | Amazon Service | 260 |
| `image` | `item.image` | Direct | Amazon Utility | 47 |
| `price` | `item.price.value` | Direct | Amazon Utility | 48 |
| `currency` | `item.price.currency` | Direct | Amazon Utility | 49 |
| `priceILS` | `item.price.value` | `convertCurrency()` | Amazon Utility | 63-68 |
| `id` | `item.asin` | Direct | Amazon Utility | 50 |
| `source` | (constant) | `'amazon'` | Amazon Utility | 80 |
| `deliveryCountry` | (config) | `rainforestConfig.deliveryCountry` | Amazon Utility | 81 |
| `shipsToIsrael` | `item.delivery.*` | `detectIsraelShipping()` | Amazon Service | 264, 274 |
| `shippingStatus` | `item.delivery.*` | Parse + translate | Amazon Service | 275 |
| `deliveryPhrase` | `item.delivery.*` | Parse + translate | Amazon Service | 276 |
| **`condition`** | ❓ `item.condition`? | **NOT EXTRACTED** | N/A | N/A |

**Missing**: `condition` field not extracted from Rainforest API (if available).

### eBay (Browse API)

| DTO Field | API Field | Transform | File | Lines |
|-----------|-----------|-----------|------|-------|
| `url` | `item.itemAffiliateWebUrl` / `item.itemWebUrl` | Prefer affiliate | eBay Service | 416 |
| `title` | `item.title` | Direct | eBay Service | 413 |
| `titleHebrew` | `item.title` | `translateToHebrew()` | eBay Service | 437 |
| `image` | `item.image.imageUrl` / `item.thumbnailImages[0].imageUrl` | First available | eBay Service | 417 |
| `price` | `item.price.value` / `item.currentBidPrice.value` | Parse to number | eBay Service | 420-421 |
| `currency` | `item.price.currency` | Direct | eBay Service | 423 |
| `priceILS` | `item.price.value` | `convertCurrency()` | eBay Service | 440-446 |
| `id` | `item.itemId` / `item.legacyItemId` | First available | eBay Service | 412 |
| `source` | (constant) | `'ebay'` | eBay Service | 509 |
| `deliveryCountry` | (config) | `ebayConfig.deliveryCountry` | eBay Service | 511 |
| `shipsToIsrael` | (hard-coded) | `false` | eBay Service | 514 |
| `shippingStatus` | `item.shippingOptions[0].*` | Build + convert + translate | eBay Service | 463-495 |
| `deliveryPhrase` | (N/A) | `null` | eBay Service | 517 |
| **`condition`** | `item.condition` / `item.conditionId` | **Stored in `metadata.condition`** | eBay Service | 424 |

**Critical**: `condition` extracted but stored in `metadata.condition`, NOT top-level.

---

## H. Gaps and Recommendations

### Gap 1: `condition` Field Missing from Amazon

**Current**:
- ❌ Amazon service does NOT extract `condition`
- ❌ Amazon utility does NOT have `condition` field

**Expected API Field**:
- Rainforest API may provide `item.condition` (needs verification)
- If not available at item level, may be in `item.buybox_winner.condition` or `item.offers[].condition`

**Recommendation**:
```javascript
// In normalizeRainforestItem() or normalizeAmazonProduct()
const condition = item.condition || item.buybox_winner?.condition || null;
```

### Gap 2: `condition` Nested in eBay Metadata

**Current**:
- ✅ eBay extracts `condition` (line 424)
- ❌ Stored in `metadata.condition` (nested)

**Recommendation**:
```diff
  return {
    ...coreFields,
+   condition: item.condition || item.conditionId || null,
-   metadata: {
-     condition: item.condition,
-     ...
-   }
  };
```

### Gap 3: Shipping Fields Missing from Utility Module

**Current**:
- Utility normalizers (Path 3, 4, 5) lack shipping fields
- Services must manually augment after calling utility

**Recommendation**:
- Add optional `shippingInfo` parameter to utility normalizers
- OR deprecate utility normalizers, use only service normalizers

### Gap 4: Legacy Manager Normalizer

**Current**:
- Manager normalizer missing 6+ fields
- Used by MadeInChina, Temu, AliExpress

**Recommendation**:
- Migrate all providers to use utility normalizers
- Remove manager normalizer entirely

---

## I. Summary Statistics

### Field Coverage by Path

| Path | Total Fields | Core Fields | Localization Fields | Shipping Fields | Metadata Fields | **Has `condition`?** |
|------|--------------|-------------|---------------------|-----------------|-----------------|---------------------|
| Amazon Service | 11 | 7 | 3 | 3 | 0 | ❌ No |
| eBay Service | 11+ | 7 | 3 | 3 | 3 | ✅ Yes (nested) |
| Amazon Utility | 10 | 7 | 3 | 0 | 0 | ❌ No |
| eBay Utility | 10+ | 7 | 3 | 0 | 3 | ✅ Yes (nested) |
| Generic Utility | 10 | 7 | 3 | 0 | 0 | ❌ No |
| Manager Legacy | 7 | 7 | 0 | 0 | 0 | ❌ No |

### Field Completeness (%)

- **Amazon Service**: 11/14 fields (78%) — missing `condition` + metadata
- **eBay Service**: 14/14 fields (100%) — has everything (but `condition` nested)
- **Utility Modules**: 10/14 fields (71%) — missing shipping fields
- **Manager Legacy**: 7/14 fields (50%) — missing localization + shipping

---

## J. Condition Field Implementation Checklist

To add top-level `condition` field across all paths:

### Required Changes

- [ ] **Amazon Service** (`src/services/AmazonService.rainforest.js`):
  - [ ] Extract `item.condition` in `normalizeRainforestItem()` (line ~260)
  - [ ] Add to DTO: `condition: item.condition || null`
  - [ ] Normalize using `normalizeCondition()` from `utils/price.js`

- [ ] **eBay Service** (`src/services/EbayService.official.js`):
  - [ ] Promote `metadata.condition` to top-level in `normalizeEbayItem()` (line ~500)
  - [ ] Change: `condition: item.condition || item.conditionId || null` (already extracted line 424)

- [ ] **Amazon Utility** (`src/utils/normalizeProduct.js`):
  - [ ] Add `condition` parameter to `normalizeAmazonProduct()` (line ~38)
  - [ ] Add to DTO: `condition: options.condition || null`

- [ ] **eBay Utility** (`src/utils/normalizeProduct.js`):
  - [ ] Promote `metadata.condition` to top-level in `normalizeEbayProduct()` (line ~135)

- [ ] **Generic Utility** (`src/utils/normalizeProduct.js`):
  - [ ] Add `condition: rawItem.condition || null` in `normalizeGenericProduct()` (line ~203)

- [ ] **Manager Legacy** (`src/managers/MarketplacesManager.js`):
  - [ ] Add `condition: item.condition || null` in switch/case (lines ~88-122)

### Optional Enhancements

- [ ] Create Zod schema for ProductDTO with `condition` field
- [ ] Add unit tests for condition extraction
- [ ] Document condition values ("new", "used", "refurbished", "open-box", "for-parts")
- [ ] Frontend filter UI for condition

---

**End of Field Matrix**


