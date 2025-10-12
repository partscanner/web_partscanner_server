# Phase 04 — Architecture Conformance Audit & Drift Map

**Date:** 2025-10-09 13:35 IDT  
**Branch:** refactor/clean-architecture-marketplaces

## Objective

Perform a thorough audit to confirm codebase conformance to the target architecture defined in `tools/BackendArchitecture.md`. Produce a comprehensive drift map identifying any mismatches, violations, or weak spots. Document all remaining links to legacy flows (OpenAI/LLM) that still influence active paths. This is an audit and documentation phase with minimal code edits (annotations only).

## Reference

**Single source of truth:** `tools/BackendArchitecture.md`

---

## Architecture Requirements (Re-stated)

Per `tools/BackendArchitecture.md`, the system must conform to these layer responsibilities:

### Routes Layer
- **HTTP mapping only**
- Immediately delegate to controllers
- No business logic, no validation beyond middleware attachment
- Example: `router.post('/', validateBody(schema), Controller.method)`

### Controllers Layer
- **Thin orchestration**
- Validate essential input (schema validation via middleware)
- Decide: call Manager (complex flow) or Service (simple flow)
- Map errors to HTTP responses
- **Never** build external API calls or business logic directly

### Managers Layer (Optional)
- **Business orchestration when needed**
- Coordinate multiple services
- Combine results and produce consolidated DTOs
- Apply business rules (feature flags, aggregation, telemetry)
- **Never** perform I/O directly

### Services Layer
- **External I/O only**
- Call third-party APIs or databases
- Return raw or lightly parsed results
- Stateless regarding domain decisions
- **No** business logic, **no** aggregation

### Utilities Layer
- **Stateless helpers**
- Pure functions for formatting, normalization, validation
- Language detection (`isEnglish(): boolean`)
- CleanSearch building (`buildCleanSearch()`)
- **No** I/O, **no** state, **no** environment reads

### Required Artifacts

**CleanSearch Format:**
```
Maker Model Year Submodel userQuery Engine
```
- Submodel omitted if not provided (not replaced with placeholder)
- userQuery must be in English
- Normalization: trim, collapse spaces

**Telemetry Fields:**
```json
{
  "languageDetected": "en" | "non-en",
  "translatedUsed": boolean,
  "cleanSearch": "string"
}
```

**Error Handling:**
- Translation failures return **HTTP 503 Service Unavailable**
- No placeholder fallbacks for failed translation

---

## Active Endpoints Audit

### Endpoint 1: `/api/gov`

**Route:** `GET /api/gov/vehicle/:carNumber`

**Complete Call Chain:**
```
HTTP Request
  ↓
app.js (mounts /api/gov → govRouter)
  ↓
routes/gov.routes.js
  • Validates carNumber param via validateParams(GovVehicleSchema)
  • Delegates to GovController.getVehicle
  ↓
controllers/GovController.js
  • Extracts carNumber from req.params
  • Calls GovService.getVehicle({ carNumber })
  • Maps result to VehicleDTO
  • Returns 200 OK with DTO or 404 if not found
  ↓
services/GovService.js
  • Calls GovClient.getVehicleByCarNumber(carNumber)
  • Maps raw GOV API response to VehicleDTO
  • Applies normalizeMakeModel() utility
  ↓
clients/gov.client.js
  • Performs HTTP call to GOV IL API
  • Returns raw API response
  ↓
External: GOV IL API (data.gov.il)
```

**Dependencies:**
- **Utils:** `normalizeMakeModel`, `logger`
- **Clients:** `gov.client`
- **Schemas:** `gov.schema` (validation)
- **OpenAI References:** ❌ None

**Layer Compliance:**
- ✅ Route: Thin mapping, delegates to controller
- ✅ Controller: Thin orchestration, no OpenAI imports
- ✅ Service: I/O only, no business logic
- ✅ Client: HTTP calls only

**Status:** ✅ **FULLY COMPLIANT**

---

### Endpoint 2: `/api/marketplaces`

**Route:** `POST /api/marketplaces`

