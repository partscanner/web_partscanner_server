# CleanSearch Construction Audit Report

**Date**: October 29, 2025  
**Type**: Read-only Analysis  
**Focus**: cleanSearch construction flow and userQuery/engine ordering

---

## Executive Summary

**Finding**: The canonical cleanSearch format places `userQuery` BEFORE `engine`, as defined in the primary construction function `buildCleanSearch()` at line 278-300 in `src/utils/cleanSearch.js`.

**Order**: `Maker Model Year [Submodel?] userQuery Engine`

**Source of Truth**: `src/utils/cleanSearch.js:buildCleanSearch()` function (lines 278-300)

---

## 1. Entrypoint Route

### HTTP Endpoint
**Path**: `POST /api/marketplaces`  
**File**: `src/routes/marketplaces.routes.js:30`

```javascript
router.post('/', validateBody(MarketplacesSearchSchema), MarketplacesController.search);
```

### Request Payload Shape (Schema Validation)
**File**: `src/schemas/marketplaces.schema.js:25-105`

**Schema Fields**:
- `maker` (string, optional, max 50 chars)
- `model` (string, optional, max 50 chars)
- `year` (coerce number, 1990-current+2, optional)
- `userQuery` (string, optional, max 200 chars)
- `subModel` (string, optional, max 50 chars)
- `engine` (string, optional, max 100 chars)
- `engineName` (string, optional, max 50 chars) - alias for engine
- `translated` (string, optional, max 300 chars)
- `cleanSearch` (string, optional, max 300 chars)

**Refinement Rule** (line 99-105):
```javascript
.refine(
  data =>
    data.translated ||
    data.cleanSearch ||
    (data.maker && data.model && data.year && data.userQuery),
  'Must provide either translated/cleanSearch fields OR structured fields'
)
```

---

## 2. Call Chain - Request Flow

### Layer 1: Controller (HTTP Orchestration)
**File**: `src/controllers/MarketplacesController.js:301-501`  
**Function**: `search(req, res, next)`

**Responsibilities**:
1. Extract validated fields from `req.body` (line 307)
2. Translate non-English `userQuery` to English (lines 354-393)
3. Build canonical cleanSearch using `buildCleanSearch()` (lines 395-406)
4. Call `aggregateMarketplaces()` with cleanSearch (lines 425-431)

**Key Code** (lines 395-406):
```javascript
const finalEngine = engineName || engine;
const cleanSearchInput = {
  maker,
  model,
  year,
  subModel,          // Optional - will be omitted if absent
  userQuery: userQueryEn,  // Always English at this point
  engine: finalEngine,
};

const cleanSearch = buildCleanSearch(cleanSearchInput);
```

**Parameter Names**: Controller uses structured params:
- `maker`, `model`, `year`, `subModel`, `userQuery`, `engine`

---

### Layer 2: Manager (Orchestration & Fan-out)
**File**: `src/managers/MarketplacesManager.js:252-499`  
**Function**: `aggregateMarketplaces(payload)`

**Input Parameters** (line 254):
```javascript
const { cleanSearch, country = 'US', page = 1, correlationId } = payload;
```

**Processing** (lines 283-303):
1. Parse cleanSearch into tokens (space-delimited)
2. Extract parts: `maker, model, year, submodel, engineName, userQuery`
3. Call `finalizeCleanSearch(dto)` for normalization

**Code** (lines 283-303):
```javascript
// Parse cleanSearch to extract parts (space-delimited format)
const tokens = normalizedSearch.split(/\s+/);
const initialParts = {
  maker: tokens[0] || '',
  model: tokens[1] || '',
  year: tokens[2] || '',
  submodel: tokens[3] || '',
  engineName: tokens[4] || '',
  userQuery: tokens.slice(5).join(' ') || '',
};

// Create DTO for finalization
let dto = {
  cleanSearch: normalizedSearch,
  parts: initialParts,
  translated: tokens.slice(5).join(' ') || '',
};

// Finalize cleanSearch format
dto = finalizeCleanSearch(dto);
```

**⚠️ Critical Observation**: Manager assumes a different ordering when parsing:
- Position 0: maker
- Position 1: model
- Position 2: year
- Position 3: submodel
- Position 4: engineName
- Position 5+: userQuery

