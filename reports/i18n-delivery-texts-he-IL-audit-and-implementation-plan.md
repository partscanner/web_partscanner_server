# I18N Delivery Texts (Hebrew + ILS) - Audit & Implementation Plan

**Generated:** 2025-10-18T15:20:00Z  
**Commit SHA:** `ea1785759d961ea8aa1cd6987239fdf56198cb6b`  
**Purpose:** Plan translation of delivery-related texts to Hebrew and conversion of embedded costs to ILS

---

## 1. Current Flow Inventory

### **Title Translation (Existing Pattern to Reuse)**

#### **Amazon (Rainforest API)**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `normalizeRainforestItem(item)`  
**Lines:** 193-231 (specifically Lines 199-201)

**Current Implementation:**
```javascript
// Line 199-201
const title = item.title || '';
const titleHebrew = title ? await translateToHebrew(title) : '';
```

**Translation Utility:**
📄 **File:** `src/utils/translation.js`  
**Function:** `translateToHebrew(text)` (Lines 136-179)

**Pattern:**
- Graceful fallback on failure (returns original text)
- Uses Google Translate v2 API
- Handles both inline credentials and file path
- Comprehensive error logging without exposing sensitive data

#### **eBay (Browse API)**
📄 **File:** `src/services/EbayService.official.js`  
**Function:** `normalizeEbayItem(item)`  
**Lines:** 404-443 (specifically Line 404)

**Current Implementation:**
```javascript
// Line 434
const titleHebrew = await translateToHebrew(title);
```

**Translation Function:** Embedded in service (Lines 72-124)
- Same Google Translate API pattern
- Graceful fallback to original text
- Credentials checking before translation attempt

### **Delivery Field Population (Where to Add Translation)**

#### **Amazon (Rainforest API)**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `detectIsraelShipping(item)`  
**Lines:** 124-183

**Current Field Population:**
```javascript
// Line 135-139: Initialize result
const result = {
  shipsToIsrael: false,
  shippingStatus: 'Unknown or not available',  // ⚠️ English text
  deliveryPhrase: null,
};

// Line 160: Extract delivery phrase from API
result.deliveryPhrase = deliveryTagline || deliveryText || availabilityRaw || null;

// Line 165: Set status on Israel match
result.shippingStatus = 'Ships to Israel';  // ⚠️ English text

// Line 178: Set status on no Israel match
result.shippingStatus = 'Delivery available (Israel not mentioned)';  // ⚠️ English text
```

**Source Data Fields:**
- `item.delivery.tagline` → Most common source for `deliveryPhrase`
- `item.delivery.text` → Alternative delivery info
- `item.availability.raw` → Fallback availability text
- Examples from API: `"FREE delivery Wed, Oct 22"`, `"Delivery Oct 20 - 22"`

**Usage in Normalizer:**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 222-226

```javascript
// Added to normalized product after normalizeAmazonProduct()
if (normalizedProduct) {
  normalizedProduct.shipsToIsrael = shippingInfo.shipsToIsrael;
  normalizedProduct.shippingStatus = shippingInfo.shippingStatus;  // ⚠️ TO TRANSLATE
  normalizedProduct.deliveryPhrase = shippingInfo.deliveryPhrase;  // ⚠️ TO TRANSLATE
}
```

#### **eBay (Browse API)**
📄 **File:** `src/services/EbayService.official.js`  
**Function:** `normalizeEbayItem(item)`  
**Lines:** 459-462

**Current Field Population:**
```javascript
// Line 459-462: Conservative defaults
const shipsToIsrael = false;
const shippingStatus = freeShipping ? 'Free shipping available' : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');  // ⚠️ English with embedded $
const deliveryPhrase = null;  // eBay doesn't provide delivery estimates like Amazon
```

**Source Data:** eBay Browse API `shippingOptions` array (Line 447)
- `shippingOptions[0].shippingCost.value` → Numeric cost
- `shippingOptions[0].shippingCostType` → 'FREE' or 'FIXED'
- eBay doesn't provide delivery date estimates in Search responses

### **Field Name Consistency Verification** ✅

**Both services use:**
- `deliveryPhrase` - Delivery timeline/message from API
- `shippingStatus` - Human-readable shipping availability status

**Alignment:** ✅ **PERFECT** - Field names are already consistent across marketplaces

---

## 2. Architecture Placement

### **✅ No DTO Changes Required**

**Current DTO Structure** (shared by Amazon and eBay):
```javascript
{
  url: string,
  title: string,
  titleHebrew: string,
  image: string|null,
  price: number|null,
  currency: string,
  priceILS: number|null,
  id: string,
  source: string,
  deliveryCountry: string,
  shipsToIsrael: boolean,
  shippingStatus: string,      // ⚠️ Content will change (English → Hebrew + ILS)
  deliveryPhrase: string|null   // ⚠️ Content will change (English → Hebrew + ILS)
}
```

**Confirmation:**
- ✅ No new fields needed
- ✅ No type changes
- ✅ Only string content modification (English → Hebrew with ILS prices)
- ✅ Frontend expects same structure

### **Service/Normalizer Layer Responsibility**

**Correct Layer:** ✅ **Service/Normalizer Functions**

**Why:**
- Services already perform title translation at this layer
- Normalizers transform third-party data → canonical DTO
- Controllers/Managers should remain agnostic to translation logic
- Follows existing architecture pattern

**Do NOT place in:**
- ❌ Controllers (orchestration only, no data transformation)
- ❌ Managers (aggregation only, no field-level mutations)
- ❌ Utilities called by controllers (breaks separation of concerns)

### **Error Handling Convention** (Reuse Existing Pattern)

📄 **Reference:** `src/utils/translation.js` (Lines 136-179)

**Pattern:**
```javascript
try {
  // Attempt translation
  const translated = await translateToHebrew(text);
  return translated.trim();
} catch (error) {
  logger.warn({ error: error.message }, 'translation:failed:using-original');
  return text;  // Fallback to original on failure
}
```

**Apply to delivery fields:**
- Try translation
- On failure → keep original English text
- Log warning (no sensitive data)
- Never throw/crash

---

## 3. Translation Strategy

### **Reuse Existing Google Translate Integration**

📄 **Utility:** `src/utils/translation.js`  
**Function:** `translateToHebrew(text)` (Lines 136-179)

**Signature:**
```javascript
/**
 * Translate text to Hebrew using Google Translate
 * @param {string} text - Text to translate
 * @returns {Promise<string>} Hebrew translation or original text on failure
 */
export async function translateToHebrew(text)
```

**Features:**
- ✅ Google Translate v2 API integration
- ✅ Graceful fallback to original text
- ✅ Credentials checking (inline JSON or file path)
- ✅ Error logging without sensitive data exposure
- ✅ Returns trimmed result

### **Application to Delivery Fields**

**For Amazon** (`normalizeRainforestItem`):
```javascript
// After detectIsraelShipping() returns shippingInfo (Line 204)
// Translate delivery texts before adding to DTO

if (shippingInfo.deliveryPhrase) {
  shippingInfo.deliveryPhrase = await translateToHebrew(shippingInfo.deliveryPhrase);
}

if (shippingInfo.shippingStatus) {
  shippingInfo.shippingStatus = await translateToHebrew(shippingInfo.shippingStatus);
}
```

**For eBay** (`normalizeEbayItem`):
```javascript
// After constructing shippingStatus (Line 461)
// Translate before adding to DTO

const shippingStatusEnglish = freeShipping ? 'Free shipping available' : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');
const shippingStatus = await translateToHebrew(shippingStatusEnglish);

// deliveryPhrase is null for eBay, no translation needed
```

### **Language Detection (Skip if Already Hebrew)**