**Complete Call Chain:**
```
HTTP Request
  ↓
app.js (mounts /api/marketplaces → marketplacesRouter)
  ↓
routes/marketplaces.routes.js
  • Validates request body via validateBody(MarketplacesSearchSchema)
  • Delegates to MarketplacesController.search
  ↓
controllers/MarketplacesController.js
  • Extracts { maker, model, year, userQuery, subModel, engine } from req.body
  • Privacy validation (VIN detection)
  • Calls cleanSearchBuilder.buildCleanSearch(searchInput) ⚠️ LEGACY
    ├─> utils/cleanSearchBuilder.js
    │     ├─> utils/lang.js (language detection)
    │     ├─> utils/partsDictionary.js (Hebrew dictionary lookup)
    │     └─> utils/translatePart.js ⚠️ LEGACY OpenAI PATH
    │           └─> integrations/OpenAIService.js ⚠️ OpenAI SDK
  • Calls MarketplacesManager.aggregateMarketplaces({ cleanSearch })
  • Builds response with telemetry
  ↓
managers/MarketplacesManager.js
  • Calls finalizeCleanSearch(dto) to normalize format
  • Fans out to enabled marketplace services in parallel:
    ├─> services/AmazonService.js
    ├─> services/EbayService.js
    └─> services/MadeInChinaService.js
  • Aggregates results and errors
  • Returns { results, errors, cleanSearch, telemetry }
  ↓
services/*Service.js (Amazon, eBay, MadeInChina)
  • Call respective RapidAPI endpoints with cleanSearch
  • Return items[] or error
  ↓
External: RapidAPI marketplace endpoints
```

**Dependencies:**
- **Utils:** `cleanSearchBuilder` ⚠️, `cleanSearch`, `lang`, `partsDictionary`, `translatePart` ⚠️, `logger`
- **Managers:** `MarketplacesManager`
- **Services:** `AmazonService`, `EbayService`, `MadeInChinaService`
- **OpenAI References:** ⚠️ **YES** - Indirect via `cleanSearchBuilder → translatePart → OpenAIService`

**Layer Compliance:**
- ✅ Route: Thin mapping, delegates to controller
- ⚠️ Controller: Uses legacy `cleanSearchBuilder` (contains OpenAI path)
- ✅ Manager: Business orchestration, no OpenAI imports
- ✅ Services: I/O only, no business logic

**Status:** ⚠️ **PARTIALLY COMPLIANT** - Uses legacy builder with OpenAI dependency

**Critical Finding:**
```javascript
// src/controllers/MarketplacesController.js:19
const { buildCleanSearch } = require('../utils/cleanSearchBuilder');

// This is LEGACY code that uses OpenAI indirectly via:
// cleanSearchBuilder → translatePart → OpenAIService
```

**Intended Migration (Phase 08):**
```javascript
// Future state (Phase 08):
const { isEnglish } = require('../utils/lang');
const { buildCleanSearch } = require('../utils/cleanSearch');  // New canonical builder
const GoogleTranslatorService = require('../services/GoogleTranslatorService');

const isEn = isEnglish(userQuery);
const translatedQuery = isEn ? userQuery : await GoogleTranslatorService.translateToEnglish(userQuery);
const cleanSearch = buildCleanSearch({ maker, model, year, subModel, engine, userQueryEn: translatedQuery });
```

---

## OpenAI/LLM Reference Inventory

### Search Methodology

**Patterns searched:**
- `openai`, `OpenAI`, `OPENAI`
- `gpt-`, `chatgpt`, `GPT`
- `responses.*api`, `aiJson`
- `cleanSearchPrompt`, `OpenAIManager`
- `cleanSearchBuilder` (legacy)

**Results:** 30 files in `src/` with OpenAI/LLM references

### Classification

#### DEPRECATED (Marked in Phase 2, Not Used in Active Flow)

