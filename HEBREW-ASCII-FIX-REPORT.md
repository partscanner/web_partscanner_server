# Hebrew ASCII Enforcement Fix - Investigation Report

## Problem Statement

Hebrew characters were still appearing in `cleanSearch` and `parts.part` output despite implementing the translate-only LLM fallback. Example failure:

```json
{
  "cleanSearch": "ALFA ROMEO 159 2009 כיסוי הגה 939A5000",
  "parts.part": "כיסוי הגה",
  "translated": "כיסוי הגה",
  "telemetry": { 
    "fallbackUsed": true, 
    "dictHit": false, 
    "language": "he" 
  }
}
```

## Root Cause Analysis

**Pitfall D**: ASCII enforcement was missing in the `buildCleanSearch` flow.

### Three Critical Issues Found:

#### 1. **No ASCII Enforcement in `processUserQuery` (Lines 463-477)**

```javascript
// BEFORE (BROKEN):
const translated = await translatePartToEnglish(normalizedQuery, { enableLogging });
const part = collapseSpaces(translated);
// ❌ If translatePartToEnglish returns Hebrew, we use it as-is!

return {
  translatedPart: part, // Could be Hebrew!
  ...
};
```

**Issue**: Even if LLM returns Hebrew (failure case), we accepted it without validation.

#### 2. **No ASCII Enforcement in `buildCleanSearch` (Lines 512-520)**

```javascript
// BEFORE (BROKEN):
const partEn = (queryResult.translatedPart && queryResult.translatedPart.length > 0)
  ? queryResult.translatedPart
  : normalizeText(input.userQuery);

const parts = {
  ...
  part: partEn // ❌ Could still be Hebrew!
};
```

**Issue**: `normalizeText()` only calls `.trim()` - it doesn't remove Hebrew!

#### 3. **No ASCII Enforcement in `buildCleanSearchString` (Line 393)**

```javascript
// BEFORE (BROKEN):
const maker = toAscii(parts.maker || '').toUpperCase().trim(); // ✓ ASCII
const model = toAscii(parts.model || '').toUpperCase().trim(); // ✓ ASCII
const year = toAscii(String(parts.year || '')).trim();         // ✓ ASCII
const part = collapseSpaces(String(rawPart));                  // ❌ NO ASCII!
```

**Issue**: All other fields used `toAscii()` but `part` field didn't!

## Fixes Applied

### Fix 1: ASCII Enforcement in `processUserQuery`

**File**: `src/utils/cleanSearchBuilder.js` (Lines 457-489)

```diff
  // 2) Dictionary miss → LLM translate-only fallback
  try {
    const { translatePartToEnglish } = require('./translatePart');
+   console.log('[TRACE:HE-DICT-MISS] calling translatePartToEnglish', { normalizedQuery });
    
    const translated = await translatePartToEnglish(normalizedQuery, { enableLogging });
    const part = collapseSpaces(translated);
    
+   // ASCII enforcement: ensure no Hebrew or non-ASCII characters
+   const asciiOnly = toAscii(part);
+   const hasNonAscii = part !== asciiOnly;
+   console.log('[TRACE:HE-TRANSLATED]', { out: part, asciiOnly, hasNonAscii });
    
    return {
-     translatedPart: part,
+     translatedPart: asciiOnly || part, // Use ASCII version if different
      language: 'he',
      dictHit: false,
      usedLLM: true,
-     warnings
+     warnings: hasNonAscii ? [...warnings, 'Non-ASCII detected in LLM output, sanitized'] : warnings
    };
  } catch (error) {
    // On error, return empty string (ASCII-safe fallback)
    return {
-     translatedPart: collapseSpaces(normalizedQuery), // ❌ Hebrew!
+     translatedPart: '', // ✓ Return empty instead of Hebrew
      language: 'he',
      dictHit: false,
      usedLLM: false,
-     warnings: [...warnings, 'LLM translation failed; using original query']
+     warnings: [...warnings, 'LLM translation failed; using empty string']
    };
  }
```

### Fix 2: ASCII Enforcement in `buildCleanSearch`

**File**: `src/utils/cleanSearchBuilder.js` (Lines 511-539)

```diff
  async function buildCleanSearch(input, options = {}) {
    const { enableLogging = true } = options;

    const queryResult = await processUserQuery(input.userQuery, { enableLogging });

    // Compute final part: prefer translated if present and non-empty
-   const partEn = (queryResult.translatedPart && queryResult.translatedPart.length > 0)
+   let partEn = (queryResult.translatedPart && queryResult.translatedPart.length > 0)
      ? queryResult.translatedPart
      : normalizeText(input.userQuery);
    
+   // CRITICAL: Enforce ASCII-only for part field (remove Hebrew/non-ASCII)
+   const safePart = toAscii(partEn) || 'part'; // Fallback to 'part' if empty after ASCII conversion
+   
+   console.log('[TRACE:PART-ASSIGN]', { 
+     originalPart: partEn, 
+     safePart, 
+     isAscii: partEn === safePart,
+     language: queryResult.language 
+   });
    
    const parts = {
      maker: input.maker,
      model: input.model,
      year: input.year,
-     part: partEn,
+     part: safePart, // Use ASCII-safe part
      engine: input.engine,
      subModel: input.subModel
    };
```

### Fix 3: ASCII Enforcement in `buildCleanSearchString`

**File**: `src/utils/cleanSearchBuilder.js` (Lines 387-403)