📄 **Utility:** `src/utils/translation.js`  
**Function:** `detectLanguage(text)` (Lines 36-58)

**Hebrew Detection:**
```javascript
// Hebrew Unicode range: \u0590-\u05FF
if (/[\u0590-\u05FF]/.test(text)) {
  return 'he';
}
```

**Optimization (Optional):**
```javascript
// Before translating, check if already Hebrew
const lang = detectLanguage(deliveryPhrase);
if (lang === 'he') {
  // Skip translation, already in Hebrew
} else {
  deliveryPhrase = await translateToHebrew(deliveryPhrase);
}
```

**Recommendation:** Skip this optimization initially (Google Translate handles it gracefully)

### **Test Mocking Pattern**

**Current Pattern** (for title translation in tests):
- Mock `translateToHebrew` to return a predictable string
- Or use actual Google Translate API in integration tests
- Mock credentials for unit tests

**Apply same pattern** to delivery field translation tests.

---

## 4. Price Detection & ILS Conversion

### **New Utility Proposal**

📄 **New File:** `src/utils/deliveryTextPrice.js`

### **Function Signatures (Proposed)**

#### **detectMonetaryAmount(text)**
```javascript
/**
 * Detect monetary amounts in delivery/shipping text
 * 
 * @param {string} text - Text to analyze (e.g., "FREE delivery $12.99")
 * @returns {Object|null} Detected amount or null
 * 
 * Return format:
 * {
 *   amount: number,      // Numeric value (12.99)
 *   currency: string,    // Currency code ('USD', 'EUR', etc.)
 *   start: number,       // Start index in original text
 *   end: number,         // End index in original text
 *   originalText: string // Original matched text ("$12.99")
 * }
 */
export function detectMonetaryAmount(text)
```

**Detection Rules:**
1. **Require Currency Indicator:**
   - Symbols: `$`, `£`, `€`, `₪`, `¥`
   - Codes: `USD`, `EUR`, `GBP`, `ILS`, `JPY` (case-insensitive)
   - Near number (max 2 chars distance)

2. **Number Format:**
   - Decimal: `12.99`, `12,99` (European)
   - Integer: `12`
   - Thousands: `1,234.99`, `1.234,99`

3. **Context Keywords (Optional Validation):**
   - Nearby words: "shipping", "delivery", "import", "fees", "cost", "free"
   - Increases confidence it's a price, not a date

4. **Exclude Date Patterns:**
   - Month names: "Jan", "Feb", "Oct", etc.
   - Date formats: `10/22`, `22/10`, `2024-10-22`
   - Ordinals: `22nd`, `1st`
   - Weekdays: "Mon", "Tue", "Wed"

5. **Exclude Duration/Quantity Patterns:**
   - "3–5 days", "2-3 weeks"
   - "2-pack", "5 items"
   - Require currency proximity

**Regex Pattern (Proposed):**
```javascript
// Currency symbol or code followed/preceded by number
const moneyPattern = /(?:[$£€₪¥]\s*)?(\d{1,3}(?:[,\.]\d{3})*(?:[,\.]\d{2})?)\s*(?:USD|EUR|GBP|ILS|JPY)?/gi;

// Date exclusion patterns
const datePatterns = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{1,2}\/\d{1,2}|\d{4}-\d{2}-\d{2})\b/i;

// Duration/quantity exclusion
const durationPatterns = /\d+\s*(?:days?|weeks?|months?|pack|items?|pcs?)/i;
```

#### **replaceMonetaryAmountWithILS(text, convertFn)**
```javascript
/**
 * Replace detected monetary amounts with ILS equivalent
 * 
 * @param {string} text - Text containing prices
 * @param {Function} convertFn - Currency conversion function (from utils/currency.js)
 * @returns {string} Text with prices converted to ILS
 * 
 * Example:
 * Input:  "FREE delivery $12.99 by Oct 22"
 * Output: "FREE delivery ₪44.17 by Oct 22"
 */
export function replaceMonetaryAmountWithILS(text, convertFn)
```

**Implementation Logic:**
1. Detect all monetary amounts in text
2. For each detection:
   - Skip if already ILS (has ₪ or ILS marker)
   - Convert value using `convertFn(amount, detectedCurrency, 'ILS')`
   - Format as `₪{value}` (matching existing codebase convention)
   - Replace original text substring
3. Return modified text

**Currency Formatting:**
📄 **Existing Utility:** `src/utils/currency.js`  
**Function:** `formatCurrency(value, currency)` (Lines 98-114)

**Current Convention:** `₪340.00` (symbol prefix, 2 decimals)

**Example:**
```javascript
formatCurrency(44.17, 'ILS')  // Returns: "₪44.17"
```

### **Delivery Field Population (Current State)**

#### **Amazon - deliveryPhrase**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `detectIsraelShipping(item)`  
**Line:** 160

**Source:**
```javascript
result.deliveryPhrase = deliveryTagline || deliveryText || availabilityRaw || null;
```

**Example Values:**
- `"FREE delivery Wed, Oct 22"`
- `"Delivery Oct 20 - 22"`
- `"$2.99 delivery Fri, Oct 24"`
- `"FREE delivery Tue, Oct 21 on $35 of items shipped by Amazon"`

**Embedded Prices:** ✅ Yes - `$2.99`, `$35` need conversion

#### **Amazon - shippingStatus**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 165, 178

**Current Values:**
```javascript
// Line 165
result.shippingStatus = 'Ships to Israel';  // ⚠️ English, no embedded price

// Line 178
result.shippingStatus = 'Delivery available (Israel not mentioned)';  // ⚠️ English, no embedded price
```

**Embedded Prices:** ❌ No - Simple status messages

#### **eBay - deliveryPhrase**
📄 **File:** `src/services/EbayService.official.js`  
**Line:** 462

**Current Value:**
```javascript
const deliveryPhrase = null;  // eBay doesn't provide delivery estimates like Amazon
```

**Embedded Prices:** N/A (always null)

#### **eBay - shippingStatus**
📄 **File:** `src/services/EbayService.official.js`  
**Line:** 461

**Current Construction:**
```javascript
const shippingStatus = freeShipping ? 'Free shipping available' : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');
```

**Example Values:**
- `"Free shipping available"` (no embedded price)
- `"Shipping: $23.33"` (⚠️ embedded price, needs ILS conversion)
- `"Shipping cost unknown"` (no embedded price)

**Embedded Prices:** ✅ Yes - `$23.33` format needs conversion

---

## 2. Architecture Placement

### **✅ Confirmed: No DTO Changes**

**Strategy:** Translate and convert **string content only**

**Fields Affected:**
- `deliveryPhrase` - Content changes from English to Hebrew (with ILS prices)
- `shippingStatus` - Content changes from English to Hebrew (with ILS prices)

**Fields Unchanged:**
- Type remains `string` or `string|null`
- Field names unchanged
- DTO structure preserved
- Frontend code requires no changes

### **Correct Implementation Layer: Service/Normalizer**

#### **Amazon Implementation Point**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `detectIsraelShipping(item)`  
**Lines:** 160-183 (after field population, before return)

**Proposed Flow:**
```
1. Extract delivery texts from Rainforest API (Lines 146-160) ✅ Current
2. Set deliveryPhrase and shippingStatus (English) (Lines 160-178) ✅ Current
3. ⭐ NEW: Detect & convert embedded prices to ILS
4. ⭐ NEW: Translate both fields to Hebrew
5. Return result object (Line 192) ✅ Current
```

#### **eBay Implementation Point**
📄 **File:** `src/services/EbayService.official.js`  
**Function:** `normalizeEbayItem(item)`  
**Lines:** 459-462 (after construction, before adding to DTO)