This is **INCONSISTENT** with the actual `buildCleanSearch()` output order!

**Output to Services** (lines 308-320):
```javascript
const searchParams = {
  cleanSearch: dto.cleanSearch,  // Finalized string
  country: String(country).toUpperCase(),
  page: Number(page) || 1,
  correlationId,
};
```

---

### Layer 3: Services (IO Execution)

#### Amazon Service
**File**: `src/services/AmazonService.rainforest.js:397-732`  
**Function**: `search({ cleanSearch, country, page, correlationId })`

**cleanSearch Usage** (lines 422-434):
```javascript
// Normalize cleanSearch to English-only ASCII
const normalizedCleanSearch = cleanSearch
  .replace(/[^\x20-\x7E]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// Build query parameters for Rainforest API
const queryParams = new URLSearchParams();
queryParams.set('type', 'search');
queryParams.set('amazon_domain', rainforestConfig.amazonDomain);
queryParams.set('search_term', normalizedCleanSearch);  // Direct use
queryParams.set('page', String(page));
```

**Consumption**: Amazon uses cleanSearch as-is for `search_term` parameter.

---

#### eBay Service
**File**: `src/services/EbayService.official.js:560-771`  
**Function**: `search({ cleanSearch, country, page, correlationId })`

**cleanSearch Usage** (lines 599-630):
```javascript
// Normalize search query
const normalizedCleanSearch = cleanSearch
  .replace(/[^\x20-\x7E]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// Build Browse API query parameters
const queryParams = new URLSearchParams();
queryParams.set('q', normalizedCleanSearch);  // Direct use
queryParams.set('limit', String(limit));
queryParams.set('offset', String(offset));
```

**Consumption**: eBay uses cleanSearch as-is for `q` parameter.

---

## 3. Primary Construction Site - Source of Truth

### The Canonical Builder
**File**: `src/utils/cleanSearch.js:278-300`  
**Function**: `buildCleanSearch({ maker, model, year, subModel, userQuery, engine })`

**Canonical Format Declaration** (line 263):
```
"Maker Model Year [Submodel?] userQuery Engine"
```

**Implementation** (lines 278-300):
```javascript
function buildCleanSearch({ maker, model, year, subModel, userQuery, engine }) {
  // Normalize inputs: uppercase for vehicle attributes, lowercase for part term
  const makerNorm = (maker || '').toString().trim().toUpperCase();
  const modelNorm = (model || '').toString().trim().toUpperCase();
  const yearNorm = (year || '').toString().trim();
  const subModelNorm = (subModel || '').toString().trim().toUpperCase();
  const engineNorm = (engine || '').toString().trim().toUpperCase();
  const userQueryNorm = (userQuery || '').toString().trim().toLowerCase();
  
  // Build canonical format: Maker Model Year [Submodel?] userQuery Engine
  const tokens = [];
  
  if (makerNorm) tokens.push(makerNorm);
  if (modelNorm) tokens.push(modelNorm);
  if (yearNorm) tokens.push(yearNorm);
  if (subModelNorm) tokens.push(subModelNorm);  // Optional - omit if empty
  if (userQueryNorm) tokens.push(userQueryNorm);  // ← userQuery BEFORE engine
  if (engineNorm) tokens.push(engineNorm);        // ← engine AFTER userQuery
  
  return tokens.join(' ').replace(/\s+/g, ' ').trim();
}
```

**Key Ordering Lines**:
- Line 294: `if (userQueryNorm) tokens.push(userQueryNorm);` - userQuery added first
- Line 295: `if (engineNorm) tokens.push(engineNorm);` - engine added second

**Result**: userQuery is positioned BEFORE engine in the output string.

---

## 4. Mutations & Derivations

### Secondary Construction: finalizeCleanSearch
**File**: `src/utils/cleanSearch.js:399-413`  
**Function**: `finalizeCleanSearch(input)`

**Purpose**: Normalize existing cleanSearch strings (uppercase, trim, collapse spaces)

**Implementation** (lines 405-413):
```javascript
function finalizeCleanSearch(input) {
  // If string, normalize and uppercase
  if (typeof input === 'string') {
    return input.trim().toUpperCase().replace(/\s+/g, ' ');
  }
  
  // If object (DTO), process as before
  return finalizeCleanSearchDTO(input);
}
```

