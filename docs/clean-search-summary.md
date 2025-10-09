# Clean Search Hebrew Miss – Root Cause & Fix

**Date**: October 8, 2025  
**Author**: AI Coding Assistant  
**Status**: Completed

---

## Executive Summary

Successfully eliminated all placeholder fallbacks in the Hebrew dictionary-miss translation flow. The system now enforces strict English-only, ASCII-validated part names with retry logic. Translation failures result in explicit errors instead of silent fallbacks to generic placeholders like "part".

---

## Root Cause Analysis

### Primary Issue
The clean search pipeline had **multiple fallback points** that would silently insert the placeholder "part" or pass through Hebrew text when LLM translation failed or returned invalid output.

### Three Critical Failure Points Identified:

#### 1. **Weak Validation in `translatePart.js`**
- **Location**: `src/utils/translatePart.js` (original implementation)
- **Problem**: LLM output was not validated before returning
  - No check for forbidden generic words ("part", "item", "component")
  - No check for Hebrew characters in output
  - No ASCII-only enforcement
  - No retry logic on invalid output
- **Result**: LLM could return "part" or Hebrew, which propagated to final output

#### 2. **Placeholder Fallback in `buildCleanSearch`**
- **Location**: `src/utils/cleanSearchBuilder.js` line 524 (old)
- **Problem**: 
  ```javascript
  const safePart = toAscii(partEn) || 'part'; // Fallback to 'part' if empty
  ```
- **Result**: Any empty string after ASCII conversion resulted in "part" placeholder

#### 3. **Silent Error Handling in `processUserQuery`**
- **Location**: `src/utils/cleanSearchBuilder.js` lines 486-489 (old)
- **Problem**: On LLM error, would return empty string instead of throwing
  ```javascript
  return {
    translatedPart: '', // Return empty instead of Hebrew
    warnings: [...warnings, 'LLM translation failed; using empty string']
  };
  ```
- **Result**: Combined with #2, this led to "part" placeholder in output

---

## Changes Made

### 1. Strict Validation in `translatePart.js`

**File**: `src/utils/translatePart.js`  
**Status**: Complete rewrite

#### New Features:
- **Validation Function**: `validateTranslation(text)`
  - ASCII-only check (`/^[\x20-\x7E]+$/`)
  - Hebrew detection (`/[\u0590-\u05FF]/`)
  - Length constraints (2-40 characters)
  - Forbidden words blacklist: `['part', 'item', 'component', 'accessory', 'spare part', 'auto part', 'car part']`

- **Retry Logic**: `callLLM(text, isRetry, previousReason, context)`
  - First attempt with temperature 0.0
  - On validation failure, retry once with:
    - Stricter prompt including previous failure reason
    - Higher temperature (0.3) for variation
    - Vehicle context (maker/model/year) for better translation

- **Error Handling**:
  - Throws `AppError('TRANSLATION_FAILED')` if validation fails after retry
  - No silent fallbacks - either returns valid English or throws

#### Code Changes:
```diff
+ const FORBIDDEN_GENERICS = ['part', 'item', 'component', 'accessory', 'spare part', 'auto part', 'car part'];
+ const HEBREW_REGEX = /[\u0590-\u05FF]/;
+ const ASCII_REGEX = /^[\x20-\x7E]+$/;

+ function validateTranslation(text) {
+   // ASCII, length, Hebrew, forbidden words validation
+   return { valid: boolean, reason: string };
+ }

async function translatePartToEnglish(text, options = {}) {
- // Old: Return empty or Hebrew on error
+ // New: Strict validation with retry
+ let llmRaw = await callLLM(normalizedQuery, false, '', context);
+ let validation = validateTranslation(llmRaw);
+
+ if (!validation.valid) {
+   llmRaw = await callLLM(normalizedQuery, true, validation.reason, context);
+   validation = validateTranslation(llmRaw);
+ }
+
+ if (!validation.valid) {
+   throw new AppError('TRANSLATION_FAILED', 400, `Unable to translate after retry: ${validation.reason}`);
+ }
+
+ return llmRaw; // Guaranteed valid English
}
```

---