**Proposed Flow:**
```
1. Construct shippingStatus (English with $ prices) (Line 461) ✅ Current
2. Set deliveryPhrase = null (Line 462) ✅ Current
3. ⭐ NEW: Convert embedded $ prices to ILS in shippingStatus
4. ⭐ NEW: Translate shippingStatus to Hebrew
5. Add to DTO (Lines 479-480) ✅ Current
```

### **Layer Boundaries Respected**

| Layer | Responsibility | Changes Needed |
|-------|----------------|----------------|
| **Controllers** | Request orchestration | ❌ None |
| **Managers** | Service aggregation | ❌ None |
| **Services/Normalizers** | Data transformation & i18n | ✅ Add translation + price conversion |
| **Utilities** | Reusable helpers | ✅ New price detection util |
| **Config** | Environment vars | ❌ None (translation already configured) |

---

## 3. Translation Strategy

### **Reuse Current Translator**

📄 **Utility:** `src/utils/translation.js`  
**Function:** `translateToHebrew(text)` (Lines 136-179)

**Current Usage Pattern:**
```javascript
// In normalizeRainforestItem (Line 201)
const titleHebrew = title ? await translateToHebrew(title) : '';

// In normalizeEbayItem (Line 434)
const titleHebrew = await translateToHebrew(title);
```

**Apply to Delivery Fields:**
```javascript
// Conditional translation (only if field is non-empty)
if (deliveryPhrase) {
  deliveryPhrase = await translateToHebrew(deliveryPhrase);
}

if (shippingStatus) {
  shippingStatus = await translateToHebrew(shippingStatus);
}
```

### **Language Detection (Optional Optimization)**

📄 **Utility:** `src/utils/translation.js`  
**Function:** `detectLanguage(text)` (Lines 36-58)

**Use Case:**
- Detect if text is already Hebrew
- Skip translation to avoid redundant API calls
- Minor performance optimization

**Implementation:**
```javascript
const lang = detectLanguage(deliveryPhrase);
if (lang !== 'he') {  // Only translate if not already Hebrew
  deliveryPhrase = await translateToHebrew(deliveryPhrase);
}
```

**Recommendation:** **Skip this optimization initially**
- Google Translate handles same-language input gracefully
- Adds complexity without significant benefit
- Can add later if performance becomes issue

### **Test Mocking**

**Current Pattern** (from existing tests):
```javascript
// Mock the translation utility
jest.mock('../../src/utils/translation.js', () => ({
  translateToHebrew: jest.fn((text) => `[HE]${text}`),  // Simple mock
  // or
  translateToHebrew: jest.fn().mockResolvedValue('טקסט בעברית'),  // Fixed Hebrew
}));
```

**Apply to new tests:**
- Mock `translateToHebrew` for unit tests
- Verify it's called with delivery fields
- Assert translated text is assigned to DTO fields

---

## 4. Price Detection & ILS Conversion

### **New Utility Specification**

📄 **Proposed File:** `src/utils/deliveryTextPrice.js`

### **Function 1: detectMonetaryAmount**

**Signature:**
```javascript
/**
 * Detect monetary amount in text with context validation
 * 
 * @param {string} text - Text to analyze
 * @returns {Object|null} Detected monetary amount or null
 * 
 * Return structure:
 * {
 *   amount: number,        // Numeric value (e.g., 12.99)
 *   currency: string,      // Currency code ('USD', 'EUR', 'GBP', etc.)
 *   start: number,         // Start position in text
 *   end: number,           // End position in text
 *   originalText: string   // Matched substring ("$12.99")
 * }
 */
export function detectMonetaryAmount(text)
```

**Detection Rules:**

**✅ Positive Patterns:**
```
$12.99          → { amount: 12.99, currency: 'USD', originalText: '$12.99' }
USD 12.99       → { amount: 12.99, currency: 'USD', originalText: 'USD 12.99' }
12.99 USD       → { amount: 12.99, currency: 'USD', originalText: '12.99 USD' }
£15.50          → { amount: 15.50, currency: 'GBP', originalText: '£15.50' }
€20.00          → { amount: 20.00, currency: 'EUR', originalText: '€20.00' }
₪30             → { amount: 30, currency: 'ILS', originalText: '₪30' }
$1,234.99       → { amount: 1234.99, currency: 'USD', originalText: '$1,234.99' }
```

**❌ Exclusion Patterns:**
```
"Oct 22"                     → null (month name, no currency)
"10/22"                      → null (date format, no currency)
"22nd"                       → null (ordinal, no currency)
"3–5 days"                   → null (duration, no currency)
"2-pack"                     → null (quantity, no currency)
"Mon, Oct 20"                → null (weekday + date)
"by Oct 22"                  → null (date context)
"$35 of items" + "shipping"  → { amount: 35, currency: 'USD' } (has currency + shipping context)
```

**Context Validation:**
- Check for nearby keywords: "shipping", "delivery", "import", "fees", "cost"
- Require currency symbol/code to be adjacent to number (max 3 chars distance)
- Exclude if surrounded by date keywords

**Implementation Hint:**
```javascript
// Currency symbol mapping
const currencySymbols = {
  '$': 'USD',
  '£': 'GBP',
  '€': 'EUR',
  '₪': 'ILS',
  '¥': 'JPY'
};

// Delivery context keywords
const deliveryKeywords = /\b(shipping|delivery|import|fees?|cost|free)\b/i;

// Date exclusion keywords
const dateKeywords = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|by|on)\b/i;
```

### **Function 2: replaceMonetaryAmountWithILS**

**Signature:**
```javascript
/**
 * Replace detected monetary amounts with ILS equivalent
 * 
 * @param {string} text - Original text with prices
 * @param {Function} convertCurrencyFn - Currency conversion function
 * @returns {string} Text with prices converted to ILS
 * 
 * Example:
 * Input:  "FREE delivery $12.99 by Oct 22"
 * Output: "FREE delivery ₪44.17 by Oct 22"
 */
export function replaceMonetaryAmountWithILS(text, convertCurrencyFn)
```

**Implementation Logic:**
1. Call `detectMonetaryAmount(text)`
2. If no amount detected → return original text unchanged
3. If amount detected:
   - Check if already ILS → skip conversion
   - Call `convertCurrencyFn(amount, currency, 'ILS')` 
   - Format as `₪{value}` using 2 decimal places
   - Replace original substring (start to end) with formatted ILS
   - Return modified text
4. Handle multiple amounts (iterate, replace from end to start to maintain indices)

**Idempotency:**
```javascript
// Skip conversion if already ILS
if (detectedCurrency === 'ILS' || originalText.includes('₪')) {
  return text;  // Already in ILS
}
```

### **Currency Conversion Integration**

📄 **Existing Utility:** `src/utils/currency.js`  
**Function:** `convertCurrency(value, from, to)` (Lines 31-61)

**Signature:**
```javascript
export function convertCurrency(value, from = 'USD', to = 'ILS')
```

**Usage:**
```javascript
const ilsAmount = convertCurrency(12.99, 'USD', 'ILS');  // Returns: 44.17
```

**Formatting:**
📄 **Existing Utility:** `src/utils/currency.js`  
**Function:** `formatCurrency(value, currency)` (Lines 98-114)

**Usage:**
```javascript
formatCurrency(44.17, 'ILS')  // Returns: "₪44.17"
```

**Convention:** ✅ **₪ symbol prefix, 2 decimal places**

### **Test Mocking**

**Mock convertCurrency in tests:**
```javascript
jest.mock('../../src/utils/currency.js', () => ({
  convertCurrency: jest.fn((value, from, to) => {
    if (from === 'USD' && to === 'ILS') return value * 3.4;
    return value;
  }),
  formatCurrency: jest.fn((value, currency) => `₪${value.toFixed(2)}`),
}));
```

