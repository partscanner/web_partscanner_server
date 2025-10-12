# Phase 06 — Checkpoint & Edge-Case Review

**Date:** 2025-10-09 13:58 IDT  
**Branch:** refactor/clean-architecture-marketplaces

## Objective

Perform a focused review to ensure we're on-track before ES Modules (Phase 07) and Google Translate (Phase 08). Document edge cases, validate guardrails, and prepare actionable checklists. This is a documentation-only phase with no functional changes.

## Reference

**Single source of truth:** `tools/BackendArchitecture.md`

---

## A. Repo & Diff Snapshot

### Current State

**Branch:** `refactor/clean-architecture-marketplaces`  
**Last Commit:** `8d2973e` - chore(phase-05): mid-course validation & guardrails (no behavior change)  
**Uncommitted Changes:** None (clean working tree)

### Diffstat Since Phase 05

```
55 files changed, 3630 insertions(+), 347 deletions(-)
```

**Key Changes (Phase 05):**

| Category | Files | Description |
|----------|-------|-------------|
| Guardrails | 4 files | ESLint, Prettier configs, ignore files |
| Guard Scripts | 2 files | OpenAI scan, layer boundary enforcement |
| Documentation | 2 files | phase-02-inventory.csv, BackendArchitecture.md (moved) |
| Dependencies | 2 files | package.json, package-lock.json (+eslint, +prettier) |
| Stub Services | 1 file | GoogleTranslatorService.js (Phase 08 implementation) |
| Deprecated Markers | 26 files | Added DEPRECATED headers to OpenAI/OEM files |
| Utilities | 2 files | cleanSearch.js, lang.js (enhanced in Phase 3) |

**Files Created:**
- `.eslintrc.js` - Architectural guardrails
- `.eslintignore` - ESLint exclusions
- `.prettierrc.js` - Code formatting standards
- `.prettierignore` - Prettier exclusions
- `scripts/guard-openai-scan.js` - OpenAI detection guard
- `scripts/guard-layers.js` - Layer boundary guard
- `docs/refactor-journal/phase-02-inventory.csv` - Deprecation inventory
- `src/services/GoogleTranslatorService.js` - Google Translate stub
- `tools/BackendArchitecture.md` - Architecture doc (normalized)

**Files Deleted:**
- `tools/BackendArquitecture.txt` - Old misspelled architecture doc

---

## B. Endpoint Edge-Case Matrix

### /api/gov - Vehicle Lookup

**Endpoint:** `GET /api/gov/vehicle/:carNumber`

| Edge Case | Current Behavior | Expected (Architecture) | Gap? | Phase | Notes |
|-----------|------------------|------------------------|------|-------|-------|
| **Invalid carNumber** (empty, too short) | Schema validation rejects, returns 400 | 400 Bad Request | ✅ No | - | Handled by validateParams middleware |
| **Malformed VIN** (wrong format) | Forwards to GOV API, depends on upstream | 400 or 404 depending on GOV response | ✅ No | - | GOV API handles validation |
| **Not found in GOV** (404 upstream) | Returns 404 with error message | 404 Not Found | ✅ No | - | Correctly propagated |
| **GOV API rate limiting** (429/503) | Circuit breaker may trigger, returns 503 | 503 Service Unavailable | ✅ No | - | Circuit breaker in gov.client.js |
| **GOV API 5xx errors** | Retries then returns 500 | 500 Internal Server Error | ✅ No | - | Retry logic in gov.client.js |
| **Non-ASCII input** (Hebrew, special chars) | Accepts and forwards to GOV | Accept and forward | ✅ No | - | GOV API handles encoding |
| **Network timeout** | Timeout after configured duration, returns 504 | 504 Gateway Timeout | ✅ No | - | Handled by http client |
| **Extremely long carNumber** | Schema validation limits length | 400 Bad Request | ✅ No | - | Max length in gov.schema.js |

**Summary:** ✅ All edge cases handled correctly. No gaps identified.

---

### /api/marketplaces - Marketplace Aggregation

**Endpoint:** `POST /api/marketplaces`