| File | Type | Status | Notes |
|------|------|--------|-------|
| `src/managers/OpenAIManager.js` | Manager | DEPRECATED | OEM resolution, vetting - not imported by active flow |
| `src/integrations/OpenAIService.js` | Service | DEPRECATED | OpenAI SDK wrapper - only used by translatePart (legacy) |
| `src/controllers/OEMController.js` | Controller | DEPRECATED | OEM endpoint `/api/oem` - not mounted in active flow |
| `src/routes/oem.routes.js` | Route | DEPRECATED | OEM routes - mounted but not used |
| `src/prompts/cleanSearchPrompt.js` | Prompt | DEPRECATED | OpenAI prompts for cleanSearch - not used |
| `src/prompts/oemPrompt.js` | Prompt | DEPRECATED | OpenAI prompts for OEM - not used |
| `src/prompts/resultVettingPrompt.js` | Prompt | DEPRECATED | OpenAI prompts for vetting - not used |
| `src/managers/prompts/*.txt` | Prompts | DEPRECATED | System prompts - not used |
| `src/managers/prompts/oemUserBuilder.js` | Prompt | DEPRECATED | OEM user prompts - not used |
| `src/schemas/oem.ai.schema.js` | Schema | DEPRECATED | OpenAI OEM response schema - not used |
| `src/schemas/vetting.ai.schema.js` | Schema | DEPRECATED | OpenAI vetting response schema - not used |
| `src/utils/aiJson.js` | Utility | DEPRECATED | AI JSON parsing - not used in active flow |
| `src/utils/openaiAdapter.js` | Utility | DEPRECATED | Already commented out - not used |

**Total:** 13 files marked DEPRECATED in Phase 2

#### LEGACY (Still Affects Active Flow - Scheduled for Removal)

| File | Type | Status | Impact | Migration Phase |
|------|------|--------|--------|-----------------|
| `src/utils/cleanSearchBuilder.js` | Utility | **LEGACY** | Used by MarketplacesController | Phase 08 |
| `src/utils/translatePart.js` | Utility | **LEGACY** | Called by cleanSearchBuilder for Hebrew translation | Phase 08 |
| `src/integrations/OpenAIService.js` | Service | **LEGACY** | Called by translatePart | Phase 08 |

**Critical Path:**
```
MarketplacesController
  └─> cleanSearchBuilder.buildCleanSearch()
        └─> translatePart.translatePartToEnglish()
              └─> OpenAIService.generateChatCompletion()
                    └─> OpenAI API (gpt-4o)
```

**Justification for LEGACY Status:**
- These files are **actively used** by the `/api/marketplaces` endpoint
- They provide Hebrew-to-English translation functionality
- They will be **replaced** in Phase 08 with `GoogleTranslatorService`
- Removal is **deferred** to maintain current behavior (Phase 3 preservation requirement)

**Total:** 3 files in LEGACY status

#### SAFE (References but No Active Impact)

| File | Type | Reason | Notes |
|------|------|--------|-------|
| `src/config/env.js` | Config | Config only | Lines 118-128: OpenAI config (marked deprecated) |
| `src/utils/cleanSearch.js` | Utility | Comments only | Deprecation warnings mentioning cleanSearchBuilder |
| `src/utils/lang.js` | Utility | No OpenAI code | Clean language detection |
| `src/utils/cache.js` | Utility | Generic cache | No OpenAI-specific logic |
| `src/utils/hebrew.js` | Utility | Hebrew utils | No OpenAI dependency |
| `src/utils/logger.js` | Utility | Generic logging | No OpenAI-specific logic |
| `src/schemas/*.schema.js` | Schemas | Comments only | Documentation references OpenAI |
| `src/routes/debug.routes.js` | Routes | Debug only | Not production-critical |
| `src/errors/AppError.js` | Utility | Generic errors | No OpenAI-specific logic |

**Total:** 14 files with SAFE references (comments, config, documentation)

### Summary Statistics

| Classification | Count | Affects Active Flow? | Action Required |
|----------------|-------|---------------------|------------------|
| DEPRECATED | 13 | ❌ No | Remove in Phase 10 |
| LEGACY | 3 | ✅ **YES** | Replace in Phase 08 |
| SAFE | 14 | ❌ No | No action needed |
| **TOTAL** | **30** | **3 files** | **Phases 08 & 10** |

---

## Layer Responsibility Violations

### Routes Layer Violations

**Status:** ✅ No violations found

All route files follow the pattern:
```javascript
router.[method](path, validateMiddleware?, Controller.handler);
```

No business logic, no heavy validation beyond middleware attachment.

### Controllers Layer Violations

**Status:** ⚠️ One legacy dependency

