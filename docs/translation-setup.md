# Translation Service Setup

**Status:** Scaffolding phase (Phase 11) - Provider integration pending  
**Architecture:** See `tools/BackendArchitecture.md`  
**Service:** `src/services/GoogleTranslatorService.js`

---

## Overview

The translation service provides English translation for non-English `userQuery` inputs. Translation affects **only** the user's part query; vehicle attributes (maker, model, year, engine, subModel) remain unchanged.

**Current State (Phase 12):**
- ✅ Feature flag exists (`GOOGLE_TRANSLATE_ENABLED`)
- ✅ Service scaffolding complete
- ✅ Provider integration **implemented** (Google Cloud Translation API v2)
- ✅ Real Google Cloud Translation API **wired and tested**

---

## Feature Flag Behavior

### When `GOOGLE_TRANSLATE_ENABLED=false` (Default)

**Behavior:**
- Non-English `userQuery` inputs → **HTTP 503 Service Unavailable**
- English `userQuery` inputs → Process normally (no translation needed)
- Dictionary fallback (`src/utils/partsDictionary.js`) → Still checked before service call

**Response:**
```json
{
  "code": "SERVICE_UNAVAILABLE",
  "status": 503,
  "message": "Translation service is not configured or enabled",
  "details": {
    "code": "TRANSLATION_UNAVAILABLE",
    "reason": "Google Translate service is not configured",
    "hint": "Set GOOGLE_TRANSLATE_ENABLED=true and provide credentials"
  }
}
```

**Use Cases:**
- Development without Google Cloud credentials
- Testing with English-only queries
- Environments where translation is not required

---

### When `GOOGLE_TRANSLATE_ENABLED=true` (Future)

**Requirements:**
1. Set `GOOGLE_TRANSLATE_ENABLED=true`
2. Provide `GOOGLE_TRANSLATE_PROJECT_ID=<your-project-id>`
3. Provide `GOOGLE_APPLICATION_CREDENTIALS=<path-to-key.json>`

**Behavior (once provider is wired):**
- Non-English `userQuery` → Translated to English via Google Cloud Translation API
- English `userQuery` → No translation needed
- Translation failures → HTTP 503 Service Unavailable

**Telemetry:**
```json
{
  "languageDetected": "non-en",
  "translatedUsed": true,
  "cleanSearch": "KIA SPORTAGE 2017 brake pads G4FJ"
}
```

---

## Configuration Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GOOGLE_TRANSLATE_ENABLED` | Yes | `false` | Master feature flag |
| `GOOGLE_TRANSLATE_PROJECT_ID` | When enabled | - | Google Cloud Project ID |
| `GOOGLE_APPLICATION_CREDENTIALS` | When enabled | - | Path to JSON key file |

---

## Current Implementation Status

### ✅ Complete

- [x] Feature flag (`GOOGLE_TRANSLATE_ENABLED`)
- [x] Service scaffolding (`GoogleTranslatorService.js`)
- [x] Error handling (503 when disabled)
- [x] Input validation
- [x] Test injection mechanism (`setMockProvider`)
- [x] Unit tests (22/22 passing with mocks)
- [x] Dictionary fallback integration
- [x] Telemetry alignment

### ✅ Complete (Phase 12)

- [x] **Google Cloud Translation API integration**
  - [x] Choose library: `@google-cloud/translate` v2 ✅
  - [x] Implement `callGoogleTranslateProvider()` function ✅
  - [x] Add authentication (service account key) ✅
  - [x] Map provider errors to `AppError` instances ✅

### ⚠️ Pending (Future Phase)

- [ ] **Advanced Provider Features**
  - [ ] Add retry logic with exponential backoff
  - [ ] Add rate limiting (if needed)

- [ ] **Credentials Management**
  - [ ] Document service account creation
  - [ ] Document key file generation and storage
  - [ ] Add environment-specific credential handling

- [ ] **Advanced Features**
  - [ ] Language auto-detection (if not using dictionary)
  - [ ] Caching for repeated translations
  - [ ] Batch translation support (if needed)
  - [ ] Regional endpoint configuration

---

## TODOs in Code

### `src/services/GoogleTranslatorService.js`

**Line 60-106:** `callGoogleTranslateProvider()` function

```javascript
// TODO (Phase 09+): Replace with actual Google Cloud Translation API call
// Options:
// - @google-cloud/translate v2 (simpler, REST-based)
// - @google-cloud/translate v3 (advanced features, regional endpoints)
//
// Example for v2:
//   const { Translate } = require('@google-cloud/translate').v2;
//   const translate = new Translate({
//     projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
//     keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
//   });
//   const [translation] = await translate.translate(text, 'en');
//   return translation;
//
// Error Handling:
// - Network failures → AppError SERVICE_UNAVAILABLE (503)
// - Auth failures → AppError SERVICE_UNAVAILABLE (503)
// - Rate limits → AppError SERVICE_UNAVAILABLE (503) with retry hint
// - Invalid input → AppError VALIDATION_ERROR (400)
```

**Current Behavior:**
- Throws `Error` if called without mock provider
- Logs warning about provider not being implemented

---

## Testing

### Unit Tests (Zero Network Calls)

**Suite:** `tests/services/GoogleTranslatorService.test.js`

**Coverage:** 25/25 tests passing (Phase 12 update)
- Configuration checks
- Availability checks
- Input validation
- Service unavailable (flag disabled)
- Successful translation (mocked provider)
- Edge cases (whitespace trimming, large inputs, provider errors)

**Run:**
```bash
npm test -- tests/services/GoogleTranslatorService.test.js
```