**Does NOT change ordering** - only normalizes casing and whitespace.

---

### Legacy Function: toCanonicalCleanSearch
**File**: `src/utils/cleanSearch.js:315-325`  
**Function**: `toCanonicalCleanSearch(parts, userQueryEn)`  
**Status**: Deprecated (line 313: "Use buildCleanSearch instead")

**Implementation** (lines 316-324):
```javascript
function toCanonicalCleanSearch(parts, userQueryEn) {
  // Delegate to canonical buildCleanSearch function
  return buildCleanSearch({
    maker: parts.maker,
    model: parts.model,
    year: parts.year,
    subModel: parts.submodel,
    userQuery: userQueryEn,  // ← userQuery parameter
    engine: parts.engineName,
  });
}
```

**Maintains same ordering** via delegation to `buildCleanSearch()`.

---

## 5. Marketplace Consumption Points

### Amazon (Rainforest API)
**File**: `src/services/AmazonService.rainforest.js`  
**Lines**: 422-441 (query construction), 508 (API call)

**Fields Used**:
- `cleanSearch` → `search_term` parameter (as-is, no field extraction)

**Example API Request**:
```
GET /request?type=search&amazon_domain=amazon.com&search_term=TOYOTA%20CAMRY%202020%20brake%20pads%202.5L
```

**Ordering Impact**: Amazon receives the full cleanSearch string with userQuery before engine.

---

### eBay (Official Browse API)
**File**: `src/services/EbayService.official.js`  
**Lines**: 599-630 (query construction), 647 (API call)

**Fields Used**:
- `cleanSearch` → `q` parameter (as-is, no field extraction)

**Example API Request**:
```
GET /buy/browse/v1/item_summary/search?q=TOYOTA%20CAMRY%202020%20brake%20pads%202.5L&limit=20
```

**Ordering Impact**: eBay receives the full cleanSearch string with userQuery before engine.

---

## 6. Example Flow - Before/After Trace

### Input Payload (Example)
```json
{
  "maker": "TOYOTA",
  "model": "CAMRY",
  "year": 2020,
  "userQuery": "brake pads",
  "engine": "2.5L"
}
```

### Step 1: Controller Builds cleanSearch
**File**: `src/controllers/MarketplacesController.js:395-406`

**Input to buildCleanSearch**:
```javascript
{
  maker: "TOYOTA",
  model: "CAMRY",
  year: 2020,
  subModel: undefined,
  userQuery: "brake pads",  // Translated to English if needed
  engine: "2.5L"
}
```

**Output**:
```javascript
cleanSearch = "TOYOTA CAMRY 2020 brake pads 2.5L"
//                                 ^^^^^^^^^^^ ^^^
//                                 userQuery   engine
//                                 (5th token) (6th token)
```

**Ordering**: userQuery ("brake pads") appears at position 4-5, engine ("2.5L") at position 6.

---

### Step 2: Manager Receives cleanSearch
**File**: `src/managers/MarketplacesManager.js:254`

**Input**:
```javascript
{
  cleanSearch: "TOYOTA CAMRY 2020 brake pads 2.5L",
  country: "US",
  page: 1,
  correlationId: "req_123"
}
```

**Token Parsing** (lines 284-292):
```javascript
const tokens = "TOYOTA CAMRY 2020 brake pads 2.5L".split(/\s+/);
// tokens = ["TOYOTA", "CAMRY", "2020", "brake", "pads", "2.5L"]

const initialParts = {
  maker: tokens[0] || '',          // "TOYOTA"
  model: tokens[1] || '',          // "CAMRY"
  year: tokens[2] || '',           // "2020"
  submodel: tokens[3] || '',       // "brake" ⚠️ WRONG!
  engineName: tokens[4] || '',     // "pads"  ⚠️ WRONG!
  userQuery: tokens.slice(5).join(' ') || '',  // "2.5L" ⚠️ WRONG!
};
```

**⚠️ CRITICAL BUG**: Manager parsing assumes engine at position 4, but actual cleanSearch has userQuery at positions 4-5 and engine at position 6!

---

### Step 3: Services Consume cleanSearch
Both Amazon and eBay use the cleanSearch string as-is without parsing:

**Amazon**:
```javascript
queryParams.set('search_term', "TOYOTA CAMRY 2020 brake pads 2.5L");
```

**eBay**:
```javascript
queryParams.set('q', "TOYOTA CAMRY 2020 brake pads 2.5L");
```

**Result**: Marketplaces receive correct search string despite manager parsing bug.

---

## 7. Ordering Issue - Root Cause

### The Problem

**buildCleanSearch() produces**: `Maker Model Year [Submodel?] userQuery Engine`

**MarketplacesManager parses expecting**: `Maker Model Year Submodel Engine userQuery`

### Evidence

**buildCleanSearch() ordering** (src/utils/cleanSearch.js:290-296):
```javascript
tokens.push(makerNorm);      // Position 1
tokens.push(modelNorm);      // Position 2
tokens.push(yearNorm);       // Position 3
tokens.push(subModelNorm);   // Position 4 (if present)
tokens.push(userQueryNorm);  // Position 5 (or 4 if no submodel)
tokens.push(engineNorm);     // Position 6 (or 5 if no submodel)
```

**MarketplacesManager parsing** (src/managers/MarketplacesManager.js:284-292):
```javascript
const initialParts = {
  maker: tokens[0],           // Position 1 ✓
  model: tokens[1],           // Position 2 ✓
  year: tokens[2],            // Position 3 ✓
  submodel: tokens[3],        // Position 4 ✗ (expects submodel, gets userQuery)
  engineName: tokens[4],      // Position 5 ✗ (expects engine, gets userQuery cont'd)
  userQuery: tokens.slice(5).join(' '),  // Position 6+ ✗ (expects userQuery, gets engine)
};
```

### Impact

**Currently**: Services receive correct cleanSearch because they use it as-is (no parsing).

**Risk**: Any future logic that relies on manager's `initialParts` extraction will have incorrect field assignments.

---

## 8. Test Examples

### Test File: cleanSearch.test.js
**Location**: `tests/cleanSearch.test.js:1-93`

**Example Test Case** (lines 23-35):
```javascript
it('produces correct order: Maker Model Year userQuery Engine (no submodel)', () => {
  const input = {
    maker: 'TOYOTA',
    model: 'CAMRY',
    year: 2020,
    userQuery: 'brake pads',
    engine: '2.5L',
  };

  const result = buildCleanSearch(input);

  expect(result).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');
  //                                      ^^^^^^^^^^^ ^^^
  //                                      userQuery   engine
});
```

**Test shows**: userQuery before engine is the intended design.

---

### Test File: utils/cleanSearch.spec.js
**Location**: `tests/utils/cleanSearch.spec.js:1-50`

**Example Test Case** (lines 38-50):
```javascript
it('produces correct order with submodel: Maker Model Year Submodel userQuery Engine', () => {
  const input = {
    maker: 'KIA',
    model: 'SPORTAGE',
    year: 2017,
    subModel: 'LX',
    userQuery: 'brakes',
    engine: 'G4FJ',
  };

  const result = buildCleanSearch(input);

  expect(result).toBe('KIA SPORTAGE 2017 LX brakes G4FJ');
  //                                       ^^ ^^^^^^ ^^^^
  //                                       SM userQ  eng
});
```

**Test confirms**: When submodel present, order is: Maker Model Year Submodel userQuery Engine.

---

## 9. Conclusion

### Source of Truth
**File**: `src/utils/cleanSearch.js`  
**Function**: `buildCleanSearch()` (lines 278-300)  
**Format**: `"Maker Model Year [Submodel?] userQuery Engine"`

### Ordering Definition
The canonical ordering that places **userQuery BEFORE engine** is defined at:
- **Line 263**: Documentation comment
- **Lines 294-295**: Implementation (userQueryNorm pushed before engineNorm)

### Inconsistency Found
**MarketplacesManager** (src/managers/MarketplacesManager.js:284-292) parses cleanSearch with incorrect field position assumptions:
- Assumes engine at position 4
- Assumes userQuery starts at position 5+
- **Reality**: userQuery is at position 4-5, engine at position 6

**Mitigation**: Services use cleanSearch as-is without parsing, so marketplace results are correct.