---

## 5. Field-by-Field Implementation Plan

### **Amazon (Rainforest API)**

#### **Location: detectIsraelShipping() Function**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 124-183 (modify Lines 160-192)

**Current Code:**
```javascript
// Line 160
result.deliveryPhrase = deliveryTagline || deliveryText || availabilityRaw || null;

// Lines 163-166
if (combinedText.includes('israel')) {
  result.shipsToIsrael = true;
  result.shippingStatus = 'Ships to Israel';
}

// Lines 167-179
else if (deliveryTagline || deliveryText) {
  result.shippingStatus = 'Delivery available (Israel not mentioned)';
}

// Line 192
return result;
```

**Proposed Addition** (Lines ~182-191, before return):
```javascript
// ⭐ NEW: Price conversion + translation for delivery fields
// Do this AFTER all field detection logic, BEFORE return

// Step 1: Convert embedded prices to ILS (before translation)
if (result.deliveryPhrase) {
  result.deliveryPhrase = replaceMonetaryAmountWithILS(
    result.deliveryPhrase,
    convertCurrency  // From utils/currency.js
  );
}

// Step 2: Translate delivery texts to Hebrew
if (result.deliveryPhrase) {
  result.deliveryPhrase = await translateToHebrew(result.deliveryPhrase);
}

if (result.shippingStatus) {
  result.shippingStatus = await translateToHebrew(result.shippingStatus);
}

return result;
```

**Imports Needed:**
```javascript
// Add to top of file (after existing imports)
import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
```

**Why Before Translation:**
- Numbers remain unchanged after translation
- Avoids translating currency symbols ($→$ not ideal)
- Cleaner Hebrew output with ₪ symbol

#### **Example Transformations**

**Input (from Rainforest API):**
```javascript
{
  deliveryPhrase: "FREE delivery $2.99 by Oct 22",
  shippingStatus: "Delivery available (Israel not mentioned)"
}
```

**After Price Conversion:**
```javascript
{
  deliveryPhrase: "FREE delivery ₪10.17 by Oct 22",
  shippingStatus: "Delivery available (Israel not mentioned)"
}
```

**After Translation:**
```javascript
{
  deliveryPhrase: "משלוח חינם ₪10.17 עד 22 אוקטובר",
  shippingStatus: "משלוח זמין (ישראל לא מוזכרת)"
}
```

### **eBay (Browse API)**

#### **Location: normalizeEbayItem() Function**
📄 **File:** `src/services/EbayService.official.js`  
**Lines:** 404-491 (modify Lines 459-480)

**Current Code:**
```javascript
// Lines 459-462
const shipsToIsrael = false;
const shippingStatus = freeShipping ? 'Free shipping available' : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');
const deliveryPhrase = null;
```

**Proposed Modification** (Lines ~461-480):
```javascript
// Construct shipping status (English)
let shippingStatusEnglish = freeShipping 
  ? 'Free shipping available' 
  : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');

// ⭐ NEW: Convert embedded prices to ILS (before translation)
shippingStatusEnglish = replaceMonetaryAmountWithILS(
  shippingStatusEnglish,
  convertCurrency
);

// ⭐ NEW: Translate to Hebrew
const shippingStatus = await translateToHebrew(shippingStatusEnglish);

// deliveryPhrase stays null (eBay doesn't provide delivery estimates)
const deliveryPhrase = null;

const shipsToIsrael = false;  // Keep existing logic
```

**Imports Needed:**
```javascript
// Add to top of file
import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
```

**Why convertCurrency is already imported:** Line 27 ✅

#### **Example Transformations**

**Input (from eBay calculations):**
```javascript
{
  shippingStatus: "Shipping: $23.33",
  deliveryPhrase: null
}
```

**After Price Conversion:**
```javascript
{
  shippingStatus: "Shipping: ₪79.32",
  deliveryPhrase: null
}
```

**After Translation:**
```javascript
{
  shippingStatus: "משלוח: ₪79.32",
  deliveryPhrase: null
}
```

---

## 6. Tests to Add/Adjust

### **Unit Tests - New Utility (deliveryTextPrice.js)**

📄 **New File:** `tests/unit/utils/deliveryTextPrice.test.js`

**Test Cases for detectMonetaryAmount:**
```javascript
describe('detectMonetaryAmount', () => {
  // ✅ Positive Cases
  test('should detect $12.99', () => {
    expect(detectMonetaryAmount('delivery $12.99')).toEqual({
      amount: 12.99,
      currency: 'USD',
      originalText: '$12.99'
    });
  });

  test('should detect USD 12.99', () => {});
  test('should detect 12.99 USD', () => {});
  test('should detect £15.50', () => {});
  test('should detect €20.00', () => {});
  test('should detect ₪30', () => {});
  test('should detect $1,234.99', () => {});

  // ❌ Negative Cases (must return null)
  test('should NOT detect "Oct 22" (date)', () => {
    expect(detectMonetaryAmount('by Oct 22')).toBeNull();
  });

  test('should NOT detect "10/22" (date format)', () => {});
  test('should NOT detect "3–5 days" (duration)', () => {});
  test('should NOT detect "2-pack" (quantity)', () => {});
  test('should NOT detect "22nd" (ordinal)', () => {});
  test('should NOT detect standalone numbers without currency', () => {});

  // Edge Cases
  test('should handle multiple currencies (return first)', () => {});
  test('should require delivery context keywords nearby', () => {});
});
```

**Test Cases for replaceMonetaryAmountWithILS:**
```javascript
describe('replaceMonetaryAmountWithILS', () => {
  const mockConvert = (value, from, to) => {
    if (from === 'USD' && to === 'ILS') return value * 3.4;
    return value;
  };

  test('should replace $12.99 with ₪44.17', () => {
    const input = 'FREE delivery $12.99 by Oct 22';
    const output = replaceMonetaryAmountWithILS(input, mockConvert);
    expect(output).toBe('FREE delivery ₪44.17 by Oct 22');
  });

  test('should preserve dates and non-price numbers', () => {});
  test('should handle multiple prices', () => {});
  test('should skip if already ILS', () => {});
  test('should return original if no price detected', () => {});
  test('should format with 2 decimal places', () => {});
});
```

### **Service Unit Tests - Amazon**

📄 **File:** `tests/amazon/delivery-translation.test.js` (NEW)

```javascript
describe('Amazon Delivery Field Translation', () => {
  test('should translate deliveryPhrase with embedded price', async () => {
    // Given: deliveryPhrase = "FREE delivery $2.99 by Oct 22"
    // When: detectIsraelShipping() processes it
    // Then: 
    //   - Price converted: "$2.99" → "₪10.17"
    //   - Translated to Hebrew
    //   - Date preserved: "Oct 22" unchanged in structure
  });

  test('should translate shippingStatus without prices', async () => {
    // Given: shippingStatus = "Ships to Israel"
    // When: detectIsraelShipping() processes it
    // Then: Translated to Hebrew: "שולח לישראל"
  });

  test('should handle deliveryPhrase without embedded prices', async () => {
    // Given: deliveryPhrase = "FREE delivery Wed, Oct 22"
    // When: processed
    // Then: Translated to Hebrew, no price conversion
  });

  test('should gracefully handle translation failure', async () => {
    // Given: translateToHebrew throws error
    // When: processed
    // Then: Original English text preserved, no crash
  });
});
```

### **Service Unit Tests - eBay**

📄 **File:** `tests/ebay/delivery-translation.test.js` (NEW)