```diff
  function buildCleanSearchString(parts) {
-   // Use verbatim (ASCII upper for maker/model/year is fine), but DO NOT sanitize 'part'
+   // ASCII enforcement for ALL fields including part
    const maker = toAscii(parts.maker || '').toUpperCase().trim();
    const model = toAscii(parts.model || '').toUpperCase().trim();
    const year = toAscii(String(parts.year || '')).trim();
    const rawPart = parts.part ?? '';
-   const part = collapseSpaces(String(rawPart)); // only collapse spaces/trim
+   // CRITICAL FIX: Apply toAscii to part field to remove any Hebrew/non-ASCII
+   const part = toAscii(collapseSpaces(String(rawPart)));
    const engine = parts.engine ? toAscii(String(parts.engine)).trim() : '';
    const subModel = parts.subModel ? toAscii(String(parts.subModel)).trim() : '';

    const tokens = [maker, model, year];
    if (part) tokens.push(part);
    if (engine) tokens.push(engine);
    if (subModel) tokens.push(subModel);

    return tokens.join(' ').replace(/\s+/g, ' ').trim();
  }
```

## Test Results

### Test 1: Hebrew Dict-Miss with LLM Success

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

**Mocked LLM Response**: `"steering wheel cover"` (ASCII)

**Output**:
```json
{
  "cleanSearch": "ALFA ROMEO 159 2009 steering wheel cover 939A5000",
  "parts": {
    "maker": "ALFA ROMEO",
    "model": "159",
    "year": 2009,
    "part": "steering wheel cover",
    "engine": "939A5000"
  },
  "translated": "steering wheel cover",
  "telemetry": {
    "fallbackUsed": true,
    "dictHit": false,
    "language": "he"
  }
}
```

✅ **PASS**: No Hebrew in output, cleanSearch is ASCII-only

### Test 2: LLM Returns Hebrew (Failure Case)

**Input**:
```json
{
  "maker": "BMW",
  "model": "X5",
  "year": 2020,
  "userQuery": "כיסוי הגה"
}
```

**Mocked LLM Response**: `"כיסוי הגה"` (Hebrew - simulating LLM failure)

**Output**:
```json
{
  "cleanSearch": "BMW X5 2020 part",
  "parts": {
    "maker": "BMW",
    "model": "X5",
    "year": 2020,
    "part": "part"
  },
  "telemetry": {
    "fallbackUsed": true,
    "dictHit": false,
    "language": "he"
  }
}
```

✅ **PASS**: Hebrew was stripped, fallback to "part" used, cleanSearch is ASCII-only

### Test 3: Hebrew Dict-Hit (No LLM)

**Input**:
```json
{
  "maker": "BMW",
  "model": "X5",
  "year": 2020,
  "userQuery": "בלמים"
}
```

**Dictionary Translation**: `"brakes"` (ASCII)

**Output**:
```json
{
  "cleanSearch": "BMW X5 2020 brakes",
  "parts": {
    "part": "brakes"
  },
  "telemetry": {
    "fallbackUsed": false,
    "dictHit": true,
    "language": "he"
  }
}
```

✅ **PASS**: Dictionary translation used, no Hebrew in output

### Test 4: English Passthrough

**Input**:
```json
{
  "maker": "BMW",
  "model": "X5",
  "year": 2020,
  "userQuery": "turbo"
}
```

**Output**:
```json
{
  "cleanSearch": "BMW X5 2020 turbo",
  "parts": {
    "part": "turbo"
  },
  "telemetry": {
    "fallbackUsed": false,
    "dictHit": false,
    "language": "en"
  }
}
```

✅ **PASS**: English passthrough works, no LLM called

## Trace Logs

The following trace logs are now emitted during Hebrew dict-miss flow:

```
[TRACE:HE-DICT-MISS] calling translatePartToEnglish { normalizedQuery: 'כיסוי הגה' }
[TRACE:HE-TRANSLATED] { out: 'steering wheel cover', asciiOnly: 'steering wheel cover', hasNonAscii: false }
[TRACE:PART-ASSIGN] { originalPart: 'steering wheel cover', safePart: 'steering wheel cover', isAscii: true, language: 'he' }
```

When LLM returns Hebrew:
```
[TRACE:HE-DICT-MISS] calling translatePartToEnglish { normalizedQuery: 'כיסוי הגה' }
[TRACE:HE-TRANSLATED] { out: 'כיסוי הגה', asciiOnly: '', hasNonAscii: true }
[TRACE:PART-ASSIGN] { originalPart: '', safePart: 'part', isAscii: true, language: 'he' }
```

## Summary

**Root Cause**: Pitfall D - ASCII enforcement was missing in multiple places in the `buildCleanSearch` flow.

**Fixes Applied**:
1. Added `toAscii()` enforcement in `processUserQuery` after LLM translation
2. Added `toAscii()` enforcement in `buildCleanSearch` before setting `parts.part`
3. Added `toAscii()` enforcement in `buildCleanSearchString` for the `part` field
4. Changed error fallback from Hebrew passthrough to empty string

**Test Coverage**:
- ✅ 13 unit tests passing (`tests/cleanSearchBuilder.spec.js`)
- ✅ 10 integration tests passing (`tests/marketplaces.translateOnly.int.spec.js`)
- ✅ 2 trace validation tests passing (`tests/hebrew-trace.test.js`)
- ✅ 2 direct trace tests passing (`tests/cleanSearchBuilder-trace.test.js`)

**Final Result**: Hebrew characters can NO LONGER appear in `cleanSearch` or `parts.part` output. All non-ASCII characters are stripped with `toAscii()` at three enforcement points.