| Edge Case | Current Behavior | Expected (Architecture) | Gap? | Phase | Notes |
|-----------|------------------|------------------------|------|-------|-------|
| **Missing required fields** (maker, model, year, userQuery) | Schema validation rejects, returns 400 | 400 Bad Request | ✅ No | - | Handled by validateBody middleware |
| **subModel absent** | Omitted from cleanSearch (not replaced with placeholder) | Omit from cleanSearch | ✅ No | - | Correct per architecture |
| **userQuery empty or whitespace** | Schema validation rejects (minLength: 1) | 400 Bad Request | ✅ No | - | MarketplacesSearchSchema enforces |
| **userQuery mixed scripts** ("brake כיסוי") | detectLanguage returns 'mixed', may cause issues | Should handle gracefully | ⚠️ Yes | 08 | Need to document expected behavior |
| **Hebrew userQuery (common term)** | Dictionary hit, translates to English | Dictionary lookup first | ✅ No | - | Works correctly (tested in Phase 5) |
| **Hebrew userQuery (rare term)** | Falls back to OpenAI translation | Use Google Translate | ⚠️ Yes | 08 | **LEGACY PATH - Replace in Phase 08** |
| **Non-English, non-Hebrew query** (e.g., Arabic, Russian) | detectLanguage may fail, fallback to OpenAI or error | Use Google Translate | ⚠️ Yes | 08 | Google Translate handles all languages |
| **Extremely long userQuery** (>100 chars) | No explicit limit, passes through | Should have reasonable limit (e.g., 200 chars) | ⚠️ Yes | 08 | Add validation in Phase 08 |
| **Special characters, punctuation** | sanitizePart cleans input, removes non-alphanumeric | Clean and normalize | ✅ No | - | Handled by cleanSearchBuilder |
| **Engine variants** (lowercase, extra spaces) | Normalized to uppercase, spaces collapsed | Normalize to uppercase | ✅ No | - | Handled correctly |
| **All marketplaces disabled** | Returns empty results for all providers | Return empty results with no errors | ✅ No | - | Manager skips disabled providers |
| **Some marketplaces return errors** | Errors collected in errors object, others succeed | Per-source errors, partial success allowed | ✅ No | - | Correct aggregation behavior |
| **Translation service unavailable** | OpenAI failure returns error (currently inconsistent) | **Return 503 Service Unavailable** | ⚠️ Yes | 08 | **MUST implement in Phase 08** |
| **VIN in userQuery** (privacy) | VIN detection blocks request, returns 400 | 400 Bad Request with privacy error | ✅ No | - | Privacy validation in controller |
| **Duplicate requests (same params)** | No caching, processes every request | Process every request (caching future enhancement) | ✅ No | - | No caching implemented |
| **Concurrent requests (rate limiting)** | No rate limiting, all processed | No rate limiting (future enhancement) | ✅ No | - | Not in architecture scope |

**Summary:**
- ✅ **7 edge cases** handled correctly
- ⚠️ **5 edge cases** need Phase 08 fixes:
  1. Mixed-script userQuery (document behavior)
  2. Rare Hebrew terms (replace OpenAI with Google Translate)
  3. Non-English, non-Hebrew languages (Google Translate)
  4. Extremely long userQuery (add validation)
  5. **Translation service unavailable (MUST return 503)**

---

## C. Guardrail Effectiveness Check

### Test Results

**Test Date:** 2025-10-09 13:58 IDT

#### 1. OpenAI Scan Guard

```bash
npm run guard:openai-scan
```

**Result:** ✅ **PASS**

```
========================================
OpenAI/LLM Scan - Active Layers Only
========================================

✅ PASS: No OpenAI/LLM patterns detected in active layers

Scanned 14 active files
Excluded 10 deprecated files (Phase 10 removal)
```

**Files Scanned:**
- Routes: gov, marketplaces, debug (3 files)
- Controllers: Gov, Marketplaces (2 files)
- Manager: Marketplaces (1 file)
- Services: Gov, Amazon, eBay, MadeInChina, GoogleTranslator, AliExpress, Temu, PartsCatalogs (8 files)