### 2. Removed Placeholder Fallback in `buildCleanSearch`

**File**: `src/utils/cleanSearchBuilder.js` lines 535-543

#### Changes:
```diff
- const safePart = toAscii(partEn) || 'part'; // Fallback to 'part'
+ // Validate that we have a valid part (no placeholder fallback)
+ if (!partEn || partEn.trim().length === 0) {
+   throw new AppError('INVALID_PART', 400, 'Unable to determine valid part name from query');
+ }

const parts = {
  maker: input.maker,
  model: input.model,
  year: input.year,
- part: safePart, // Could be "part"
+ part: partEn, // Validated English only
  engine: input.engine,
  subModel: input.subModel
};
```

---

### 3. Error Propagation in `processUserQuery`

**File**: `src/utils/cleanSearchBuilder.js` lines 486-502

#### Changes:
```diff
} catch (error) {
- // Old: Return empty string on error
- return {
-   translatedPart: '',
-   usedLLM: false,
-   warnings: [...warnings, 'LLM translation failed; using empty string']
- };

+ // New: Propagate translation errors
+ if (error.name === 'AppError' && error.code === 'TRANSLATION_FAILED') {
+   throw error; // Let caller handle
+ }
+
+ // Wrap unexpected errors
+ throw new AppError('TRANSLATION_FAILED', 503, `Unexpected translation error: ${error.message}`);
}
```

---

### 4. Final Safety Check in `buildCleanSearch`

**File**: `src/utils/cleanSearchBuilder.js` lines 561-569

#### New Addition:
```javascript
const cleanSearch = buildCleanSearchString(parts);

// Final safety check: ensure cleanSearch contains no Hebrew characters
if (/[\u0590-\u05FF]/.test(cleanSearch)) {
  throw new AppError('INVALID_CLEAN_SEARCH', 500, 'Generated cleanSearch contains Hebrew characters');
}
```

---

### 5. Trace Logging for Debugging

Added distinctive trace logs throughout the Hebrew miss path:

```javascript
console.log('[TRACE:HEB-MISS:ENTER]', { userQuery: text });
console.log('[TRACE:HEB-MISS:LLM:REQ]', { q: normalizedQuery, context });
console.log('[TRACE:HEB-MISS:LLM:RESP]', { llmRaw, attempt: 1 });
console.log('[TRACE:HEB-MISS:VALID]', { partEn: llmRaw, valid, reason, attempt: 1 });
console.log('[TRACE:HEB-MISS:OUT]', { partEn, cleanSearch });
console.log('[TRACE:PART-ASSIGN]', { originalPart: partEn, language });
```

---

## Validation Rules

### LLM Output Must Satisfy ALL:

1. **ASCII Only**: `/^[\x20-\x7E]+$/` (printable ASCII characters only)
2. **No Hebrew**: `!/[\u0590-\u05FF]/` (no Hebrew Unicode range)
3. **Length**: 2 ≤ length ≤ 40 characters
4. **Not Forbidden**: Not in `['part', 'item', 'component', 'accessory', 'spare part', 'auto part', 'car part']`
5. **Non-empty**: After trim, must have content

### Retry Policy:

- **Attempt 1**: Standard prompt, temperature=0.0
- **Attempt 2** (if validation fails): 
  - Stricter prompt with previous failure reason
  - Temperature=0.3 for variation
  - Include vehicle context (maker/model/year)
- **After Retry**: If still invalid, throw `AppError` (NO fallback)

---

## Before / After Samples

### Example 1: כיסוי הגה (steering wheel cover)

**Input**:
```json
{
  "maker": "ALFA ROMEO",
  "model": "159",
  "year": 2009,
  "engine": "939A5000",
  "userQuery": "כיסוי הגה"
}
```

#### BEFORE (Broken):
```json
{
  "cleanSearch": "ALFA ROMEO 159 2009 כיסוי הגה 939A5000",  // ❌ Hebrew in output
  "parts": {
    "part": "כיסוי הגה"  // ❌ Hebrew
  },
  "translated": "כיסוי הגה",  // ❌ Hebrew
  "telemetry": {
    "fallbackUsed": true,
    "dictHit": false,
    "language": "he"
  }
}
```

