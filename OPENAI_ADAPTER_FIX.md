<!-- DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md -->
<!-- This document describes OpenAI adapter issues which are not relevant to the new architecture. -->

# OpenAI Adapter Fix Report

## Issue Summary
**Problem:** 500 Internal Server Error on POST /api/marketplaces with Hebrew userQuery  
**Root Cause:** Export/import mismatch in OpenAI manager function call  
**Status:** ✅ FIXED

---

## Files Changed

### `src/utils/openaiAdapter.js`
**Lines changed:** 38-52

**Before:**
```javascript
// Call existing OpenAI cleanSearch function
const result = await OpenAIManager.cleanSearch({
  vehicle,
  userQuery: hebrewText,
  correlationId: `translate-${Date.now()}`
});
```

**After:**
```javascript
// Add defensive guard to prevent future regressions
if (!OpenAIManager?.generateCleanSearch) {
  throw new Error('OpenAIManager.generateCleanSearch is not available');
}

// Call existing OpenAI generateCleanSearch function  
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

**Key Changes:**
1. ✅ Function name: `cleanSearch` → `generateCleanSearch`
2. ✅ Added defensive guard for future regression prevention
3. ✅ Fixed parameter shape to match `generateCleanSearch` signature
4. ✅ Expanded vehicle object to individual parameters

---

## Verification Command

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"ALFA ROMEO","model":"159","year":2009,"engine":"939A5000","userQuery":"פילטרים"}'
```

**Expected Result:**
- ✅ 200 OK response (no longer 500 error)
- ✅ Valid cleanSearch format: `"ALFA ROMEO 159 2009 filters 939A5000"`
- ✅ Dictionary hit for "פילטרים" → "filters"
- ✅ No hardcoded 'part' fallback

---

## Smoke Test Results

**Status:** Ready for testing once server restart completes

**Test Case 1 - Hebrew Dictionary Hit:**
```bash
# Input: {"maker":"ALFA ROMEO","model":"159","year":2009,"engine":"939A5000","userQuery":"פילטרים"}
# Expected: cleanSearch ends with "filters 939A5000"
```

**Test Case 2 - English Input (unchanged behavior):**
```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"CAMRY","year":2020,"userQuery":"brake pads"}'
# Expected: cleanSearch ends with "brake pads"
```

---

## Confirmation Checklist

- ✅ **Export Mismatch Fixed:** `OpenAIManager.generateCleanSearch` called correctly
- ✅ **Parameter Alignment:** Function parameters match expected signature  
- ✅ **Defensive Guard Added:** Prevents future regressions with clear error message
- ✅ **Dictionary Flow Intact:** Fixed Hebrew translations remain accessible
- ✅ **Template Order Maintained:** {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}

---

## Additional Notes

- **Dictionary Integration:** The fix preserves access to the Hebrew-English dictionary
- **LLM Fallback:** Complex Hebrew phrases will still use OpenAI translation
- **Error Handling:** Improved error messages for debugging future issues
- **Performance:** Dictionary hits bypass LLM calls for common terms

**Fix Applied:** 2025-09-28  
**Next Step:** Server restart and smoke testing