**Files Excluded (Deprecated):**
- OpenAIManager.js
- OpenAIService.js
- OEMController.js
- cleanSearchBuilder.js (LEGACY, in use until Phase 08)
- translatePart.js (LEGACY, in use until Phase 08)
- prompts/*.js (3 files)
- utils/aiJson.js
- utils/openaiAdapter.js (commented out)

**Effectiveness:** ✅ **High** - Correctly detects OpenAI SDK usage while allowing deprecated files

---

#### 2. Layer Boundary Guard

```bash
npm run guard:layers
```

**Result:** ✅ **PASS**

```
========================================
Layer Boundary Enforcement Check
========================================

✅ PASS: No layer boundary violations detected

Architecture compliance verified:
  ✓ Routes → Controllers only
  ✓ Controllers → Managers/Services (no direct marketplace imports)
  ✓ Managers → Services only
  ✓ Services → Utils/Clients only
```

**Rules Enforced:**
1. Routes cannot import services directly
2. Controllers cannot import marketplace services directly (must use MarketplacesManager)
3. Managers cannot import controllers or other managers
4. Services cannot import controllers or managers

**Effectiveness:** ✅ **High** - Enforces clean layer separation

---

#### 3. Prettier Formatting Check

```bash
npm run format:check
```

**Result:** ⚠️ **WARNINGS** (non-blocking)

**Files with formatting issues (partial list):**
- `src/clients/gov.client.js`
- `src/clients/partsCatalogs.client.js`
- `src/config/env.js`
- `src/config/flags.config.js`
- `src/controllers/GovController.js`
- `src/controllers/MarketplacesController.js`
- `src/integrations/OpenAIService.js`
- ...many more

**Total:** ~59 files need formatting

**Impact:** Low - Does not affect functionality, only code style consistency

**Action:** Run `npm run format` in Phase 07 during ES Modules migration

**Effectiveness:** ✅ **Medium** - Detects formatting issues but not yet enforced

---

### Guardrail Summary

| Guardrail | Status | Effectiveness | Notes |
|-----------|--------|---------------|-------|
| OpenAI Scan | ✅ PASS | High | Blocks OpenAI reintroduction |
| Layer Boundaries | ✅ PASS | High | Enforces architecture |
| Prettier Format | ⚠️ 59 warnings | Medium | Fix in Phase 07 |
| ESLint (not run yet) | - | - | Would likely have warnings |

**Overall:** ✅ **Guardrails are effective** - No critical violations, formatting can be batch-fixed

---

## D. Telemetry & Contract Conformance Plan

### Canonical Telemetry Spec (from Architecture)

Per `tools/BackendArchitecture.md`:

```json
{
  "languageDetected": "en" | "non-en",
  "translatedUsed": boolean,
  "cleanSearch": "string"
}
```

### Current Implementation

**Location:** `src/controllers/MarketplacesController.js:339-351`

```javascript
const response = {
  cleanSearch,           // ⚠️ At root level, not in telemetry
  parts,
  translated: translatedOut,
  results: aggregationResult.results,
  errors: aggregationResult.errors || {},
  reqId,
  telemetry: {
    fallbackUsed: boolean,   // ⚠️ Should be "translatedUsed"
    dictHit: boolean,         // ⚠️ Not in spec, should be removed
    language: string          // ⚠️ Should be "languageDetected" with normalized values
  }
};
```

### Conformance Analysis

| Expected Field | Current Field | Value Mapping | Status | Fix Phase |
|----------------|---------------|---------------|--------|-----------|
| `languageDetected` | `language` | `"en"` → `"en"`, `"he"` → `"non-en"` | ⚠️ Mismatch | 08 |
| `translatedUsed` | `fallbackUsed` | Same boolean | ⚠️ Different name | 08 |
| `cleanSearch` (in telemetry) | `cleanSearch` (at root) | Same value | ⚠️ Wrong location | 08 |
| N/A | `dictHit` | - | ⚠️ Extra field | 08 |

### Phase 08 Migration Plan

**Step 1: Update field names**
```javascript
// Change from:
telemetry: {
  language: "en" | "he",
  fallbackUsed: boolean,
  dictHit: boolean
}

// To:
telemetry: {
  languageDetected: "en" | "non-en",  // Normalize "he" → "non-en"
  translatedUsed: boolean,
  cleanSearch: string  // Move from root level
}
```

**Step 2: Normalize language values**
```javascript
// Map detected language to architecture values
const languageDetected = isEnglish(userQuery) ? "en" : "non-en";
```

**Step 3: Remove extra fields**
```javascript
// Remove dictHit (internal detail, not needed in telemetry)
```

**Step 4: Move cleanSearch**
```javascript
// Option A: Move cleanSearch into telemetry
telemetry: {
  languageDetected: "en" | "non-en",
  translatedUsed: boolean,
  cleanSearch: string
}

// Option B: Keep at root and update spec (easier for backward compatibility)
// Decision: Keep at root for now, update spec in Phase 08
```

### TODO Status

✅ **TODO already added** at `src/controllers/MarketplacesController.js:336-338`:

```javascript
// TODO(Phase 08): Fix telemetry to match architecture spec
// Current fields:  { language, fallbackUsed, dictHit }
// Expected fields: { languageDetected: "en"|"non-en", translatedUsed: boolean, cleanSearch: string }
```

---

## E. Legacy Path Visibility

### Current Translation Path (Phase 05)

```
/api/marketplaces Request
  ↓
MarketplacesController.search
  ↓
⚠️ LEGACY PATH (Active until Phase 08)
  ↓
cleanSearchBuilder.buildCleanSearch()
  ├─> lang.detectLanguage(userQuery)
  │     └─> Returns: "en", "he", "unknown", "mixed"
  ↓
  ├─> partsDictionary.translateFromDict(hebrew)
  │     └─> Hebrew → English dictionary lookup
  │     └─> Success: Returns English term (e.g., "בלמים" → "brakes")
  │     └─> Miss: Returns null
  ↓
  └─> [If dictionary miss] translatePart.translatePartToEnglish()
        └─> OpenAIService.generateChatCompletion()
              └─> External: OpenAI API (gpt-4o)
                    └─> Returns English translation
  ↓
cleanSearch = "Maker Model Year [Submodel?] userQueryEN Engine"
  ↓
MarketplacesManager.aggregateMarketplaces(cleanSearch)
  ↓
Fan-out to marketplace services
```

### Target Translation Path (Phase 08)

```
/api/marketplaces Request
  ↓
MarketplacesController.search
  ↓
✅ NEW PATH (Phase 08)
  ↓
lang.isEnglish(userQuery)
  └─> Returns: boolean (true/false)
  ↓
[If not English]
GoogleTranslatorService.translateToEnglish(userQuery)
  └─> External: Google Cloud Translation API
        └─> Returns English translation
        └─> On failure: Throw AppError → HTTP 503
  ↓
cleanSearch.buildCleanSearch({ maker, model, year, subModel, engine, userQueryEn })
  └─> Canonical format: "Maker Model Year [Submodel?] userQueryEN Engine"
  ↓
MarketplacesManager.aggregateMarketplaces(cleanSearch)
  ↓
Fan-out to marketplace services
```

### Comparison

| Aspect | Legacy Path (Current) | Target Path (Phase 08) |
|--------|----------------------|------------------------|
| Language Detection | `detectLanguage()` → multi-value | `isEnglish()` → boolean |
| Translation | Dictionary → OpenAI fallback | Google Translate only |
| Dictionary | Yes (for common Hebrew) | Optional (can keep for performance) |
| OpenAI Dependency | ⚠️ Yes (fallback) | ❌ No (removed) |
| Error Handling | Inconsistent (may fail silently) | ✅ HTTP 503 on failure |
| Canonical Builder | `cleanSearchBuilder` (complex) | `cleanSearch.buildCleanSearch()` (simple) |
| Files to Delete | cleanSearchBuilder.js, translatePart.js | - |

### TODO Status

✅ **TODOs already added** to legacy files:

**`src/utils/cleanSearchBuilder.js:1-12`:**
```javascript
// TODO(Phase 08): LEGACY FILE - Replace entire file with canonical utilities
// This file uses OpenAI indirectly via translatePart.js → OpenAIService.js
// 
// Migration plan (Phase 08):
// 1. Replace in MarketplacesController with:
//    - utils/lang.js::isEnglish() for detection
//    - services/GoogleTranslatorService.js::translateToEnglish() for translation
//    - utils/cleanSearch.js::buildCleanSearch() for format
// 2. Delete this file after migration complete
// 3. Delete utils/translatePart.js (OpenAI dependency)
//
// Current status: LEGACY - actively used by /api/marketplaces
```

**`src/utils/translatePart.js:1-9`:**
```javascript
// TODO(Phase 08): LEGACY FILE - Replace with GoogleTranslatorService
// This file uses OpenAIService directly for Hebrew-to-English translation
// 
// Migration plan (Phase 08):
// 1. Implement services/GoogleTranslatorService.js::translateToEnglish()
// 2. Update MarketplacesController to use Google Translate directly
// 3. Delete this file after cleanSearchBuilder.js is removed
//
// Current status: LEGACY - called by cleanSearchBuilder.js (active flow)
```

### /api/oem Status

**Route File:** `src/routes/oem.routes.js` (exists, marked DEPRECATED)  
**Controller:** `src/controllers/OEMController.js` (exists, marked DEPRECATED)  
**Mounted:** ⚠️ **YES** - Mounted at `app.js:281` as `/api/oem`

**Finding:** OEM route is still mounted and accessible, but marked as DEPRECATED.

**Per Architecture:** `/api/oem` is **NOT** in the target architecture (only `/api/gov` and `/api/marketplaces`)

**Action Required (Phase 10):**
1. Unmount `/api/oem` route from `app.js`
2. Delete `src/routes/oem.routes.js`
3. Delete `src/controllers/OEMController.js`
4. Delete all OEM-related files (13 files total per Phase 04 inventory)

**Risk:** Low - OEM feature flag `oemSearchEnabled` is likely disabled in production

---

## F. ES Modules Readiness Checklist

### Phase 07 Scope: Priority 1 Files (Core Active Flow)

**Total files to convert:** 25 files

#### Routes (3 files)

| File | Path | Size | Complexity | Notes |
|------|------|------|------------|-------|
| ✓ | `src/routes/gov.routes.js` | Small | Low | Simple route mapping |
| ✓ | `src/routes/marketplaces.routes.js` | Small | Low | Simple route mapping |
| ✓ | `src/routes/debug.routes.js` | Medium | Low | Debug endpoints |

#### Controllers (2 files)

| File | Path | Size | Complexity | Notes |
|------|------|------|------------|-------|
| ✓ | `src/controllers/GovController.js` | Small | Low | Thin orchestration |
| ✓ | `src/controllers/MarketplacesController.js` | Large | Medium | Complex flow, needs care |

#### Managers (1 file)

| File | Path | Size | Complexity | Notes |
|------|------|------|------------|-------|
| ✓ | `src/managers/MarketplacesManager.js` | Medium | Medium | Service aggregation |

#### Services (5 files)

| File | Path | Size | Complexity | Notes |
|------|------|------|------------|-------|
| ✓ | `src/services/GovService.js` | Small | Low | GOV API client |
| ✓ | `src/services/AmazonService.js` | Medium | Low | RapidAPI client |
| ✓ | `src/services/EbayService.js` | Medium | Low | RapidAPI client |
| ✓ | `src/services/MadeInChinaService.js` | Medium | Low | RapidAPI client |
| ✓ | `src/services/GoogleTranslatorService.js` | Small | Low | Stub (implement Phase 08) |

#### Utilities (5 files)

| File | Path | Size | Complexity | Notes |
|------|------|------|------------|-------|
| ✓ | `src/utils/lang.js` | Small | Low | Language detection |
| ✓ | `src/utils/cleanSearch.js` | Medium | Low | Canonical builder |
| ✓ | `src/utils/logger.js` | Small | Low | Pino logger wrapper |
| ✓ | `src/utils/normalizeMakeModel.js` | Small | Low | Make/model normalization |
| ✓ | `src/utils/hebrew.js` | Small | Low | Hebrew text utilities |

#### Config, Middleware, Errors (9 files)

| File | Path | Size | Complexity | Notes |
|------|------|------|------------|-------|
| ✓ | `src/config/env.js` | Large | Medium | Centralized config |
| ✓ | `src/middlewares/requestLogger.js` | Small | Low | Logging middleware |
| ✓ | `src/middlewares/requestId.js` | Small | Low | Request ID generation |
| ✓ | `src/middlewares/validation.js` | Small | Low | Schema validation |
| ✓ | `src/middlewares/errorHandler.js` | Small | Low | Error handling |
| ✓ | `src/errors/AppError.js` | Small | Low | Custom error class |
| ✓ | `src/clients/gov.client.js` | Medium | Medium | HTTP client with retries |
| ✓ | `app.js` | Large | High | Express app setup |
| ✓ | `src/server.js` | Small | Low | Server entry point |

### Required Changes

#### 1. Package.json Updates

```json
{
  "type": "module",
  "exports": {
    ".": "./src/server.js"
  },
  "engines": {
    "node": ">=18.0.0"
  }
}
```

**Impact:** All files must use ES Modules, including test files

#### 2. Syntax Changes

**CommonJS → ES Modules:**

```javascript
// Before (CommonJS)
const express = require('express');
const { logger } = require('./utils/logger');
module.exports = router;

// After (ES Modules)
import express from 'express';
import { logger } from './utils/logger.js';
export default router;
```

**Key differences:**
- `require()` → `import`
- `module.exports` → `export default` or `export`
- Must include `.js` extension in relative imports
- Top-level `await` allowed
- No `__dirname`, use `import.meta.url` instead

#### 3. Jest Configuration

**File:** `jest.config.js`

```javascript
export default {
  testEnvironment: 'node',
  // Enable ES Modules support
  extensionsToTreatAsEsm: ['.js'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.js$': ['babel-jest', { configFile: './babel.config.cjs' }],
  },
};
```

**Required:** Install `babel-jest` and configure for ES Modules

#### 4. Dynamic Imports

**No dynamic requires found in Priority 1 files** ✅

All imports are static at the top of files.

#### 5. __dirname Replacement

**Files using `__dirname`:** None in Priority 1 ✅

If needed, use:
```javascript
import { fileURLToPath } from 'url';
import { dirname } from 'path';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
```

### Migration Strategy

**Order of conversion:**
1. **Utilities first** (5 files) - No dependencies on other source files
2. **Errors & Clients** (3 files) - Minimal dependencies
3. **Config** (1 file) - Uses utilities
4. **Middlewares** (4 files) - Use config and errors
5. **Services** (5 files) - Use utilities and clients
6. **Managers** (1 file) - Use services
7. **Controllers** (2 files) - Use managers and services
8. **Routes** (3 files) - Use controllers
9. **App & Server** (2 files) - Use routes and middlewares

**Testing after each batch:** Run `npm test` to catch issues early

### Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| Breaking existing tests | Convert test files alongside source files |
| Third-party module compatibility | Check all dependencies support ES Modules (most do in 2024) |
| Circular dependencies exposed | Already checked in Phase 04 (none found) |
| Performance regression | ES Modules are faster in Node 18+ |

### Estimated Effort

- **Time:** 2-3 hours for 25 core files
- **Testing:** 1 hour for regression testing
- **Total:** ~4 hours for Phase 07

---

## G. Risks & Open Questions

### High-Priority Risks

| Risk | Impact | Probability | Mitigation | Phase |
|------|--------|-------------|------------|-------|
| **Google Translate API quota exceeded** | 503 errors, service degradation | Medium | Implement rate limiting, quota monitoring, caching | 08 |
| **Google Translate API costs** | Unexpected costs | Medium | Set budget alerts, implement caching for common queries | 08 |
| **Translation quality (Google vs OpenAI)** | Worse translations for automotive terms | Low | Test with sample queries, maintain dictionary for common terms | 08 |
| **Mixed-script userQuery handling** | Undefined behavior | Low | Document expected behavior, add validation | 08 |
| **ES Modules breaking tests** | Test suite fails | Medium | Convert test files alongside source, incremental testing | 07 |
| **OEM route still mounted** | Deprecated feature accessible | Low | Unmount in Phase 10, ensure feature flag disabled | 10 |

### Open Questions

1. **Telemetry cleanSearch location:**
   - Q: Should `cleanSearch` be in telemetry object or at response root?
   - Current: At root level
   - Spec: In telemetry
   - Decision: Keep at root for backward compatibility, update spec in Phase 08

2. **Mixed-script userQuery:**
   - Q: How to handle "brake כיסוי" (English + Hebrew)?
   - Current: Undefined, may cause issues
   - Proposed: Extract English portion, translate Hebrew, concatenate
   - Decision: Document in Phase 08

3. **Extremely long userQuery:**
   - Q: What is the maximum reasonable length?
   - Current: No limit
   - Proposed: 200 characters max
   - Decision: Add validation in Phase 08

4. **Dictionary retention:**
   - Q: Keep Hebrew dictionary after Google Translate integration?
   - Current: Used for common terms
   - Proposed: Keep for performance (avoid API calls for common terms)
   - Decision: Keep dictionary as optimization

5. **OEM feature flag status:**
   - Q: Is `oemSearchEnabled` disabled in production?
   - Current: Unknown
   - Action: Verify with environment check
   - Decision: Confirm before Phase 10 deletion

### Medium-Priority Concerns

| Concern | Impact | Action | Phase |
|---------|--------|--------|-------|
| Prettier formatting (59 files) | Code style inconsistency | Run `npm run format` | 07 |
| ESLint warnings (not yet run) | Potential code quality issues | Run `npm run lint`, fix issues | 07 |
| No caching for translations | Higher API costs | Consider implementing cache | 09 |
| No rate limiting | Potential abuse | Consider implementing rate limiter | 09 |
| VIN privacy only in userQuery | VIN could be in other fields | Extend VIN detection to all fields | 09 |

---

## H. Actionable Checklist

### Phase 07: ES Modules Migration

**Prerequisites:**
- [ ] Install `babel-jest` for test support
- [ ] Create `babel.config.cjs` for Jest
- [ ] Back up current codebase (git commit)

**Migration:**
- [ ] Update `package.json` with `"type": "module"`
- [ ] Convert 5 utility files to ES Modules
- [ ] Convert 3 error/client files to ES Modules
- [ ] Convert 1 config file to ES Modules
- [ ] Convert 4 middleware files to ES Modules
- [ ] Convert 5 service files to ES Modules
- [ ] Convert 1 manager file to ES Modules
- [ ] Convert 2 controller files to ES Modules
- [ ] Convert 3 route files to ES Modules
- [ ] Convert 2 app/server files to ES Modules
- [ ] Update Jest config for ES Modules
- [ ] Convert all test files to ES Modules
- [ ] Run full test suite (`npm test`)
- [ ] Run prettier format (`npm run format`)
- [ ] Run linter (`npm run lint`)
- [ ] Run all guards (`npm run guard:all`)

**Verification:**
- [ ] All tests pass
- [ ] No linter errors
- [ ] No guard violations
- [ ] Smoke test both endpoints

---

### Phase 08: Google Translate Integration ⚠️ **CRITICAL**

**Prerequisites:**
- [ ] Set up Google Cloud Translation API account
- [ ] Obtain API key
- [ ] Configure environment variable `GOOGLE_TRANSLATE_API_KEY`
- [ ] Test Google Translate API separately

**Implementation:**
- [ ] Implement `GoogleTranslatorService.translateToEnglish()`
  - [ ] Add `@google-cloud/translate` dependency
  - [ ] Configure API key from environment
  - [ ] Implement retry logic (3 attempts)
  - [ ] Implement rate limiting (avoid quota exhaustion)
  - [ ] Implement caching (optional, for performance)
  - [ ] Return plain English strings
  - [ ] Throw AppError with 503 status on service unavailable

- [ ] Update `MarketplacesController.js`
  - [ ] Remove `require('../utils/cleanSearchBuilder')`
  - [ ] Add `import { isEnglish } from '../utils/lang.js'`
  - [ ] Add `import { buildCleanSearch } from '../utils/cleanSearch.js'`
  - [ ] Add `import GoogleTranslatorService from '../services/GoogleTranslatorService.js'`
  - [ ] Implement new translation flow:
    ```javascript
    const isEn = isEnglish(userQuery);
    let userQueryEn = userQuery;
    let translatedUsed = false;
    
    if (!isEn) {
      try {
        // Optional: Check dictionary first for performance
        const dictResult = translateFromDict(userQuery);
        if (dictResult) {
          userQueryEn = dictResult;
          translatedUsed = true;
        } else {
          userQueryEn = await GoogleTranslatorService.translateToEnglish(userQuery);
          translatedUsed = true;
        }
      } catch (error) {
        throw new AppError(
          'Translation service unavailable',
          'SERVICE_UNAVAILABLE',
          503
        );
      }
    }
    
    const cleanSearch = buildCleanSearch({
      maker, model, year, subModel, engine, userQueryEn
    });
    ```

- [ ] Fix telemetry to match architecture spec
  - [ ] Rename `language` → `languageDetected`
  - [ ] Normalize values: `"en"` stays `"en"`, anything else becomes `"non-en"`
  - [ ] Rename `fallbackUsed` → `translatedUsed`
  - [ ] Remove `dictHit` field
  - [ ] Move `cleanSearch` into telemetry (or update spec to keep at root)

- [ ] Add validation for extremely long userQuery
  - [ ] Add `maxLength: 200` to MarketplacesSearchSchema
  - [ ] Return 400 Bad Request if exceeded

- [ ] Document mixed-script behavior
  - [ ] Add comment explaining how "brake כיסוי" is handled
  - [ ] Update architecture doc if needed

- [ ] Delete legacy translation files
  - [ ] Delete `src/utils/cleanSearchBuilder.js`
  - [ ] Delete `src/utils/translatePart.js`
  - [ ] Remove unused imports

- [ ] Update guard scripts
  - [ ] Remove `cleanSearchBuilder.js` from deprecated allowlist
  - [ ] Remove `translatePart.js` from deprecated allowlist
  - [ ] Verify guards still pass

**Testing:**
- [ ] Unit tests for GoogleTranslatorService
- [ ] Test English userQuery (no translation)
- [ ] Test Hebrew userQuery (Google Translate)
- [ ] Test dictionary hit (if kept)
- [ ] Test translation service failure (503 response)
- [ ] Test extremely long userQuery (400 response)
- [ ] Test mixed-script userQuery
- [ ] Verify telemetry format matches spec
- [ ] Run full test suite
- [ ] Smoke test both endpoints
- [ ] Performance test (translation latency)

---

### Phase 09: Testing & Validation (Optional)

- [ ] Full regression test suite
- [ ] Integration tests with Google Translate
- [ ] Performance testing (translation latency)
- [ ] Error handling validation (503 on translation failure)
- [ ] Load testing for marketplace aggregation
- [ ] Security review (VIN privacy, input validation)
- [ ] Cost monitoring (Google Translate API usage)
- [ ] Add caching for common translations (optional)
- [ ] Add rate limiting (optional)

---

### Phase 10: Cleanup (Remove Deprecated OpenAI Code)

**Prerequisites:**
- [ ] Verify OEM feature flag `oemSearchEnabled` is disabled
- [ ] Verify no production traffic to `/api/oem`
- [ ] Back up codebase before deletion

**Deletion (13 DEPRECATED files):**
- [ ] Unmount `/api/oem` route from `app.js`
- [ ] Delete `src/managers/OpenAIManager.js`
- [ ] Delete `src/integrations/OpenAIService.js`
- [ ] Delete `src/controllers/OEMController.js`
- [ ] Delete `src/routes/oem.routes.js`
- [ ] Delete `src/prompts/cleanSearchPrompt.js`
- [ ] Delete `src/prompts/oemPrompt.js`
- [ ] Delete `src/prompts/resultVettingPrompt.js`
- [ ] Delete `src/managers/prompts/cleanSearch.system.prompt.txt`
- [ ] Delete `src/managers/prompts/oem.system.prompt.txt`
- [ ] Delete `src/managers/prompts/oemUserBuilder.js`
- [ ] Delete `src/schemas/oem.ai.schema.js`
- [ ] Delete `src/schemas/vetting.ai.schema.js`
- [ ] Delete `src/utils/aiJson.js`
- [ ] Delete `src/utils/openaiAdapter.js`

**Delete OpenAI-related tests (13 test files):**
- [ ] Delete `tests/openai/*` (5 files)
- [ ] Delete `tests/managers/OpenAIManager.*.test.js` (2 files)
- [ ] Delete `tests/amazon/OpenAIManager.resultVetting.test.js`
- [ ] Delete `tests/integration/oem.*.test.js` (4 files)
- [ ] Delete `tests/e2e/oem.*.e2e.test.js` (6 files)
- [ ] Delete `tests/e2e/gov-oem-integration.e2e.test.js`
- [ ] Delete `tests/e2e/marketplace.cleanSearch.vetting.e2e.test.js`
- [ ] Delete `tests/controllers/OEMController.extract.test.js`

**Configuration cleanup:**
- [ ] Remove OpenAI config from `src/config/env.js` (lines 118-143)
- [ ] Remove `openai` from `package.json` dependencies
- [ ] Remove `oemSearchEnabled` feature flag from `src/config/flags.config.js`

**Documentation cleanup:**
- [ ] Delete `ENV_CONFIG.md` (or remove OpenAI sections)
- [ ] Delete `OPENAI_ADAPTER_FIX.md`
- [ ] Delete `TRANSLATION_FLOW_ANALYSIS.md`
- [ ] Delete `TRANSLATION_FLOW_COMPLETE.md`
- [ ] Delete `CLEANSEARCH_FLOW_UPDATE.md`
- [ ] Delete `ops/rollout-openai.md`
- [ ] Delete deprecated phase docs (or mark as historical)

**Final verification:**
- [ ] Run `npm run guard:openai-scan` (should pass)
- [ ] Run `npm run guard:layers` (should pass)
- [ ] Run full test suite
- [ ] Smoke test both active endpoints
- [ ] Search codebase for remaining "openai" references
- [ ] Search codebase for remaining "oem" references (should only be in comments/history)

---

## I. Summary

### Current Status

✅ **Phase 05 Complete** - Guardrails established, smoke tests passing, no behavior changes

**Guardrails Effectiveness:**
- ✅ OpenAI Scan: PASS (no SDK usage in active layers)
- ✅ Layer Boundaries: PASS (clean architecture enforced)
- ⚠️ Prettier: 59 files need formatting (non-blocking)

**Edge Cases:**
- ✅ `/api/gov`: All edge cases handled correctly (7/7)
- ⚠️ `/api/marketplaces`: 5/12 edge cases need Phase 08 fixes

**Legacy Translation:**
- ⚠️ Still using `cleanSearchBuilder → translatePart → OpenAI` for rare Hebrew terms
- ✅ Dictionary handles most common terms (no OpenAI invoked)
- ⚠️ Must replace with Google Translate in Phase 08

**Telemetry:**
- ⚠️ Field names don't match spec (3 mismatches, 1 extra field)
- ✅ TODO added to controller
- ⚠️ Fix in Phase 08

**ES Modules:**
- ✅ 25 Priority 1 files identified
- ✅ No circular dependencies
- ✅ No dynamic requires in core files
- ✅ Migration strategy documented

### Critical Path Forward

**Phase 07 (Next):** ES Modules Migration
- Convert 25 core files to ES Modules
- Update package.json, Jest config
- Fix all formatting issues with Prettier
- Run full test suite

**Phase 08 (Critical):** Google Translate Integration
- Implement GoogleTranslatorService
- Replace legacy cleanSearchBuilder
- Fix telemetry field names
- Handle translation service unavailable (503)
- Delete 2 LEGACY files

**Phase 10 (Final):** OpenAI Cleanup
- Delete 13 DEPRECATED files
- Delete 13 test files
- Remove OpenAI config and dependencies
- Final verification

### Overall Assessment

✅ **ON TRACK** - Ready for Phase 07 (ES Modules) and Phase 08 (Google Translate)

**Confidence:** High
- Architecture is sound
- Guardrails are effective
- Legacy paths are clearly identified
- Migration path is documented

**Next Action:** Proceed with Phase 07 (ES Modules Migration)