```javascript
describe('eBay Delivery Field Translation', () => {
  test('should translate shippingStatus with embedded $price', async () => {
    // Given: shippingStatus = "Shipping: $23.33"
    // When: normalizeEbayItem() processes it
    // Then:
    //   - Price converted: "$23.33" → "₪79.32"
    //   - Translated to Hebrew: "משלוח: ₪79.32"
  });

  test('should translate "Free shipping available"', async () => {
    // Given: freeShipping = true
    // When: normalizeEbayItem() constructs status
    // Then: Translated to Hebrew: "משלוח חינם זמין"
  });

  test('should handle deliveryPhrase = null (eBay doesn't provide)', async () => {
    // Given: deliveryPhrase = null
    // When: processed
    // Then: Remains null (no translation attempt)
  });
});
```

### **Integration Tests (Optional)**

📄 **Files:** Existing integration tests

**Updates Needed:** ❌ **Minimal or None**
- DTO structure unchanged (tests already check for presence of fields)
- Content changes don't affect assertions unless tests validate exact English strings
- If tests assert on specific English content → update to expect Hebrew

**Action:** Review existing tests for hard-coded English string assertions

---

## 7. Non-Functional & Error Handling

### **Graceful Degradation Strategy**

**Translation Failures:**
```javascript
try {
  deliveryPhrase = await translateToHebrew(deliveryPhrase);
} catch (error) {
  logger.warn(
    { error: error.message, field: 'deliveryPhrase' },
    'delivery:translation:failed:using-original'
  );
  // Keep original English text
}
```

**Currency Conversion Failures:**
```javascript
try {
  text = replaceMonetaryAmountWithILS(text, convertCurrency);
} catch (error) {
  logger.warn(
    { error: error.message },
    'delivery:price-conversion:failed:using-original'
  );
  // Keep original text with $ prices
}
```

**Combined Error Handling:**
- Price conversion failure → keep English with $ prices
- Translation failure → keep English (with ILS prices if conversion succeeded)
- Both failures → completely original English text
- **Never crash or throw** - these are enhancements, not critical

### **Performance Considerations**

**Translation Call Count per Item:**
- Amazon: 3 translations (title + deliveryPhrase + shippingStatus) = ~3 API calls
- eBay: 2 translations (title + shippingStatus) = ~2 API calls

**Current:**
- 1 translation per item (title only)

**After Implementation:**
- 2-3 translations per item (title + delivery fields)

**Impact Analysis:**
- Per-item latency increase: ~100-200ms (Google Translate API)
- For 10 items: ~1-2 seconds additional
- Acceptable for our use case (not real-time)

**Batching Consideration:**
📄 **Utility Available:** `batchTranslate(texts, targetLang)` (Lines 202-268)

**Recommendation:** **Future Optimization**
- Initial implementation: Individual translations (simpler, matches title pattern)
- If performance becomes issue: Batch all texts per marketplace
- Requires refactoring normalizer to collect texts first, translate in batch, then assign

**Verdict:** Start with individual translations, optimize later if needed

### **Observability & Logging**

**Proposed Debug Logs** (when `MARKET_DEBUG=true`):

**After Price Conversion:**
```javascript
if (config.features.marketDebug && priceDetected) {
  logger.debug(
    {
      service: 'amazon-rainforest',  // or 'ebay-official'
      field: 'deliveryPhrase',
      priceDetected: true,
      originalCurrency: 'USD',
      convertedTo: 'ILS',
      // Don't log full text to avoid noise
    },
    'delivery:price-converted'
  );
}
```

**After Translation:**
```javascript
if (config.features.marketDebug) {
  logger.debug(
    {
      service: 'amazon-rainforest',
      field: 'shippingStatus',
      translated: true,
      originalLength: originalText.length,
      translatedLength: translatedText.length,
    },
    'delivery:translated-to-hebrew'
  );
}
```

**Startup Logging:**
```javascript
console.log('[AMAZON-RAINFOREST] 🌐 Delivery i18n: ENABLED');
console.log('  Delivery texts will be translated to Hebrew');
console.log('  Embedded prices will be converted to ILS');
```

---

## 8. Backwards Compatibility & DTO Contract

### **✅ No DTO Structure Changes**

**Current DTO** (Line 354-369 in EbayService.official.js):
```javascript
{
  url: string,
  title: string,
  titleHebrew: string,
  image: string|null,
  price: number|null,
  currency: string,
  priceILS: number|null,
  id: string,
  source: string,
  deliveryCountry: string,
  shipsToIsrael: boolean,
  shippingStatus: string,       // ⚠️ Content changes: English → Hebrew + ILS
  deliveryPhrase: string|null   // ⚠️ Content changes: English → Hebrew + ILS
}
```

**Changes:**
- ✅ Field names: Unchanged
- ✅ Field types: Unchanged (`string` and `string|null`)
- ✅ Field presence: Unchanged (same fields always present)
- ⚠️ Content: **English → Hebrew** (with embedded prices in ILS)

**Frontend Impact:**
- ✅ Same JSON structure received
- ✅ Same field access: `item.deliveryPhrase`, `item.shippingStatus`
- ⚠️ Content now in Hebrew (frontend should already support this via `titleHebrew` pattern)

### **Layers Unchanged**

**No Changes Needed In:**
- ✅ `src/controllers/` - Controllers don't touch delivery fields
- ✅ `src/managers/` - Managers pass through DTOs unchanged
- ✅ `src/routes/` - Routes don't process DTO content
- ✅ Other services (Temu, AliExpress, MadeInChina) - Untouched

**Changes Only In:**
- ⚠️ `src/services/AmazonService.rainforest.js` - Add translation + price conversion
- ⚠️ `src/services/EbayService.official.js` - Add translation + price conversion
- ⚠️ `src/utils/deliveryTextPrice.js` - New utility (price detection/conversion)

### **Test Schema Compatibility**

**DTO Validation Tests:**
- Expect `deliveryPhrase` to be `string|null` ✅ Unchanged
- Expect `shippingStatus` to be `string` ✅ Unchanged
- If tests validate specific English strings → Update to accept Hebrew or use regex

**Example Test Update:**
```javascript
// Before
expect(item.shippingStatus).toBe('Ships to Israel');

// After
expect(item.shippingStatus).toBeTruthy();  // Any non-empty string
// or
expect(item.shippingStatus).toMatch(/שולח לישראל|Ships to Israel/);  // Accept both
```

---

## 9. Acceptance Criteria

### **Test Case 1: Amazon Item with Embedded Price**

**Input (from Rainforest API):**
```javascript
item.delivery.tagline = "FREE delivery $12.99 by Oct 22"
```

**Expected Output (in DTO):**
```javascript
{
  deliveryPhrase: "משלוח חינם ₪44.17 עד 22 אוקטובר",
  // Note: "Oct 22" translated to Hebrew month name
  // "$12.99" converted to "₪44.17" using convertCurrency(12.99, 'USD', 'ILS')
}
```

**Verifications:**
- ✅ Hebrew text present
- ✅ `$12.99` converted to `₪44.17` (3.4x rate)
- ✅ Date "Oct 22" NOT converted to price (preserved as date)
- ✅ Format: `₪44.17` (symbol prefix, 2 decimals)

### **Test Case 2: eBay Item with Shipping Cost**

**Input (from eBay calculations):**
```javascript
freeShipping = false
shippingCost = 23.33  // number
```

**Constructed English:**
```javascript
shippingStatus = "Shipping: $23.33"
```

**Expected Output (in DTO):**
```javascript
{
  shippingStatus: "משלוח: ₪79.32",
  deliveryPhrase: null
}
```

**Verifications:**
- ✅ Hebrew translation
- ✅ `$23.33` → `₪79.32`
- ✅ Null deliveryPhrase unchanged

