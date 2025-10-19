# Phase 2: Analysis & Design - Delivery i18n (Hebrew + ILS)

**Generated:** 2025-10-18T15:30:00Z  
**Commit SHA:** `f8d2dcc5173b0d8ee32f655805f1de8ffe72f77f`  
**Branch:** `feat/ebay-epn-tracking`  
**Purpose:** Implementation-ready design specification for Phase 3

---

## Executive Summary

Phase 3 will implement Hebrew translation and ILS price conversion for `deliveryPhrase` and `shippingStatus` fields in both Amazon (Rainforest) and eBay (Browse) services. This is a **string-content-only modification** with zero DTO structure changes. Implementation reuses existing `translateToHebrew()` and `convertCurrency()` utilities, adds new `deliveryTextPrice.js` utility for price detection, and maintains complete backward compatibility with graceful error handling.

---

## 1. Codebase Discovery

### **Title Translation (Existing Pattern)**

**Amazon:** `src/services/AmazonService.rainforest.js`  
- Function: `normalizeRainforestItem()` (async, Lines 202-240)
- Translation: Line 210 - `const titleHebrew = title ? await translateToHebrew(title) : '';`

**eBay:** `src/services/EbayService.official.js`  
- Function: `normalizeEbayItem()` (async, Lines 404-491)
- Translation: Line 436 - `const titleHebrew = await translateToHebrew(title);`

### **Delivery Field Producers**

**Amazon:** Function `detectIsraelShipping(item)` (Lines 133-192, NOT async currently)
- Line 160: Sets `deliveryPhrase` from `item.delivery.tagline || item.delivery.text || item.availability.raw`
- Lines 165, 178: Sets `shippingStatus` to English constants
- Called from: `normalizeRainforestItem()` Line 213 (sync call, needs await after async conversion)

**eBay:** Function `normalizeEbayItem()` (Lines 404-491)
- Line 461: Constructs `shippingStatus` with embedded $ price
- Line 462: Sets `deliveryPhrase = null`

### **Translation Utility**

**File:** `src/utils/translation.js`  
- `translateToHebrew(text)` (Lines 136-179)
- Google Translate v2 with graceful fallback

### **Currency Helpers**

**File:** `src/utils/currency.js`  
- `convertCurrency(value, from, to)` (Lines 31-61)
- `formatCurrency(value, currency)` (Lines 98-114)
- Format: `₪44.17` (symbol prefix, 2 decimals)

---

## 2. Responsibilities & Separation of Concerns

**Services/Normalizers:** Transform API data, translate strings, convert prices  
**Utilities:** Price detection, replacement, translation, currency  
**Controllers/Managers:** No changes  
**DTO:** No structure changes

**Frontend Compatibility:** Preserved (same structure, names, types)

---

## 3. Design Decisions

### **Convert Prices FIRST → Then Translate**
Sequence: `"$12.99"` → `"₪44.17"` → Hebrew translation  
Rationale: Number stability, symbol clarity, formatting control

### **Conversion Scope**
Convert: Prices with currency symbols/codes  
Never: Dates (`Oct 22`), durations (`3-5 days`), quantities (`2-pack`)

**eBay:** Only `shippingStatus` (deliveryPhrase always null)  
**Amazon:** Both fields when non-null

---

## 4. Insertion Points

### **Amazon Service**

**File:** `src/services/AmazonService.rainforest.js`  
**Function:** `detectIsraelShipping(item)` (Lines 133-192)

**Critical Change:** Must become `async function` (Line 133)

**Insertion:** Lines ~182-191 (before `return result;` Line 192)

**Operations:**
```
Current:
1. Extract & set fields → Return

After:
1. Extract & set fields (unchanged)
2. Convert prices to ILS
3. Translate to Hebrew
4. Return
```

**Call Site Impact:** Line 213 changes from `detectIsraelShipping(item)` to `await detectIsraelShipping(item)`

### **eBay Service**

**File:** `src/services/EbayService.official.js`  
**Function:** `normalizeEbayItem()` (already async)

