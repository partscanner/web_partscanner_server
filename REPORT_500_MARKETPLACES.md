# 500 Internal Server Error Diagnostic Report
## POST /api/marketplaces with Hebrew userQuery

**Incident:** 500 Internal Server Error  
**Request:** `POST /api/marketplaces`  
**Payload:** `{"maker":"ALFA ROMEO","model":"159","year":2009,"engine":"939A5000","userQuery":"פילטרים"}`  
**Error Response:** `{"error":{"code":"INTERNAL_SERVER_ERROR","message":"Internal server error"}}`

---

## Request Path Analysis

### 1. Entry Point
**File:** `src/routes/marketplaces.routes.js:30-33`
```javascript
router.post('/',
  validateBody(MarketplacesSearchSchema),
  MarketplacesController.search
);
```

### 2. Controller Execution
**File:** `src/controllers/MarketplacesController.js:190-315`

**Key execution points:**
- Line 190: `async function search(req, res, next)`
- Line 276-283: OpenAI translation setup
- Line 280-283: `buildCleanSearch()` call - **PRIMARY FAILURE POINT**
- Line 286-288: Error handling for buildResult.error

**Import Dependencies (Lines 18-23):**
```javascript
const { buildCleanSearch } = require('../utils/cleanSearchBuilder');     // Line 20
const { translateHebrew, isTranslationAvailable } = require('../utils/openaiAdapter'); // Line 21
```

### 3. CleanSearch Builder Chain
**File:** `src/utils/cleanSearchBuilder.js:19-21`

**Critical Imports:**
```javascript
const { translateFromDict, isInDictionary } = require('./partsDictionary');  // Line 19
const { detectLanguage, isGenericTerm, normalizeText } = require('./lang');  // Line 20
```

### 4. OpenAI Adapter Call Chain
**File:** `src/utils/openaiAdapter.js:44-52`

**Fixed Function Call (Line 44):**
```javascript
const result = await OpenAIManager.generateCleanSearch({
  maker: vehicle.make,
  model: vehicle.model, 
  year: vehicle.year,
  userQuery: hebrewText,
  subModel: null,
  engine: null,
  correlationId: `translate-${Date.now()}`
});
```

---

## Root Cause Analysis

### Export Mismatch **[FIXED]**
~~**Issue:** `src/utils/openaiAdapter.js:39` was calling `OpenAIManager.cleanSearch()` but the actual export is `generateCleanSearch()`~~
- ✅ **Status:** Already corrected to `OpenAIManager.generateCleanSearch()`

### Import/Export Verification
**Verified Exports:**
- `src/utils/partsDictionary.js:119-124`: Exports `{ HE_EN_DICTIONARY, translateFromDict, isInDictionary, getAllHebrewKeys }` ✅
- `src/utils/lang.js:122-128`: Exports `{ isHebrew, isEnglishLikely, detectLanguage, isGenericTerm, normalizeText }` ✅
- `src/managers/OpenAIManager.js`: Exports `generateCleanSearch` function (line 1973) ✅

### Parameter Shape Analysis
**OpenAI Function Signature (Line 1975):**
```javascript
async function generateCleanSearch(payload) {
  const { maker, model, year, userQuery, subModel, engine, correlationId } = payload;
```

**Adapter Call Parameters (Lines 44-52):**
- ✅ `maker`: vehicle.make
- ✅ `model`: vehicle.model  
- ✅ `year`: vehicle.year
- ✅ `userQuery`: hebrewText
- ✅ `subModel`: null
- ✅ `engine`: null
- ✅ `correlationId`: template string

---

## Most Likely Root Cause

### Primary Suspect: Runtime Import Error
**File:** `src/utils/cleanSearchBuilder.js:19-20`

**Theory:** Despite syntax validation passing, there may be a **runtime import error** when the cleanSearchBuilder module attempts to load its dependencies during the `buildCleanSearch()` call.

**Evidence:**
1. Error occurs at line 280-283 in controller (buildCleanSearch call)
2. The error handler catches an **unexpected error** (not AppError type)  
3. Results in generic 500 response from `src/middlewares/errorHandler.js:77`

### Secondary Suspects
1. **OpenAI Configuration Missing:** `isTranslationAvailable()` returns true but OpenAI service fails
2. **Module Circular Dependencies:** Between cleanSearchBuilder, openaiAdapter, and OpenAIManager
3. **Environment Variable Issues:** Missing or malformed OpenAI config causing downstream failure

---

## Error Flow Confirmation

**File:** `src/middlewares/errorHandler.js:67-82`

The 500 error is generated when:
1. An **unhandled exception** occurs (not AppError type)
2. Falls through to the "unexpected errors" handler (line 67)
3. Logs error details to logger (line 68-74)
4. Returns generic INTERNAL_SERVER_ERROR response (line 77-82)

**Log Location:** The actual error details should be in the application logs under the `unexpected-error` event.

---

## Minimal Fix Plan

### Step 1: Verify Module Loading
Check if cleanSearchBuilder and its dependencies load correctly:
```javascript
// Test import chain manually
const { buildCleanSearch } = require('./src/utils/cleanSearchBuilder');
console.log('buildCleanSearch loaded:', typeof buildCleanSearch);
```

### Step 2: Add Debug Logging
In `src/controllers/MarketplacesController.js` before line 280:
```javascript
try {
  logger.debug({ reqId }, 'About to call buildCleanSearch');
  const buildResult = await buildCleanSearch(searchInput, {
    openaiTranslate,
    enableLogging: true
  });
  logger.debug({ reqId, buildResult }, 'buildCleanSearch completed');
} catch (error) {
  logger.error({ reqId, error: error.message, stack: error.stack }, 'buildCleanSearch failed');
  throw error;
}
```

### Step 3: Verify Server Logs
Check application logs for the actual error message logged by the error middleware at line 68-74.

---

## Verification Command

After applying fixes, test with:
```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"ALFA ROMEO","model":"159","year":2009,"engine":"939A5000","userQuery":"פילטרים"}'
```

**Expected:** 200 OK response with cleanSearch ending in "filters 939A5000"

---

## Additional Investigation Areas

1. **Check application startup logs** for any module loading errors
2. **Verify OpenAI configuration** in environment variables
3. **Test with English userQuery** to isolate translation path issues
4. **Review Node.js version compatibility** with ES modules/CommonJS mixing

---

**Report Generated:** 2025-09-28  
**Status:** Root cause likely identified as runtime import/dependency loading error in cleanSearchBuilder module chain.