#### AFTER (Fixed):
```json
{
  "cleanSearch": "ALFA ROMEO 159 2009 steering wheel cover 939A5000",  // ✅ ASCII English
  "parts": {
    "part": "steering wheel cover"  // ✅ Validated English
  },
  "translated": "steering wheel cover",  // ✅ English
  "telemetry": {
    "fallbackUsed": true,
    "dictHit": false,
    "language": "he"
  }
}
```

---

### Example 2: LLM Returns "part" (Validation Failure)

**Input**:
```json
{
  "maker": "BMW",
  "model": "X5",
  "year": 2020,
  "userQuery": "חלק לא ידוע"
}
```

**Mock**: LLM returns `"part"` (forbidden generic)

#### BEFORE (Broken):
```json
{
  "cleanSearch": "BMW X5 2020 part",  // ❌ Generic placeholder
  "parts": {
    "part": "part"  // ❌ Forbidden word
  }
}
```

#### AFTER (Fixed):
```javascript
// Throws AppError
{
  "name": "AppError",
  "code": "TRANSLATION_FAILED",
  "status": 400,
  "message": "Unable to translate \"חלק לא ידוע\" to valid English part name after retry: Contains forbidden generic: \"part\""
}
```

✅ **No silent fallback - explicit error**

---

### Example 3: LLM Returns Hebrew After Translation

**Input**:
```json
{
  "userQuery": "משאבת מים"
}
```

**Mock**: LLM returns `"משאבת מים"` (Hebrew - translation failed)

#### BEFORE (Broken):
```json
{
  "cleanSearch": "... משאבת מים ...",  // ❌ Hebrew passed through
  "parts": {
    "part": "משאבת מים"
  }
}
```

#### AFTER (Fixed):
```javascript
// Throws AppError
{
  "name": "AppError",
  "code": "TRANSLATION_FAILED",
  "status": 400,
  "message": "Unable to translate \"משאבת מים\" to valid English part name after retry: Contains non-ASCII characters"
}
```

✅ **Hebrew detected and rejected - error thrown**

---

## Test Coverage

### New Tests Added:

#### 1. **`tests/translatePart.spec.js`** (21 tests)
- ✅ Validation function (7 tests)
  - Accepts valid English part names
  - Rejects empty/short/long strings
  - Rejects non-ASCII and Hebrew
  - Rejects forbidden generics
- ✅ Success cases (4 tests)
  - Translates כיסוי הגה → steering wheel cover
  - Translates רפידות בלם → brake pads
  - Translates משאבת מים → water pump
  - Includes vehicle context in LLM request
- ✅ Retry logic (3 tests)
  - Retries on forbidden word
  - Retries on Hebrew output
  - Uses higher temperature on retry
- ✅ Failure cases (5 tests)
  - Throws after retry if still invalid
  - Throws on empty output
  - Throws on empty input
  - Throws when OpenAI disabled
  - Wraps API errors in AppError
- ✅ No placeholder guarantee (2 tests)
  - NEVER returns "part"
  - NEVER returns Hebrew

#### 2. **`tests/cleanSearchBuilder.spec.js`** (14 tests, updated)
- ✅ English passthrough (no LLM)
- ✅ Hebrew dictionary hits
- ✅ Hebrew dictionary misses (LLM fallback)
- ✅ **Error handling** (3 tests, updated)
  - Propagates AppError on validation failure
  - Propagates AppError on forbidden generic
  - Wraps unexpected errors in AppError
- ✅ Telemetry validation

### Test Results:
```
PASS tests/translatePart.spec.js (21 tests)
PASS tests/cleanSearchBuilder.spec.js (14 tests)
───────────────────────────────────────────────
Tests:       35 passed, 35 total
Test Suites: 2 passed, 2 total
Time:        0.32s
```

---

## Files Changed

### Modified Files:

| File | Lines Changed | Description |
|------|---------------|-------------|
| `src/utils/translatePart.js` | ~245 lines (complete rewrite) | Added strict validation, retry logic, forbidden words |
| `src/utils/cleanSearchBuilder.js` | ~50 lines modified | Removed placeholder fallback, added error propagation, added safety checks |
| `tests/translatePart.spec.js` | ~265 lines (new file) | Comprehensive validation and no-placeholder tests |
| `tests/cleanSearchBuilder.spec.js` | ~20 lines modified | Updated error handling tests |

### Files Deleted:
- `test-hebrew-trace.js` (temporary test)
- `tests/cleanSearchBuilder-trace.test.js` (temporary test)
- `tests/hebrew-trace.test.js` (temporary test)
- `HEBREW-ASCII-FIX-REPORT.md` (preliminary report, superseded by this doc)

### Git Diff Summary:
```bash
# Modified
M  src/utils/translatePart.js
M  src/utils/cleanSearchBuilder.js
M  tests/cleanSearchBuilder.spec.js

# Added
A  tests/translatePart.spec.js
A  docs/clean-search-summary.md

# Deleted
D  HEBREW-ASCII-FIX-REPORT.md
D  test-hebrew-trace.js
D  tests/cleanSearchBuilder-trace.test.js
D  tests/hebrew-trace.test.js
```

---

## Flow Diagram

### Before (With Placeholders):
```
User Query (Hebrew, not in dict)
  ↓
processUserQuery()
  ↓ dictionary miss
translatePartToEnglish()  [No validation]
  ↓ returns Hebrew or "part"
buildCleanSearch()
  ↓ toAscii(Hebrew) → empty
  ↓ safePart = empty || 'part'  ❌ PLACEHOLDER
  ↓
cleanSearch = "BMW X5 2020 part"  ❌ GENERIC PLACEHOLDER
```

### After (Strict Validation):
```
User Query (Hebrew, not in dict)
  ↓
[TRACE:HEB-MISS:ENTER]
  ↓
processUserQuery()
  ↓ dictionary miss
[TRACE:HE-DICT-MISS]
  ↓
translatePartToEnglish()
  ↓
[TRACE:HEB-MISS:LLM:REQ]
  ↓
callLLM() [Attempt 1]
  ↓
[TRACE:HEB-MISS:LLM:RESP]
  ↓
validateTranslation()  [ASCII, length, forbidden, Hebrew]
  ↓
[TRACE:HEB-MISS:VALID] {valid: false, reason: "..."}
  ↓
callLLM() [Attempt 2 - stricter prompt]
  ↓
validateTranslation()
  ↓
  ├─ valid: true → return English part
  │    ↓
  │  [TRACE:HEB-MISS:OUT]
  │    ↓
  │  buildCleanSearch()
  │    ↓
  │  [TRACE:PART-ASSIGN]
  │    ↓
  │  cleanSearch = "BMW X5 2020 brake pads"  ✅ VALIDATED ENGLISH
  │
  └─ valid: false → throw AppError('TRANSLATION_FAILED')  ❌ EXPLICIT ERROR
```

---

## Debug Trace Logs

All `[TRACE:HEB-MISS:*]` logs are now guarded behind an environment variable:

```bash
# Enable trace logs
CLEAN_SEARCH_TRACE=1 npm start

# Disable trace logs (default, production-safe)
npm start
```

**Trace Log Points:**
- `[TRACE:HEB-MISS:ENTER]` - Entry point for Hebrew dict-miss
- `[TRACE:HEB-MISS:LLM:REQ]` - LLM request with context
- `[TRACE:HEB-MISS:LLM:RESP]` - Raw LLM response (attempt 1 or 2)
- `[TRACE:HEB-MISS:VALID]` - Validation result
- `[TRACE:HEB-MISS:OUT]` - Final validated output
- `[TRACE:HE-DICT-MISS]` - Dictionary miss detected
- `[TRACE:HE-TRANSLATED]` - Translation validated
- `[TRACE:PART-ASSIGN]` - Part assigned to cleanSearch

**Production:** Traces are disabled by default. No noisy console logs in production.

---

## Next Steps

### Recommended Improvements:

1. **Telemetry Dashboard**
   - Track validation failure rates
   - Monitor retry success rates
   - Identify commonly mistranslated Hebrew terms