**Finding:** `MarketplacesController.js` uses legacy `cleanSearchBuilder`

**File:** `src/controllers/MarketplacesController.js`  
**Line:** 19  
**Code:**
```javascript
const { buildCleanSearch } = require('../utils/cleanSearchBuilder');
```

**Issue:** This builder internally uses OpenAI via `translatePart → OpenAIService`

**Recommendation:** Add TODO annotation

**Severity:** Medium (affects active flow but behavior is correct)

**Mitigation:** Replace in Phase 08 with:
```javascript
const { isEnglish } = require('../utils/lang');
const { buildCleanSearch } = require('../utils/cleanSearch');
const GoogleTranslatorService = require('../services/GoogleTranslatorService');
```

### Managers Layer Violations

**Status:** ✅ No violations found

`MarketplacesManager.js` properly:
- Orchestrates multiple services
- Aggregates results
- Applies feature flags
- No OpenAI imports
- No direct I/O

### Services Layer Violations

**Status:** ✅ No violations found

All marketplace services (`AmazonService`, `EbayService`, `MadeInChinaService`):
- Perform external I/O only
- Return raw/lightly parsed results
- No business logic
- No aggregation

`GoogleTranslatorService` (stub):
- Properly structured as I/O-only service
- Returns plain strings (not complex DTOs)
- Throws HTTP 503 when unavailable (per architecture)

### Utilities Layer Violations

**Status:** ⚠️ One legacy utility

**Finding:** `cleanSearchBuilder.js` performs I/O (OpenAI calls)

**File:** `src/utils/cleanSearchBuilder.js`  
**Lines:** 460 (require translatePart), 470+ (call translatePart)

**Issue:** Utility should be stateless and pure, but this one calls OpenAI indirectly

**Recommendation:** Mark as LEGACY, replace in Phase 08

**Severity:** Medium (architectural violation but intentional transitional state)

---

## ES Modules Readiness Scan

### Current State

**Module System:** CommonJS (100% of codebase)  
**Syntax:** `require()` / `module.exports`  
**Target:** ES Modules (`import` / `export`) in Phase 07

### Inventory

**Total CommonJS files in `src/`:** 59 files  
**Total `require`/`module.exports` statements:** 206

**ES Module files found:** 4 files (but not in main source tree)
- `src/utils/inputBuilders.js`
- `src/constants/oemSearcher.js`
- `src/constants/schemas.js`
- `src/lib/http.js`

### Categorization for Migration

#### Priority 1: Active Flow (Must Migrate Phase 07)

**Core routes, controllers, managers, services:**

| File | Role | Priority |
|------|------|----------|
| `src/routes/gov.routes.js` | Route | HIGH |
| `src/routes/marketplaces.routes.js` | Route | HIGH |
| `src/controllers/GovController.js` | Controller | HIGH |
| `src/controllers/MarketplacesController.js` | Controller | HIGH |
| `src/managers/MarketplacesManager.js` | Manager | HIGH |
| `src/services/GovService.js` | Service | HIGH |
| `src/services/AmazonService.js` | Service | HIGH |
| `src/services/EbayService.js` | Service | HIGH |
| `src/services/MadeInChinaService.js` | Service | HIGH |
| `src/services/GoogleTranslatorService.js` | Service | HIGH |
| `src/utils/lang.js` | Utility | HIGH |
| `src/utils/cleanSearch.js` | Utility | HIGH |
| `src/utils/logger.js` | Utility | HIGH |
| `src/utils/hebrew.js` | Utility | HIGH |
| `src/utils/normalizeMakeModel.js` | Utility | HIGH |
| `src/clients/gov.client.js` | Client | HIGH |
| `src/middlewares/*.js` | Middleware | HIGH |
| `src/config/env.js` | Config | HIGH |
| `src/errors/AppError.js` | Error | HIGH |
| `app.js` | Entry | HIGH |
| `src/server.js` | Entry | HIGH |

**Subtotal:** ~25 files (active flow)

#### Priority 2: Legacy (Migrate Only If Kept After Phase 10)

**Files scheduled for deprecation/removal:**