### **Test Case 3: Amazon Item Without Embedded Prices**

**Input:**
```javascript
item.delivery.tagline = "FREE delivery Wed, Oct 22"
```

**Expected Output:**
```javascript
{
  deliveryPhrase: "משלוח חינם ביום רביעי, 22 אוקטובר",
  // No price conversion (no embedded price detected)
  // Pure translation
}
```

### **Test Case 4: Free Shipping (eBay)**

**Input:**
```javascript
freeShipping = true
```

**Constructed English:**
```javascript
shippingStatus = "Free shipping available"
```

**Expected Output:**
```javascript
{
  shippingStatus: "משלוח חינם זמין"
}
```

**Verifications:**
- ✅ Translated to Hebrew
- ✅ No price conversion (no embedded price)

### **Test Case 5: Fields with Null Values**

**Input:**
```javascript
deliveryPhrase = null
shippingStatus = null
```

**Expected Output:**
```javascript
{
  deliveryPhrase: null,      // Unchanged
  shippingStatus: null       // No translation attempted
}
```

**Verifications:**
- ✅ No translation calls for null values
- ✅ No errors or warnings
- ✅ Null preserved in DTO

### **Test Case 6: Translation/Conversion Failures**

**Scenario:** Google Translate API unavailable

**Expected:**
- ✅ Original English text preserved
- ✅ Warning logged (not error)
- ✅ DTO still valid
- ✅ No service crash

**Scenario:** Currency conversion fails

**Expected:**
- ✅ Original `$` price preserved
- ✅ Translation still attempted
- ✅ Warning logged

---

## 10. Open Questions & Recommendations

### **Q1: Currency Formatting Preference**

**Question:** Confirm Hebrew currency formatting convention

**Current Codebase Convention:**
📄 **File:** `src/utils/currency.js` (Line 104)

```javascript
const symbols = {
  ILS: '₪',  // ✅ Hebrew shekel symbol
  USD: '$',
  EUR: '€',
  GBP: '£',
};

// formatCurrency(44.17, 'ILS') returns "₪44.17"
```

**Answer:** ✅ **₪44.17** (symbol prefix, 2 decimals)

**Recommendation:** Use existing `formatCurrency(value, 'ILS')` function for consistency

### **Q2: Field Name Consistency**

**Question:** Are `deliveryPhrase` and `shippingStatus` used consistently?

**Audit Results:**

| Service | Field Name (Phrase) | Field Name (Status) | Consistency |
|---------|---------------------|---------------------|-------------|
| Amazon | `deliveryPhrase` | `shippingStatus` | ✅ Match |
| eBay | `deliveryPhrase` | `shippingStatus` | ✅ Match |

**Answer:** ✅ **Perfectly Consistent** - Both services use identical field names

**No Action Needed:** Field names already aligned across marketplaces

### **Q3: Translation Order (Before vs After Price Conversion)**

**Question:** Should we convert prices before or after translation?

**Recommendation:** ⭐ **Convert BEFORE Translation**

**Rationale:**
1. **Number Stability:** Numbers don't change during translation
2. **Symbol Clarity:** `₪` more recognizable than translated "$"
3. **Formatting Control:** We control ILS formatting precisely
4. **Example Clarity:**
   - Before: `"$12.99"` → `"₪44.17"` → `"משלוח ₪44.17"`
   - After: `"$12.99"` → `"$12.99"` (translated) → need to find/replace in Hebrew
5. **Simpler Logic:** One-pass conversion, then one-pass translation

**Implementation Order:**
```
1. Detect & replace prices ($12.99 → ₪44.17)
2. Translate entire text to Hebrew
```

### **Q4: Batch Translation Performance**

**Question:** Should we use batch translation for delivery fields?

**Current Situation:**
- **Per-Item:** 2-3 translations (title + delivery fields)
- **10 Items:** ~20-30 translation API calls
- **Latency:** ~1-2 seconds for all translations

**Options:**

**Option A:** Individual translations (mirrors title pattern)
- ✅ Simpler implementation
- ✅ Matches existing title translation pattern
- ✅ Easier to test and debug
- ⚠️ More API calls

**Option B:** Batch translation
- ✅ Fewer API calls (one batch per marketplace)
- ✅ Better performance (~500ms vs ~2s)
- ⚠️ More complex (requires collecting texts, then assigning)
- ⚠️ Breaks mirror pattern with title translation

**Recommendation:** ⭐ **Start with Option A (Individual)**
- Phase 1: Individual translations (matches title pattern)
- Phase 2: If performance becomes issue, optimize with batching
- Premature optimization not worth complexity now

### **Q5: Handling Mixed Content**

**Question:** What if text contains multiple currencies?

**Example:** `"Shipping $12.99 or €15.00"`

**Recommendation:**
- **Detect first price only** (most relevant)
- **Convert single price** to ILS
- **Log if multiple detected** (for monitoring)

**Rationale:** Edge case, rarely occurs in delivery texts

---

## 10. Implementation Checklist

### **Phase 1: New Utility (30 minutes)**
- [ ] Create `src/utils/deliveryTextPrice.js`
- [ ] Implement `detectMonetaryAmount(text)`
- [ ] Implement `replaceMonetaryAmountWithILS(text, convertFn)`
- [ ] Add comprehensive unit tests
- [ ] Verify date/duration exclusions work

### **Phase 2: Amazon Service (20 minutes)**
- [ ] Import new utility in `AmazonService.rainforest.js`
- [ ] Add price conversion before translation (Lines ~182-184)
- [ ] Add translation calls for delivery fields (Lines ~185-191)
- [ ] Update startup logging to indicate i18n enabled
- [ ] Test with real Rainforest API responses

### **Phase 3: eBay Service (15 minutes)**
- [ ] Import new utility in `EbayService.official.js`
- [ ] Modify shippingStatus construction (Lines ~461-470)
- [ ] Add price conversion + translation
- [ ] Update startup logging
- [ ] Test with real eBay Browse API responses

### **Phase 4: Testing (45 minutes)**
- [ ] Create `tests/unit/utils/deliveryTextPrice.test.js`
- [ ] Create `tests/amazon/delivery-translation.test.js`
- [ ] Create `tests/ebay/delivery-translation.test.js`
- [ ] Run full test suite
- [ ] Fix any regressions

### **Phase 5: Integration Verification (30 minutes)**
- [ ] Manual smoke test: POST /api/marketplaces
- [ ] Verify Amazon results have Hebrew delivery texts
- [ ] Verify eBay results have Hebrew shipping status
- [ ] Verify prices converted to ILS (₪ symbol)
- [ ] Verify dates NOT converted to prices

### **Total Estimated Time: ~2.5 hours**

---

## Implementation Sequence (Detailed)

### **Step 1: Create Price Detection Utility**

📄 **File:** `src/utils/deliveryTextPrice.js` (NEW)

**Functions to Implement:**
1. `detectMonetaryAmount(text)` - Core detection logic
2. `replaceMonetaryAmountWithILS(text, convertFn)` - Replacement logic
3. Helper functions as needed

**Dependencies:**
- `src/utils/currency.js` (convertCurrency, formatCurrency)
- `src/utils/logger.js` (logging)

### **Step 2: Amazon Service Integration**

📄 **File:** `src/services/AmazonService.rainforest.js`

**Modification Points:**

**A. Add Import** (after Line 32):
```javascript
import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
```