**Risk**: Future features that depend on manager's `initialParts` extraction will have incorrect data.

---

## 10. Files & Line References

| Layer | File | Function/Section | Lines | Role |
|-------|------|-----------------|-------|------|
| **Route** | src/routes/marketplaces.routes.js | POST /api/marketplaces | 30 | HTTP mapping |
| **Schema** | src/schemas/marketplaces.schema.js | MarketplacesSearchSchema | 25-105 | Input validation |
| **Controller** | src/controllers/MarketplacesController.js | search() | 301-501 | Translation & cleanSearch builder |
| **Builder** | src/utils/cleanSearch.js | buildCleanSearch() | 278-300 | **PRIMARY CONSTRUCTION** |
| **Builder** | src/utils/cleanSearch.js | toCanonicalCleanSearch() | 315-325 | Legacy wrapper (deprecated) |
| **Builder** | src/utils/cleanSearch.js | finalizeCleanSearch() | 399-413 | Normalization only |
| **Manager** | src/managers/MarketplacesManager.js | aggregateMarketplaces() | 252-499 | Fan-out orchestration |
| **Manager** | src/managers/MarketplacesManager.js | Token parsing | 284-292 | **INCONSISTENT PARSING** |
| **Service** | src/services/AmazonService.rainforest.js | search() | 397-732 | Amazon API consumption |
| **Service** | src/services/EbayService.official.js | search() | 560-771 | eBay API consumption |

---

## 11. Recommendations

### 1. Fix Manager Parsing Logic
**File**: `src/managers/MarketplacesManager.js:284-292`

**Current (Incorrect)**:
```javascript
const initialParts = {
  maker: tokens[0] || '',
  model: tokens[1] || '',
  year: tokens[2] || '',
  submodel: tokens[3] || '',       // ✗ Gets userQuery
  engineName: tokens[4] || '',     // ✗ Gets userQuery
  userQuery: tokens.slice(5).join(' ') || '',  // ✗ Gets engine
};
```

**Proposed Fix**:
```javascript
// Parse according to actual buildCleanSearch() format:
// "Maker Model Year [Submodel?] userQuery Engine"

// Strategy: Extract engine last (known patterns), userQuery is remainder
const makerIdx = 0;
const modelIdx = 1;
const yearIdx = 2;

// Extract engine (last token if matches engine pattern)
const lastToken = tokens[tokens.length - 1] || '';
const enginePattern = /^([A-Z]\d[A-Z]{1,3}|\d[A-Z]{2,4}|[A-Z]{2,3}\d{2,4}|\d\.\d[LT]?)$/i;
const engineName = enginePattern.test(lastToken) ? lastToken : '';

// Remaining tokens (position 3 to before engine) are submodel + userQuery
const remainingTokens = tokens.slice(3, engineName ? -1 : tokens.length);

// Heuristic: If first remaining token is short & all caps, likely submodel
const submodel = (remainingTokens.length > 1 && 
                 remainingTokens[0].length <= 3 && 
                 /^[A-Z]+$/.test(remainingTokens[0])) 
                 ? remainingTokens[0] 
                 : '';

// Rest is userQuery
const userQuery = submodel 
  ? remainingTokens.slice(1).join(' ') 
  : remainingTokens.join(' ');

const initialParts = {
  maker: tokens[makerIdx] || '',
  model: tokens[modelIdx] || '',
  year: tokens[yearIdx] || '',
  submodel,
  engineName,
  userQuery,
};
```

### 2. Add Unit Tests for Manager Parsing
Create tests that verify manager correctly extracts fields from various cleanSearch formats:
- With submodel: "TOYOTA CAMRY 2020 SE brake pads 2.5L"
- Without submodel: "HONDA CIVIC 2019 oil filter"
- Multi-word userQuery: "KIA SPORTAGE 2017 brake pad set G4FJ"

### 3. Document Canonical Format
Add explicit documentation in `MarketplacesManager.js` that references `buildCleanSearch()` format to prevent future drift.

### 4. Consider Structured DTO
Instead of parsing space-delimited strings, pass structured parts object through entire chain to avoid ambiguity.

---

**Report Generated**: October 29, 2025  
**Audit Type**: Read-only (no code modifications)  
**Status**: Complete