| File | Role | Decision |
|------|------|----------|
| `src/controllers/OEMController.js` | Controller | Remove in Phase 10 |
| `src/managers/OpenAIManager.js` | Manager | Remove in Phase 10 |
| `src/integrations/OpenAIService.js` | Service | Remove in Phase 10 |
| `src/utils/cleanSearchBuilder.js` | Utility | Remove in Phase 08 |
| `src/utils/translatePart.js` | Utility | Remove in Phase 08 |
| `src/utils/openaiAdapter.js` | Utility | Remove in Phase 10 |
| `src/utils/aiJson.js` | Utility | Remove in Phase 10 |
| `src/prompts/*.js` | Prompts | Remove in Phase 10 |
| `src/schemas/oem.ai.schema.js` | Schema | Remove in Phase 10 |
| `src/schemas/vetting.ai.schema.js` | Schema | Remove in Phase 10 |

**Subtotal:** ~15 files (deprecated, no migration needed)

#### Priority 3: Support Files (Migrate After Core)

**Schemas, other utilities, disabled services:**

| File | Role | Priority |
|------|------|----------|
| `src/schemas/marketplaces.schema.js` | Schema | MEDIUM |
| `src/schemas/gov.schema.js` | Schema | MEDIUM |
| `src/services/AliExpressService.js` | Service (disabled) | LOW |
| `src/services/TemuService.js` | Service (disabled) | LOW |
| `src/services/PartsCatalogsService.js` | Service | MEDIUM |
| `src/utils/cache.js` | Utility | MEDIUM |
| `src/utils/price.js` | Utility | LOW |
| `src/utils/circuitBreaker.js` | Utility | MEDIUM |

**Subtotal:** ~19 files (support)

### Circular Dependency Check

**Methodology:** Analyzed `require()` chains for cycles

**Findings:** ❌ No circular dependencies detected in active flow

**Checked paths:**
- Routes → Controllers → Managers → Services ✅
- Utilities → Other utilities ✅
- Config → Utilities ✅

**Note:** Legacy OpenAI code not analyzed (scheduled for removal)

### Migration Complexity Assessment

| Aspect | Complexity | Notes |
|--------|------------|-------|
| Syntax conversion | Low | Mechanical: `require` → `import`, `module.exports` → `export` |
| Named exports | Medium | Some files use destructured imports |
| Package.json | Low | Add `"type": "module"` |
| File extensions | Optional | Can use `.js` with `"type": "module"` |
| Test files | Medium | Jest config needs ESM support |
| Dynamic imports | Low | Few if any `require()` calls inside functions |

**Estimated effort:** Phase 07 (2-3 hours for core files + testing)

---

## CleanSearch Contract Compliance

### Canonical Format Verification

**Expected format per architecture:**
```
Maker Model Year Submodel userQuery Engine
```

**Rules:**
- All fields space-delimited
- Submodel **omitted** if empty (not replaced with placeholder)
- userQuery **must be in English**
- Normalization: trim, collapse spaces

### Current Implementation

**New canonical builder:** `src/utils/cleanSearch.js`

**Function:** `buildCleanSearch({ maker, model, year, subModel, engine, userQueryEn })`

**Implementation:**
```javascript
function buildCleanSearch({ maker, model, year, subModel, engine, userQueryEn }) {
  const tokens = [];
  if (makerNorm) tokens.push(makerNorm);
  if (modelNorm) tokens.push(modelNorm);
  if (yearNorm) tokens.push(yearNorm);
  if (subModelNorm) tokens.push(subModelNorm);  // ✅ Omitted if empty
  if (userQueryNorm) tokens.push(userQueryNorm);
  if (engineNorm) tokens.push(engineNorm);
  return tokens.join(' ').replace(/\s+/g, ' ').trim();
}
```

**Status:** ✅ **FULLY COMPLIANT**

### Legacy Builder Compliance

**Legacy builder:** `src/utils/cleanSearchBuilder.js` (still in use)

**Issue:** More complex, includes dictionary lookup and OpenAI fallback

**Format compliance:** ⚠️ Partially compliant
- ✅ Produces space-delimited format
- ✅ Omits empty submodel
- ✅ Returns English userQuery
- ⚠️ Uses OpenAI for translation (legacy behavior)