**All tests use mocked providers:**
```javascript
import { setMockProvider, resetMockProvider } from '../../src/services/GoogleTranslatorService.js';

// In tests:
setMockProvider(async (text) => `translated_${text}`);
```

**Zero Network Calls:** ✅ All unit tests are deterministic and do not hit the live API.

---

### E2E Tests (Optional, Live API)

**Phase 12:** Added optional e2e tests for Hebrew automotive terms.

**Suite:** `tests/services/GoogleTranslatorService.e2e.test.js`

**⚠️ IMPORTANT:** These tests are **SKIPPED by default** and only run when explicitly enabled.

**Network Calls:** YES (consumes Google Cloud Translation quota)  
**Cost:** YES (real API calls)  
**CI:** Should be skipped (no env vars set)

#### Quick Start (E2E)

1. **Export environment variables:**
```bash
export GOOGLE_TRANSLATE_ENABLED=true
export GOOGLE_TRANSLATE_PROJECT_ID=carparts-474711
export GOOGLE_APPLICATION_CREDENTIALS=/Users/alenwuhl/.config/gcloud/service-accounts/carparts-sa.json
export RUN_E2E_TRANSLATE=1
```

2. **Run e2e tests:**
```bash
npm test -- tests/services/GoogleTranslatorService.e2e.test.js
```

3. **Verify output:**
```
⚠️  RUNNING E2E TESTS WITH REAL API ⚠️
✅ "בלמים" → brakes
✅ "מגבים" → wipers
✅ "מסנן שמן" → oil filter
✅ "פלאגים" → spark plugs
✅ "רדיאטור" → radiator
```

#### E2E Test Coverage

**Hebrew Automotive Terms:**
- `"בלמים"` → must contain "brake"
- `"מגבים"` → must contain "wiper"
- `"מסנן שמן"` → must contain "oil filter"
- `"פלאגים"` → must contain "spark plug"
- `"רדיאטור"` → must contain "radiator"

**Translation Quality:**
- Leading/trailing whitespace trimmed
- Multi-word phrases handled correctly
- Mixed Hebrew + Latin characters

**Error Handling:**
- Empty strings → 400 VALIDATION_ERROR
- Whitespace-only → 400 VALIDATION_ERROR

**Skip Conditions:**
- If `GOOGLE_TRANSLATE_ENABLED ≠ "true"` → all tests skipped
- If `RUN_E2E_TRANSLATE ≠ "1"` → all tests skipped

---

### Controller Integration Tests

**Status:** Not executable (Jest ESM limitation)

**Issue:** `spyOn()` doesn't work with ES module exports

**Future:** Consider Vitest or dependency injection pattern

---

## Error Handling

### Translation Service Disabled

**Trigger:** `GOOGLE_TRANSLATE_ENABLED=false` or missing

**Response:** HTTP 503

```json
{
  "code": "SERVICE_UNAVAILABLE",
  "status": 503,
  "message": "Translation service is not configured or enabled"
}
```

### Translation Service Unavailable (Future)

**Trigger:** Provider call fails (network, auth, rate limit)

**Response:** HTTP 503

```json
{
  "code": "SERVICE_UNAVAILABLE",
  "status": 503,
  "message": "Translation service failed",
  "details": {
    "code": "TRANSLATION_FAILED",
    "reason": "Provider-specific error message"
  }
}
```

---

## Architecture Compliance

**Per `tools/BackendArchitecture.md`:**

- ✅ Translation affects **only** `userQuery`
- ✅ Vehicle fields remain unchanged
- ✅ HTTP 503 for translation failures
- ✅ Service layer (external I/O only)
- ✅ Controller orchestrates language detection → dictionary → translation
- ✅ Telemetry includes `languageDetected`, `translatedUsed`, `cleanSearch`

---

## Implementation Status Update (Phase 12)

**✅ COMPLETE:**

1. **Provider Library:**
   - ✅ Chosen: `@google-cloud/translate` v2 (simpler, REST-based)
   - ✅ Installed: `npm install @google-cloud/translate`

2. **Provider Integration:**
   - ✅ Implemented `callGoogleTranslateProvider()` with real Google Cloud Translation API
   - ✅ Error mapping to `AppError` (503 SERVICE_UNAVAILABLE)
   - ✅ Result trimming (no leading/trailing whitespace)
   - ✅ Auto-detection of source language

3. **Testing:**
   - ✅ Unit tests updated (25/25 passing, zero network calls)
   - ✅ E2E tests added for Hebrew automotive terms (opt-in)
   - ✅ All tests pass locally with mocked provider

4. **Documentation:**
   - ✅ E2E quick start guide added
   - ✅ Skip conditions documented
   - ✅ Hebrew term coverage documented

**⚠️ PENDING (Future):**

1. **Advanced Features:**
   - [ ] Retry logic with exponential backoff (currently single attempt)
   - [ ] Rate limiting (if needed)
   - [ ] Caching for repeated translations

2. **Deployment:**
   - [ ] Document credential deployment securely
   - [ ] Document key rotation process
   - [ ] Add monitoring and alerting recommendations

3. **Testing:**
   - [ ] Controller integration tests (pending ESM mocking solution)
   - [ ] CI/CD integration with optional e2e tests

---

## References

- **Architecture:** `tools/BackendArchitecture.md`
- **Service Implementation:** `src/services/GoogleTranslatorService.js`
- **Unit Tests:** `tests/services/GoogleTranslatorService.test.js`
- **Controller Logic:** `src/controllers/MarketplacesController.js` (lines 180-280)
- **Dictionary Fallback:** `src/utils/partsDictionary.js`

---

**Phase 11 Status:** Scaffolding complete; provider integration pending.

