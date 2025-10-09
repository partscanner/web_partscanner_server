# Translation Service Setup

**Status:** Scaffolding phase (Phase 11) - Provider integration pending  
**Architecture:** See `tools/BackendArchitecture.md`  
**Service:** `src/services/GoogleTranslatorService.js`

---

## Overview

The translation service provides English translation for non-English `userQuery` inputs. Translation affects **only** the user's part query; vehicle attributes (maker, model, year, engine, subModel) remain unchanged.

**Current State (Phase 11):**
- ✅ Feature flag exists (`GOOGLE_TRANSLATE_ENABLED`)
- ✅ Service scaffolding complete
- ⚠️ Provider integration **not yet implemented**
- ⚠️ Real Google Cloud Translation API **not wired**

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

### ⚠️ Pending (Future Phase)

- [ ] **Google Cloud Translation API integration**
  - [ ] Choose library: `@google-cloud/translate` v2 or v3
  - [ ] Implement `callGoogleTranslateProvider()` function
  - [ ] Add authentication (service account key)
  - [ ] Add retry logic with exponential backoff
  - [ ] Add rate limiting (if needed)
  - [ ] Map provider errors to `AppError` instances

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

**Coverage:** 22/22 tests passing
- Configuration checks
- Availability checks
- Input validation
- Service unavailable (flag disabled)
- Successful translation (mocked provider)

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

## Next Steps (Future Phase)

1. **Choose Provider Library:**
   - Evaluate `@google-cloud/translate` v2 vs v3
   - Consider latency, features, and regional endpoints

2. **Set Up Google Cloud Project:**
   - Create project
   - Enable Cloud Translation API
   - Create service account
   - Generate JSON key file

3. **Implement Provider Integration:**
   - Wire `callGoogleTranslateProvider()` with real API
   - Add retry logic and error mapping
   - Test with real credentials in staging

4. **Update Tests:**
   - Add integration tests (if ESM mocking resolved)
   - Test with real API in CI/CD (optional)

5. **Document Deployment:**
   - How to deploy credentials securely
   - How to rotate keys
   - Monitoring and alerting recommendations

---

## References

- **Architecture:** `tools/BackendArchitecture.md`
- **Service Implementation:** `src/services/GoogleTranslatorService.js`
- **Unit Tests:** `tests/services/GoogleTranslatorService.test.js`
- **Controller Logic:** `src/controllers/MarketplacesController.js` (lines 180-280)
- **Dictionary Fallback:** `src/utils/partsDictionary.js`

---

**Phase 11 Status:** Scaffolding complete; provider integration pending.