**Migration:** Replace in Phase 08 with canonical builder + GoogleTranslatorService

---

## Telemetry Contract Compliance

### Expected Telemetry Format

Per `tools/BackendArchitecture.md`:

```json
{
  "languageDetected": "en" | "non-en",
  "translatedUsed": boolean,
  "cleanSearch": "string"
}
```

### Current Implementation

**Location:** `src/controllers/MarketplacesController.js`

**Actual telemetry structure:**
```javascript
telemetry: {
  fallbackUsed: boolean,     // ⚠️ Deviation: should be "translatedUsed"
  dictHit: boolean,           // ⚠️ Extra field not in spec
  language: string,           // ⚠️ Deviation: should be "languageDetected"
  // cleanSearch is set at top level, not in telemetry ⚠️
}
```

**Response structure:**
```javascript
{
  cleanSearch,           // ✅ Present but not in telemetry
  parts,                 // Extra field (not in architecture)
  translated,            // Extra field (not in architecture)
  results,               // ✅ Correct
  errors,                // ✅ Correct
  reqId,                 // Extra field (not in architecture)
  telemetry: { ... }     // ⚠️ Fields don't match spec
}
```

### Deviations Identified

| Expected Field | Actual Field | Status | Fix Phase |
|----------------|--------------|--------|-----------|
| `languageDetected` | `language` | ⚠️ Wrong name | Phase 08 |
| `translatedUsed` | `fallbackUsed` | ⚠️ Wrong name | Phase 08 |
| `cleanSearch` in telemetry | `cleanSearch` at top level | ⚠️ Wrong location | Phase 08 |
| N/A | `dictHit` | ⚠️ Extra field | Phase 08 |

### Recommended Changes (Phase 08)

```javascript
// Change from:
telemetry: {
  fallbackUsed: boolean,
  dictHit: boolean,
  language: string
}

// To:
telemetry: {
  languageDetected: "en" | "non-en",
  translatedUsed: boolean,
  cleanSearch: string
}
```

**Severity:** Low (informational fields, no breaking change for consumers)

---

## Actionable Checklist for Upcoming Phases

### Phase 05-06: Minimal Restructuring (If Needed)

- [ ] Review any edge cases from this audit
- [ ] Confirm no additional violations introduced

### Phase 07: ES Modules Migration

- [ ] Convert all Priority 1 files (active flow) to ES Modules
  - [ ] Routes (2 files)
  - [ ] Controllers (2 files)
  - [ ] Managers (1 file)
  - [ ] Services (5 files)
  - [ ] Utilities (5 files)
  - [ ] Config/Middleware/Errors (~8 files)
  - [ ] Entry points (app.js, server.js)
- [ ] Update `package.json` with `"type": "module"`
- [ ] Update Jest configuration for ESM support
- [ ] Test all endpoints after migration
- [ ] Convert Priority 3 support files (19 files)

### Phase 08: Google Translate Integration

**Critical:** Replace OpenAI translation path

- [ ] **Implement `GoogleTranslatorService.translateToEnglish()`**
  - [ ] Add `@google-cloud/translate` dependency
  - [ ] Configure API key from `process.env.GOOGLE_TRANSLATE_API_KEY`
  - [ ] Implement retry logic for transient failures
  - [ ] Add rate limiting and quota management
  - [ ] Return plain English strings (not JSON)

- [ ] **Update `MarketplacesController.js`**
  - [ ] Replace `require('../utils/cleanSearchBuilder')` 
  - [ ] Add `require('../utils/lang')` for `isEnglish()`
  - [ ] Add `require('../utils/cleanSearch')` for `buildCleanSearch()`
  - [ ] Add `require('../services/GoogleTranslatorService')`
  - [ ] Implement new flow:
    ```javascript
    const isEn = isEnglish(userQuery);
    let userQueryEn = userQuery;
    let translatedUsed = false;
    
    if (!isEn) {
      try {
        userQueryEn = await GoogleTranslatorService.translateToEnglish(userQuery);
        translatedUsed = true;
      } catch (error) {
        // Return HTTP 503 per architecture
        throw new AppError('Translation service unavailable', 'SERVICE_UNAVAILABLE', 503);
      }
    }
    
    const cleanSearch = buildCleanSearch({
      maker, model, year, subModel, engine, userQueryEn
    });
    ```