**Insertion:** Lines ~461-480 (replace inline construction)

**Operations:**
```
Current:
1. Inline construct → Add to DTO

After:
1. Construct (English)
2. Convert prices
3. Translate
4. Add to DTO
```

**No async change needed**

---

## 5. New Utility Specification

**File:** `src/utils/deliveryTextPrice.js` (NEW)

### **detectMonetaryAmount(text)**
Returns: `{amount, currency, start, end, originalText} | null`

**Rules:**
- Require currency symbol ($, £, €, ₪) OR code (USD, ILS) adjacent to number
- Exclude: Month names, date formats, "days/weeks", "pack/items"
- Prefer: Delivery keywords nearby (shipping, delivery, import, fee)

### **replaceMonetaryAmountWithILS(text, convertFn)**
Returns: Modified string

**Logic:**
- Detect monetary amounts
- Skip if already ILS
- Convert using `convertFn(amount, currency, 'ILS')`
- Format with `formatCurrency(value, 'ILS')`
- Replace original substring
- Return modified text

**Error Handling:** Return original text on failure

---

## 6. Error Handling & Resilience

**Translation Failure:** Keep English, log warning  
**Conversion Failure:** Keep $ prices, log warning  
**Never Throw:** Graceful degradation always

**Pattern:**
```
try { translate/convert } 
catch (error) { logger.warn(); keep original }
```

---

## 7. Performance Considerations

**Translation Calls:**
- Amazon: +2 calls per item (deliveryPhrase + shippingStatus)
- eBay: +1 call per item (shippingStatus only)

**Strategy:** Per-field calls (mirrors title)  
**Future:** Batch optimization if needed  
**Price Conversion:** Negligible (local)

---

## 8. Testing Plan

### **Unit Tests**
- `tests/unit/utils/deliveryTextPrice.test.js` - Price detection & replacement
- `tests/amazon/delivery-translation.test.js` - Amazon field translation
- `tests/ebay/delivery-translation.test.js` - eBay field translation

### **Service Tests**
- Verify Hebrew output with ILS prices
- Verify date preservation
- Verify graceful error handling

### **Integration**
- Smoke tests for Hebrew content
- Check existing tests for English string assertions

### **Mocking**
- Mock `translateToHebrew` → returns `[HE]text`
- Mock `convertCurrency` → fixed rate
- Mock `formatCurrency` → `₪xx.xx`

---

## 9. Acceptance Criteria

**Criterion 1:** If `deliveryPhrase` contains `$12.99`, output must have `₪xx.xx` and be in Hebrew

**Criterion 2:** Dates like "Oct 22" must NOT be converted to prices

**Criterion 3:** eBay `deliveryPhrase` remains null when API doesn't provide

**Criterion 4:** Translation failure → English text preserved (no crash)

**Criterion 5:** No DTO structure changes

**Criterion 6:** Controllers/managers unchanged

---

## 10. Risk & Rollback

**Risks:**
- Date misdetection (mitigated by exclusion patterns)
- Translation API limits (graceful fallback)
- Performance degradation (acceptable ~1-2s)

**Rollback:**
- Option 1: Revert commit
- Option 2: Env toggle `TRANSLATE_DELIVERY_FIELDS=false`

**Observability:** Debug logs when `MARKET_DEBUG=true`

---

## 11. Implementation Checklist (Phase 3)

1. Create `src/utils/deliveryTextPrice.js` with tests
2. Modify Amazon: Make `detectIsraelShipping()` async, add conversion + translation
3. Update Amazon call site: Add `await`
4. Modify eBay: Add conversion + translation to `shippingStatus` construction
5. Create comprehensive tests
6. Run full test suite
7. Manual verification
8. Create implementation report

**Estimated Time:** 2.5 hours

---

## Conclusion

**Ready for Phase 3 Implementation**

This design preserves architecture boundaries, reuses existing utilities, maintains DTO compatibility, and provides graceful error handling. All insertion points identified with precise file/function/line references. No code modified in Phase 2—documentation only.

---

**Document Status:** ✅ Complete and ready for Phase 3 implementation