**B. Modify detectIsraelShipping()** (Lines ~182-191, before Line 192 return):
```javascript
// Current Line 192: return result;

// ⭐ INSERT BEFORE RETURN (Lines ~182-191):

// Convert embedded prices to ILS (before translation)
if (result.deliveryPhrase) {
  try {
    result.deliveryPhrase = replaceMonetaryAmountWithILS(
      result.deliveryPhrase,
      convertCurrency
    );
  } catch (error) {
    logger.warn({ error: error.message }, 'delivery:price-conversion:failed');
  }
}

// Translate delivery texts to Hebrew
if (result.deliveryPhrase) {
  result.deliveryPhrase = await translateToHebrew(result.deliveryPhrase);
}

if (result.shippingStatus) {
  result.shippingStatus = await translateToHebrew(result.shippingStatus);
}

return result;  // Existing Line 192
```

**Note:** `convertCurrency` and `translateToHebrew` already imported

### **Step 3: eBay Service Integration**

📄 **File:** `src/services/EbayService.official.js`

**Modification Points:**

**A. Add Import** (after Line 27):
```javascript
import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
```

**B. Modify normalizeEbayItem()** (Lines ~459-480):
```javascript
// Current Lines 459-462
const shipsToIsrael = false;
const shippingStatus = freeShipping ? 'Free shipping available' : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');
const deliveryPhrase = null;

// ⭐ REPLACE WITH (Lines ~459-480):

// Construct shipping status (English with $ prices)
let shippingStatusText = freeShipping 
  ? 'Free shipping available' 
  : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');

// Convert embedded prices to ILS (before translation)
try {
  shippingStatusText = replaceMonetaryAmountWithILS(
    shippingStatusText,
    convertCurrency  // Already imported Line 27
  );
} catch (error) {
  logger.warn({ error: error.message }, 'ebay:shipping:price-conversion:failed');
}

// Translate to Hebrew
let shippingStatus = shippingStatusText;
try {
  shippingStatus = await translateToHebrew(shippingStatusText);
} catch (error) {
  logger.warn({ error: error.message }, 'ebay:shipping:translation:failed');
  // Keep English on translation failure
}

// deliveryPhrase remains null (eBay doesn't provide delivery estimates)
const deliveryPhrase = null;
const shipsToIsrael = false;  // Existing conservative default

// Continue to Line 464 (return DTO)
```

**Note:** `translateToHebrew` already available in service (Lines 72-124)

---

## 11. Test Strategy & Coverage

### **New Test Files**

#### **1. Utility Tests**
📄 **File:** `tests/unit/utils/deliveryTextPrice.test.js` (NEW ~200 lines)

**Coverage:**
- Price detection positive cases (15 tests)
- Price detection negative cases (10 tests)
- Price replacement with ILS (12 tests)
- Edge cases and error handling (5 tests)

#### **2. Amazon Delivery Tests**
📄 **File:** `tests/amazon/delivery-translation.test.js` (NEW ~150 lines)

**Coverage:**
- detectIsraelShipping() with price conversion + translation
- Various delivery phrase patterns
- Error handling (translation failure, conversion failure)
- Null/undefined handling

#### **3. eBay Delivery Tests**
📄 **File:** `tests/ebay/delivery-translation.test.js` (NEW ~100 lines)

**Coverage:**
- normalizeEbayItem() shipping status translation
- Free shipping vs paid shipping
- Price embedding and conversion
- Error handling

### **Existing Tests to Review**

**Files to Check:**
- `tests/integration/ebay/ebay-official-api.test.js` - May assert on English strings
- `tests/e2e/marketplace.search.e2e.test.js` - May validate exact content
- `tests/amazon/AmazonService.search.test.js` - May check English delivery texts

**Action:** Search for hard-coded English delivery strings and update to regex/flexible matching

### **Mock Strategy**

**For Price Detection Utility:**
```javascript
// Mock convertCurrency
jest.mock('../../../src/utils/currency.js', () => ({
  convertCurrency: jest.fn((value, from, to) => value * 3.4),  // Fixed rate
  formatCurrency: jest.fn((value) => `₪${value.toFixed(2)}`),
}));
```

**For Translation:**
```javascript
// Mock translateToHebrew
jest.mock('../../../src/utils/translation.js', () => ({
  translateToHebrew: jest.fn((text) => `[HE]${text}`),  // Simple prefix
  // or
  translateToHebrew: jest.fn().mockResolvedValue('טקסט בעברית'),  // Fixed Hebrew
}));
```

---

## 12. Detailed Code Changes (Pseudo-Diffs)

### **Diff 1: Amazon Service**

📄 **File:** `src/services/AmazonService.rainforest.js`

```diff
 import { convertUSDtoILS } from '../utils/currency.js';
 import { translateToHebrew } from '../utils/translation.js';
 import { normalizeAmazonProduct } from '../utils/normalizeProduct.js';
 import { createTelemetry } from '../utils/telemetry.js';
+import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';
+import { convertCurrency } from '../utils/currency.js';  // For price conversion

 // ... (Lines 35-183 unchanged)

 function detectIsraelShipping(item) {
   const result = {
     shipsToIsrael: false,
     shippingStatus: 'Unknown or not available',
     deliveryPhrase: null,
   };

   // ... existing detection logic (Lines 140-180)
   
+  // Convert embedded prices to ILS (before translation)
+  if (result.deliveryPhrase) {
+    try {
+      result.deliveryPhrase = replaceMonetaryAmountWithILS(
+        result.deliveryPhrase,
+        convertCurrency
+      );
+    } catch (error) {
+      logger.warn({ error: error.message }, 'amazon:delivery:price-conversion:failed');
+    }
+  }
+
+  // Translate delivery texts to Hebrew
+  if (result.deliveryPhrase) {
+    try {
+      result.deliveryPhrase = await translateToHebrew(result.deliveryPhrase);
+    } catch (error) {
+      logger.warn({ error: error.message }, 'amazon:delivery:translation:failed');
+    }
+  }
+
+  if (result.shippingStatus) {
+    try {
+      result.shippingStatus = await translateToHebrew(result.shippingStatus);
+    } catch (error) {
+      logger.warn({ error: error.message }, 'amazon:shipping:translation:failed');
+    }
+  }

   return result;
 }
```

**Note:** Make `detectIsraelShipping` async (add `async` keyword on Line 124)

### **Diff 2: eBay Service**

📄 **File:** `src/services/EbayService.official.js`

```diff
 import { convertCurrency } from '../utils/currency.js';
+import { replaceMonetaryAmountWithILS } from '../utils/deliveryTextPrice.js';

 // ... (Lines 30-458 unchanged)

 async function normalizeEbayItem(item) {
   // ... (Lines 405-458 extraction logic unchanged)

   // ⚠️ AMAZON DTO COMPATIBILITY: Add required shipping fields to match Amazon structure
-  const shipsToIsrael = false;
-  const shippingStatus = freeShipping ? 'Free shipping available' : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');
-  const deliveryPhrase = null;
+  
+  // Construct shipping status (English)
+  let shippingStatusText = freeShipping 
+    ? 'Free shipping available' 
+    : (shippingCost ? `Shipping: $${shippingCost}` : 'Shipping cost unknown');
+  
+  // Convert embedded prices to ILS
+  try {
+    shippingStatusText = replaceMonetaryAmountWithILS(
+      shippingStatusText,
+      convertCurrency
+    );
+  } catch (error) {
+    logger.warn({ error: error.message }, 'ebay:shipping:price-conversion:failed');
+  }
+  
+  // Translate to Hebrew
+  let shippingStatus = shippingStatusText;
+  try {
+    shippingStatus = await translateToHebrew(shippingStatusText);
+  } catch (error) {
+    logger.warn({ error: error.message }, 'ebay:shipping:translation:failed');
+  }
+  
+  const deliveryPhrase = null;  // eBay doesn't provide delivery estimates
+  const shipsToIsrael = false;  // Existing conservative default

   return {
     // ... DTO unchanged
```

