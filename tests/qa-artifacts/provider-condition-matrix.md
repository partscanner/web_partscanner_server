# Provider Condition Matrix - Input to Normalized Output

**Test Date**: October 31, 2025  
**Branch**: `feat/condition-dto-field`  
**Tester**: Senior QA Engineer

---

## Amazon (Rainforest API)

### Condition Field Sources (Priority Order)

1. `item.condition`
2. `item.buybox_winner.condition`
3. `item.offers[0].condition`

### Input → Output Mapping

| Provider Input | Normalized Output | Notes |
|----------------|-------------------|-------|
| `"New"` | `"new"` | Standard new item |
| `"Brand New"` | `"new"` | Alternative phrasing |
| `"Used"` | `"used"` | Standard used item |
| `"Used - Like New"` | `"used"` | Condition grade |
| `"Used - Very Good"` | `"used"` | Condition grade |
| `"Used - Good"` | `"used"` | Condition grade |
| `"Used - Acceptable"` | `"used"` | Condition grade |
| `"Refurbished"` | `"refurbished"` | Standard refurbished |
| `"Amazon Renewed"` | `"refurbished"` | Amazon's refurb program |
| `"Manufacturer refurbished"` | `"refurbished"` | Manufacturer refurb |
| `"Seller refurbished"` | `"refurbished"` | Seller refurb |
| `null` / `undefined` | `null` | Missing data |
| `""` | `null` | Empty string |

### DTO Structure

```json
{
  "url": "https://amazon.com/dp/B08N5WRWNW",
  "title": "Product Title",
  "titleHebrew": "כותרת המוצר",
  "image": "https://...",
  "price": 29.99,
  "currency": "USD",
  "priceILS": 104.96,
  "id": "B08N5WRWNW",
  "source": "amazon",
  "deliveryCountry": "IL",
  "condition": "new"
}
```

**Note**: No `metadata` field for Amazon products.

---

## eBay (Browse API)

### Condition Field Sources (Priority Order)

1. `item.condition`
2. `item.conditionId` (numeric ID)

### Input → Output Mapping

| Provider Input | Normalized Output | Metadata Value | Notes |
|----------------|-------------------|----------------|-------|
| `"New"` | `"new"` | `"New"` | Brand new item |
| `"New other (see details)"` | `"open-box"` | `"New other (see details)"` | eBay open box category |
| `"New with defects"` | `null` | `"New with defects"` | Ambiguous - not pure "new" |
| `"Open Box"` | `"open-box"` | `"Open Box"` | Explicitly open box |
| `"Used"` | `"used"` | `"Used"` | Standard used |
| `"Pre-owned"` | `"used"` | `"Pre-owned"` | eBay terminology for used |
| `"Seller refurbished"` | `"refurbished"` | `"Seller refurbished"` | Seller refurb |
| `"Manufacturer refurbished"` | `"refurbished"` | `"Manufacturer refurbished"` | Factory refurb |
| `"For parts or not working"` | `"for-parts"` | `"For parts or not working"` | Parts/not working |
| `null` / `undefined` | `null` | `undefined` | Missing data |

### DTO Structure (with Backward Compatibility)

```json
{
  "url": "https://ebay.com/itm/123456789",
  "title": "Product Title",
  "titleHebrew": "כותרת המוצר",
  "image": "https://...",
  "price": 19.99,
  "currency": "USD",
  "priceILS": 69.96,
  "id": "123456789",
  "source": "ebay",
  "deliveryCountry": "IL",
  "condition": "used",
  "metadata": {
    "condition": "Pre-owned",
    "seller": "testseller",
    "shippingIncluded": true
  }
}
```

**Critical**: 
- Top-level `condition` is **normalized** (`"used"`)
- `metadata.condition` is **raw** from provider (`"Pre-owned"`)
- Both fields present for backward compatibility (1 release cycle)

---

## Generic/Other Providers (MadeInChina, Temu, AliExpress)

### Condition Field Sources

1. `item.condition` (if present)

### Input → Output Mapping

| Provider Input | Normalized Output | Notes |
|----------------|-------------------|-------|
| `"New"` | `"new"` | If provided |
| `"Used"` | `"used"` | If provided |
| `null` / `undefined` | `null` | Most common (no condition data) |

### DTO Structure

```json
{
  "url": "https://provider.com/product",
  "title": "Product Title",
  "titleHebrew": "כותרת המוצר",
  "image": "https://...",
  "price": 39.99,
  "currency": "USD",
  "priceILS": 139.96,
  "id": "PROD123",
  "source": "madeinchina",
  "deliveryCountry": "IL",
  "condition": null
}
```

**Note**: Most third-party providers do not supply condition data, resulting in `null`.

---

## Normalization Rules Summary

### Canonical Outputs (5 values + null)

1. `"new"` - Brand new, unopened items
2. `"used"` - Previously owned, any condition grade
3. `"refurbished"` - Professionally restored/renewed
4. `"open-box"` - New but opened, display models
5. `"for-parts"` - Not working, parts only
6. `null` - Indeterminate or missing data

### Never Emitted

- `"unknown"` ❌
- `"like-new"` ❌
- `"excellent"` ❌
- Any other custom strings ❌

---

## Cross-Provider Consistency Matrix

| Raw Input | Amazon Output | eBay Output | Generic Output |
|-----------|---------------|-------------|----------------|
| `"New"` | `"new"` | `"new"` | `"new"` |
| `"Used"` | `"used"` | `"used"` | `"used"` |
| `"Pre-owned"` | N/A | `"used"` | `"used"` |
| `"Refurbished"` | `"refurbished"` | `"refurbished"` | `"refurbished"` |
| `"Amazon Renewed"` | `"refurbished"` | N/A | N/A |
| `"Open Box"` | `"open-box"` | `"open-box"` | `"open-box"` |
| `"New other"` | N/A | `"open-box"` | N/A |
| `"For parts"` | `"for-parts"` | `"for-parts"` | `"for-parts"` |
| `"Like New"` | `null` | `null` | `null` |
| `null` | `null` | `null` | `null` |

---

**Provider Matrix: COMPLETE** ✓  
**Normalization Consistency: VERIFIED** ✓