- [ ] **Fix telemetry to match architecture spec**
  - [ ] Rename `language` → `languageDetected`
  - [ ] Rename `fallbackUsed` → `translatedUsed`
  - [ ] Move `cleanSearch` into telemetry object
  - [ ] Remove `dictHit` field

- [ ] **Remove legacy translation code**
  - [ ] Delete `src/utils/cleanSearchBuilder.js`
  - [ ] Delete `src/utils/translatePart.js`
  - [ ] Remove unused imports from controller

- [ ] **Update tests**
  - [ ] Test English userQuery (no translation)
  - [ ] Test non-English userQuery (Google Translate)
  - [ ] Test translation service failure (HTTP 503)
  - [ ] Verify telemetry format matches spec

### Phase 09: Testing & Validation

- [ ] Full regression test suite
- [ ] Integration tests with Google Translate
- [ ] Performance testing (translation latency)
- [ ] Error handling validation (503 on translation failure)

### Phase 10: Cleanup (Remove Deprecated OpenAI Code)

- [ ] Delete DEPRECATED files (13 files):
  - [ ] `src/managers/OpenAIManager.js`
  - [ ] `src/integrations/OpenAIService.js`
  - [ ] `src/controllers/OEMController.js`
  - [ ] `src/routes/oem.routes.js`
  - [ ] `src/prompts/*.js` (3 files)
  - [ ] `src/managers/prompts/*` (3 files)
  - [ ] `src/schemas/oem.ai.schema.js`
  - [ ] `src/schemas/vetting.ai.schema.js`
  - [ ] `src/utils/aiJson.js`
  - [ ] `src/utils/openaiAdapter.js`

- [ ] Remove OpenAI configuration from `src/config/env.js`
- [ ] Remove OpenAI dependencies from `package.json`
- [ ] Update documentation to remove OpenAI references

---

## Before/After Dependency Diagrams

### Current State (Post-Phase 3, Before Phase 08)

```
/api/gov Flow:
┌─────────────────────────────────────────────────┐
│ HTTP Request                                    │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ routes/gov.routes.js                            │
│   • Validates carNumber param                   │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ controllers/GovController.js                    │
│   • Thin orchestration                          │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ services/GovService.js                          │
│   • Calls GOV IL API                            │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ clients/gov.client.js                           │
│   • HTTP I/O                                    │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ External: GOV IL API                            │
└─────────────────────────────────────────────────┘

Status: ✅ No OpenAI dependencies
```

```
/api/marketplaces Flow (CURRENT - with LEGACY OpenAI):
┌─────────────────────────────────────────────────┐
│ HTTP Request                                    │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ routes/marketplaces.routes.js                   │
│   • Validates request body                      │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ controllers/MarketplacesController.js           │
│   • Privacy validation (VIN check)              │
│   • ⚠️ CALLS LEGACY cleanSearchBuilder          │
└─────────────────────────────────────────────────┘
                    ↓
        ┌───────────────────────┐
        │ ⚠️ LEGACY PATH        │
        │                       │
        ↓                       ↓
┌──────────────────┐    ┌──────────────────┐
│ cleanSearchBuild │    │ managers/        │
│ er.js            │    │ Marketplaces     │
│                  │    │ Manager.js       │
│ • lang detect    │    │                  │
│ • dict lookup    │    │ • Aggregation    │
│ • ⚠️ OpenAI call │    │ • Telemetry      │
│   via           │    └──────────────────┘
│   translatePart │            ↓
└──────────────────┘    ┌─────────────────┐
        ↓               │ Fan-out to:     │
┌──────────────────┐    │ • AmazonService │
│ translatePart.js │    │ • EbayService   │
│                  │    │ • MadeInChina   │
│ ⚠️ OpenAI call   │    │   Service       │
└──────────────────┘    └─────────────────┘
        ↓                        ↓
┌──────────────────┐    ┌─────────────────┐
│ OpenAIService.js │    │ External:       │
│                  │    │ RapidAPI        │
│ ⚠️ gpt-4o model  │    │ Marketplaces    │
└──────────────────┘    └─────────────────┘
        ↓
┌──────────────────┐
│ External:        │
│ OpenAI API       │
└──────────────────┘

Legend:
⚠️  = LEGACY code (to be removed Phase 08)
✅ = Compliant code (keep)
```