---

## 13. Example Transformations (End-to-End)

### **Amazon Example 1: Complex Delivery with Price**

**Rainforest API Input:**
```json
{
  "delivery": {
    "tagline": "FREE delivery Tue, Oct 21 on $35 of items shipped by Amazon"
  }
}
```

**Step-by-Step Transformation:**

**After detectIsraelShipping (current):**
```javascript
deliveryPhrase: "FREE delivery Tue, Oct 21 on $35 of items shipped by Amazon"
shippingStatus: "Delivery available (Israel not mentioned)"
```

**After Price Conversion (NEW):**
```javascript
deliveryPhrase: "FREE delivery Tue, Oct 21 on ₪119.00 of items shipped by Amazon"
shippingStatus: "Delivery available (Israel not mentioned)"  // No embedded price
```

**After Translation (NEW):**
```javascript
deliveryPhrase: "משלוח חינם ביום שלישי, 21 אוקטובר על ₪119.00 של פריטים שנשלחו על ידי אמזון"
shippingStatus: "משלוח זמין (ישראל לא מוזכרת)"
```

### **Amazon Example 2: Simple Free Delivery**

**Input:**
```json
{
  "delivery": {
    "tagline": "FREE delivery Wed, Oct 22"
  }
}
```

**After Price Conversion:**
```javascript
deliveryPhrase: "FREE delivery Wed, Oct 22"  // No change (no embedded price)
```

**After Translation:**
```javascript
deliveryPhrase: "משלוח חינם ביום רביעי, 22 אוקטובר"
```

### **eBay Example 1: Paid Shipping**

**Input:**
```javascript
shippingCost: 23.33  // From Browse API
freeShipping: false
```

**After Construction:**
```javascript
shippingStatus: "Shipping: $23.33"
```

**After Price Conversion:**
```javascript
shippingStatus: "Shipping: ₪79.32"
```

**After Translation:**
```javascript
shippingStatus: "משלוח: ₪79.32"
```

### **eBay Example 2: Free Shipping**

**Input:**
```javascript
freeShipping: true
```

**After Construction:**
```javascript
shippingStatus: "Free shipping available"
```

**After Translation:**
```javascript
shippingStatus: "משלוח חינם זמין"
```

---

## 14. Rollout Strategy

### **Phase 1: Utility Development**
- Implement `deliveryTextPrice.js` with comprehensive tests
- Verify price detection accuracy
- Verify ILS conversion and formatting

### **Phase 2: Amazon Integration**
- Add to `detectIsraelShipping()`
- Test with real Rainforest responses
- Verify Hebrew output and ILS prices

### **Phase 3: eBay Integration**
- Add to `normalizeEbayItem()`
- Test with real Browse API responses  
- Verify Hebrew output and ILS prices

### **Phase 4: Validation**
- Run full test suite
- Manual smoke tests
- Review debug logs
- Frontend verification

### **Phase 5: Monitoring** (Post-Deploy)
- Check translation API usage
- Monitor error rates
- Verify user feedback on Hebrew content
- Measure performance impact

---

## 15. Risk Assessment

### **Risks**

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| **Date Misdetection** | Medium | Medium | Comprehensive regex exclusions + context validation |
| **Translation API Limits** | Low | Medium | Graceful fallback to English |
| **Price Detection False Positives** | Low | Low | Require currency symbols + delivery keywords |
| **Performance Degradation** | Low | Low | ~1-2s additional latency acceptable |
| **Formatting Issues** | Low | Low | Use existing `formatCurrency()` function |
| **DTO Breaking Changes** | None | N/A | No structure changes, only content |

### **Mitigation Strategies**

**Date Protection:**
```javascript
// Exclude common date patterns
const isDate = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\/\d{1,2})\b/i.test(context);
if (isDate) return null;  // Not a price
```

**Context Validation:**
```javascript
// Require delivery keywords nearby
const hasDeliveryContext = /shipping|delivery|import|fees/i.test(surroundingText);
if (!hasDeliveryContext && !hasCurrencySymbol) return null;
```

**Graceful Degradation:**
- Translation failure → Keep English text
- Price detection failure → Keep original format
- Conversion error → Keep $ prices
- **Never crash the service**

---

## 16. Smoke Test Plan

### **Test 1: Amazon with Embedded Price**

**Request:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "maker": "Toyota",
    "model": "Corolla",
    "year": 2016,
    "userQuery": "filter",
    "engine": "1ZR"
  }' | jq '.results.amazon[0] | {deliveryPhrase, shippingStatus}'
```

**Expected Output:**
```json
{
  "deliveryPhrase": "משלוח חינם ₪10.17 עד 22 אוקטובר",
  "shippingStatus": "משלוח זמין (ישראל לא מוזכרת)"
}
```

**Verify:**
- ✅ Hebrew text present
- ✅ ₪ symbol used (not $)
- ✅ Price looks reasonable (converted from USD)

### **Test 2: eBay with Shipping Cost**

**Request:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "maker": "Honda",
    "model": "Civic",
    "year": 2020,
    "userQuery": "brake pads",
    "engine": "1.5T"
  }' | jq '.results.ebay[0] | {shippingStatus, deliveryPhrase}'
```

**Expected Output:**
```json
{
  "shippingStatus": "משלוח: ₪79.32",
  "deliveryPhrase": null
}
```

**Verify:**
- ✅ Hebrew text
- ✅ ILS price (₪79.32 from $23.33)
- ✅ deliveryPhrase remains null

### **Test 3: Verify No Date Conversion**

**Check that dates are NOT converted:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  --data-raw '{"maker":"Toyota","model":"Camry","year":2020,"userQuery":"air filter","engine":"2.5L"}' \
  | jq '.results.amazon[] | select(.deliveryPhrase != null) | .deliveryPhrase' | head -5
```

**Expected:**
- Hebrew text with dates preserved
- No `₪22` or similar (dates not converted)
- Examples: "22 אוקטובר" not "₪22"

---

## 17. Rollback Plan

### **Option 1: Feature Toggle** (Recommended)
Add environment variable:
```bash
TRANSLATE_DELIVERY_FIELDS=true  # Set to false to disable
```

### **Option 2: Git Revert**
```bash
git revert <commit-sha>
```

### **Option 3: Conditional Logic**
Wrap changes in:
```javascript
const translateDelivery = process.env.TRANSLATE_DELIVERY_FIELDS === 'true';
if (translateDelivery && deliveryPhrase) {
  // ... translation logic
}
```

---

## 18. Summary & Next Steps

### **Current State**
- ✅ Title translation working (Hebrew)
- ✅ Price conversion working (ILS)
- ⚠️ Delivery fields in English with $ prices

### **Proposed Enhancement**
- ⭐ Translate `deliveryPhrase` and `shippingStatus` to Hebrew
- ⭐ Convert embedded $ prices to ₪ (ILS)
- ⭐ Preserve dates and non-price numbers
- ⭐ Graceful fallback on failures

### **Implementation Scope**
- **New Code:** ~150 lines (utility + service modifications)
- **New Tests:** ~450 lines (3 new test files)
- **Modified Services:** 2 files (~30 lines each)
- **Time Estimate:** 2.5 hours

### **Zero Breaking Changes**
- ✅ DTO structure preserved
- ✅ Field names unchanged
- ✅ Controllers/Managers untouched
- ✅ Graceful degradation
- ✅ Backward compatible

### **Ready for Implementation**
✅ Audit complete  
✅ Injection points identified  
✅ Architecture validated  
✅ Test strategy defined  
✅ Risk assessment complete  

---

**Audit & Implementation Plan Complete. Ready to proceed with implementation when approved.**