2. **Dictionary Expansion**
   - Add frequently-failed Hebrew terms to `partsDictionary.js`
   - Reduce LLM dependency for common parts

3. **Diacritic Normalization**
   - Normalize Hebrew diacritics (niqqud) before dictionary lookup
   - Example: `מָסְנָן` → `מסנן`

4. **Multi-Language Support**
   - Extend validation to other non-English languages (Arabic, Russian, Chinese)
   - Unified validation framework

5. **Error Handling in Controller**
   - Catch `TRANSLATION_FAILED` errors in `MarketplacesController`
   - Return user-friendly message: "Unable to translate part name. Please use English."

6. **Rate Limiting**
   - Track LLM retry attempts per user/session
   - Prevent abuse of retry mechanism

---

## Acceptance Criteria – All Met ✅

- [x] For Hebrew dictionary-miss inputs, API never returns Hebrew in `parts.part` or `translated`
- [x] API never returns "part" or other generic placeholders
- [x] `cleanSearch` contains validated English part name
- [x] Logs show `[TRACE:HEB-MISS:*]` entries during Hebrew dict-miss flow
- [x] All tests pass (35/35)
- [x] Validation throws explicit errors instead of silent fallbacks
- [x] LLM output validated for: ASCII-only, no Hebrew, length 2-40, no forbidden words
- [x] Retry logic implemented with stricter prompt and higher temperature
- [x] Vehicle context (maker/model/year) passed to LLM for better translation

---

## Conclusion

The clean search pipeline now enforces **zero tolerance for placeholders**. All Hebrew dictionary-miss scenarios result in either:

1. **Valid English translation** (validated by strict rules), or
2. **Explicit error** (`AppError`) with clear reason

This eliminates ambiguous "part" results and ensures users receive meaningful search terms or clear error messages.

**Status**: ✅ **COMPLETE** – All acceptance criteria met, tests passing, documentation delivered.

---

## Commit Message

```
feat(clean-search): enforce strict English-only translation with zero placeholders

Root cause: Multiple fallback points allowed placeholder "part" and Hebrew
passthrough when LLM translation failed or returned invalid output.

Changes:
- src/utils/translatePart.js: Complete rewrite with strict validation
  - ASCII-only, no Hebrew, length 2-40, forbidden words blacklist
  - Retry logic with stricter prompt and vehicle context
  - Throws AppError on validation failure (no silent fallbacks)
  
- src/utils/cleanSearchBuilder.js: Removed placeholder fallbacks
  - Removed || 'part' fallback in buildCleanSearch
  - Propagate translation errors instead of returning empty string
  - Added final Hebrew safety check on cleanSearch output
  
- tests/translatePart.spec.js: New comprehensive test suite
  - 21 tests covering validation, retry, errors, no-placeholder guarantee
  
- tests/cleanSearchBuilder.spec.js: Updated error handling tests
  - Now expects AppError propagation instead of placeholder fallbacks

Validation rules:
- ASCII only (/^[\x20-\x7E]+$/)
- No Hebrew (/[\u0590-\u05FF]/)
- Length: 2-40 characters
- Forbidden: part, item, component, accessory, spare part, auto part, car part

Trace logs: [TRACE:HEB-MISS:ENTER/REQ/RESP/VALID/OUT], [TRACE:PART-ASSIGN]

Tests: 35/35 passing (translatePart: 21, cleanSearchBuilder: 14)

Fixes: Hebrew dictionary-miss now returns validated English or throws explicit error
```

---

**Generated**: October 8, 2025  
**Document Version**: 1.1.0 (Final - Production Ready)  
**Total Test Coverage**: 35 tests (100% pass rate)  
**Status**: ✅ **VERIFIED & PRODUCTION-READY**

### Verification Checklist:
- [x] Safety greps passed (no placeholder fallbacks)
- [x] All tests passing (35/35)
- [x] Trace logs guarded behind `CLEAN_SEARCH_TRACE=1`
- [x] Dead code removed/commented
- [x] No Hebrew can appear in cleanSearch output
- [x] LLM returns validated English or throws explicit error
- [x] No silent fallbacks to generic "part"