### Target State (After Phase 08)

```
/api/marketplaces Flow (TARGET - No OpenAI):
┌─────────────────────────────────────────────────┐
│ HTTP Request                                    │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ routes/marketplaces.routes.js                   │
│   • Validates request body                      │
└─────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────┐
│ controllers/MarketplacesController.js           │
│   • Privacy validation (VIN check)              │
│   • ✅ lang.isEnglish(userQuery)                │
│   • ✅ GoogleTranslatorService (if non-English) │
│   • ✅ cleanSearch.buildCleanSearch()           │
└─────────────────────────────────────────────────┘
                    ↓
        ┌──────────────────────────┐
        ↓                          ↓
┌─────────────────┐    ┌──────────────────┐
│ ✅ NEW FLOW:    │    │ managers/        │
│                 │    │ Marketplaces     │
│ utils/lang.js   │    │ Manager.js       │
│ utils/cleanSear │    │                  │
│ ch.js           │    │ • Aggregation    │
│                 │    │ • Telemetry      │
│ services/Google │    └──────────────────┘
│ TranslatorServi │            ↓
│ ce.js           │    ┌─────────────────┐
│                 │    │ Fan-out to:     │
│ ✅ No OpenAI!   │    │ • AmazonService │
└─────────────────┘    │ • EbayService   │
        ↓               │ • MadeInChina   │
┌─────────────────┐    │   Service       │
│ External:       │    └─────────────────┘
│ Google Translate│            ↓
│ API             │    ┌─────────────────┐
└─────────────────┘    │ External:       │
                       │ RapidAPI        │
                       │ Marketplaces    │
                       └─────────────────┘

Legend:
✅ = Compliant with architecture
🗑️ = OpenAI path removed
```

---

## Summary of Findings

### Strengths

1. ✅ **Strong architectural foundation** - Most layers already follow correct patterns
2. ✅ **Clean separation** - `/api/gov` flow is completely OpenAI-free
3. ✅ **Well-documented** - Deprecation markers from Phase 2 are clear
4. ✅ **No circular dependencies** - Clean dependency graph
5. ✅ **New utilities ready** - `isEnglish()` and `buildCleanSearch()` prepared in Phase 3

### Weaknesses

1. ⚠️ **Legacy translation path** - MarketplacesController still uses cleanSearchBuilder → OpenAI
2. ⚠️ **Telemetry mismatch** - Field names don't match architecture spec exactly
3. ⚠️ **Full CommonJS** - Entire codebase needs ES Modules migration (Phase 7)
4. ⚠️ **Utility violates layer** - cleanSearchBuilder performs I/O (should be pure)

### Critical Path to Compliance

**Phase 08 is the critical phase** to achieve full architectural compliance:

1. Implement `GoogleTranslatorService.translateToEnglish()`
2. Replace legacy cleanSearchBuilder with canonical utilities
3. Fix telemetry field names to match spec
4. Remove 3 LEGACY files (cleanSearchBuilder, translatePart, OpenAIService usage)

**After Phase 08:** `/api/marketplaces` will be 100% OpenAI-free and fully compliant

**After Phase 10:** All deprecated OpenAI code removed (13 files)

---

## Conclusion

The codebase is **structurally sound** and mostly compliant with the target architecture. The main deviation is the **legacy translation path** (cleanSearchBuilder → translatePart → OpenAIService) which still affects the `/api/marketplaces` endpoint.

**Good news:**
- Foundation is strong (Routes → Controllers → Managers → Services pattern established)
- New canonical utilities are ready (`isEnglish`, `buildCleanSearch`)
- Google Translator stub is in place
- No circular dependencies
- Clear migration path documented

**Action required:**
- Phase 08: Replace legacy translation with Google Translate
- Phase 07: Convert to ES Modules (59 files)
- Phase 10: Remove deprecated OpenAI code (13 files)

**Overall assessment:** ✅ **On track for successful refactor**

