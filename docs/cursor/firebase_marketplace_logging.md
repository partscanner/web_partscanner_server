# Firebase Marketplace Search Logging

**Feature:** Firestore logging for all `/api/marketplaces` search requests and responses  
**Branch:** `feature/firebase-marketplace-logging`  
**Status:** Implementation complete  
**Date:** 2025-11-14

---

## Table of Contents

1. [Overview](#overview)
2. [Firestore Data Model](#firestore-data-model)
3. [Firebase Admin Configuration](#firebase-admin-configuration)
4. [FirebaseSearchLogService](#firebasesearchlogservice)
5. [Integration Flow](#integration-flow)
6. [Privacy & Security](#privacy--security)
7. [Testing](#testing)
8. [Environment Variables](#environment-variables)
9. [Deployment](#deployment)
10. [Monitoring & Troubleshooting](#monitoring--troubleshooting)

---

## Overview

### Purpose

Log every marketplace search request to Firestore for:
- **Analytics:** Understand user search patterns and popular queries
- **Debugging:** Trace search results and provider behavior
- **Business Intelligence:** Track provider performance and availability
- **A/B Testing:** Enable future experimentation with search algorithms

### Key Features

✅ **Provider-agnostic schema** - Adding new marketplaces requires no schema changes  
✅ **Privacy-first** - No VIN numbers, no raw IP addresses  
✅ **Non-blocking** - Fire-and-forget logging never delays API responses  
✅ **Fail-safe** - Logging errors never break the `/api/marketplaces` endpoint  
✅ **Graceful degradation** - Works without Firebase configuration (no-op)

---

## Firestore Data Model

### Collection: `marketplace_search_logs`

Each document represents one marketplace search request.

### Document Schema

```javascript
{
  // Metadata
  createdAt: Timestamp,              // Firestore server timestamp
  durationMs: number,                // Total request duration (ms)
  status: 'success' | 'partial' | 'error',  // Overall search status

  // Request data (sanitized)
  request: {
    maker: string | null,            // Vehicle manufacturer (e.g., "KIA")
    model: string | null,            // Vehicle model (e.g., "SPORTAGE")
    year: number | null,             // Vehicle year (e.g., 2017)
    subModel: string | null,         // Vehicle submodel (e.g., "LX")
    engine: string | null,           // Engine code (e.g., "G4FJ")
    userQuery: string,               // User's search term (e.g., "brake pads")
    language: 'he' | 'en' | 'other', // Detected language
    cleanSearch: string,             // Canonical search string
  },

  // Provider-agnostic map (dynamic keys)
  providers: {
    [providerId: string]: {          // e.g., 'amazon', 'ebay', 'madeinchina'
      enabled: boolean,              // Was this provider queried?
      itemCount: number,             // Number of items returned
      errorCode: string | null,      // Error code if failed
      errorMessage: string | null,   // Error message if failed
      latencyMs: number | null,      // Provider response time (ms)
    },
  },

  // Results array (all items from all providers)
  results: [
    {
      providerId: string,                // 'amazon' | 'ebay' | 'madeinchina' | ...
      originProviderId: string | null,   // For future aggregator support
      marketplaceItemId: string | null,  // ASIN, eBay itemId, etc.
      title: string,                     // Product title (max 500 chars)
      price: number | null,              // Product price
      currency: string | null,           // Currency code (e.g., "USD")
      url: string,                       // Product URL (max 1000 chars)
      imageUrl: string | null,           // Product image URL
      condition: string | null,          // 'new', 'used', 'refurbished', etc.
      deliveryText: string | null,       // Delivery/shipping text
    },
  ],

  // Additional metadata
  meta: {
    userLanguage: 'he' | 'en' | 'other',  // User's language preference
    frontendVersion: string | null,       // Frontend app version
    ipHash: string | null,                // Hashed IP (never raw IP)
  },
}
```

### Schema Design Principles

1. **Provider Agnostic:** No hard-coded provider fields - `providers` and `results` use dynamic keys
2. **Privacy First:** No VIN, no raw IP, only hashed IP if needed
3. **Future Proof:** Adding new marketplaces requires no schema migration
4. **Performance:** Single document design (no subcollections) for fast writes
5. **Scalability:** If documents become too large, can migrate `results` to subcollection

### Status Values

- **`success`:** All enabled providers returned results without errors
- **`partial`:** Some providers succeeded, some failed
- **`error`:** All enabled providers failed

---

## Firebase Admin Configuration

### Environment Variables

Firebase configuration is **optional**. If not provided, logging is silently disabled.

#### Required Environment Variables

```bash
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk@your-project.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYour\nPrivate\nKey\n-----END PRIVATE KEY-----\n"
```

**Important:** `FIREBASE_PRIVATE_KEY` must have literal `\n` characters (double-escaped in JSON files).

### File: `src/config/env.js`

Firebase configuration added to centralized config object:

```javascript
firebase: {
  projectId: optional(process.env.FIREBASE_PROJECT_ID, ''),
  clientEmail: optional(process.env.FIREBASE_CLIENT_EMAIL, ''),
  privateKey: optional(process.env.FIREBASE_PRIVATE_KEY, ''),
  enabled: Boolean(
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  ),
}
```

### File: `src/config/firebase.js`

Firebase Admin SDK initialization:

```javascript
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './env.js';

let db = null;

if (config.firebase.enabled) {
  try {
    const app = getApps()[0] || initializeApp({
      credential: cert({
        projectId: config.firebase.projectId,
        clientEmail: config.firebase.clientEmail,
        privateKey: config.firebase.privateKey.replace(/\\n/g, '\n'),
      }),
    });

    db = getFirestore(app);
    console.log(`[FIREBASE] ✅ Firestore initialized for project: ${config.firebase.projectId}`);
  } catch (error) {
    console.error(`[FIREBASE] ❌ Failed to initialize:`, error.message);
    db = null;
  }
} else {
  console.log('[FIREBASE] ⚠️  Firebase not configured - search logging disabled');
}

export { db };
```

**Key Features:**
- Automatic initialization on module load
- Graceful degradation if credentials invalid
- Handles `\n` escaping in private key
- Prevents duplicate initialization (checks `getApps()`)

### Startup Logs

When the server starts, you'll see one of:

✅ **Success (Logging Enabled):**
```
[CONFIG] Firebase Configuration:
  FIREBASE_PROJECT_ID: my-project-123
  FIREBASE_CLIENT_EMAIL: firebase-adminsdk@my-project.iam.gserviceaccount.com
  FIREBASE_PRIVATE_KEY: SET (***-----BEGIN PRIVATE...)
  LOGS_ENABLED: true
[CONFIG] ✅ Firebase search logging ENABLED
[FIREBASE] ✅ Firestore initialized for project: my-project-123
```

⚠️ **Firebase Configured but Logging Disabled:**
```
[CONFIG] Firebase Configuration:
  FIREBASE_PROJECT_ID: my-project-123
  FIREBASE_CLIENT_EMAIL: firebase-adminsdk@my-project.iam.gserviceaccount.com
  FIREBASE_PRIVATE_KEY: SET (***-----BEGIN PRIVATE...)
  LOGS_ENABLED: false
[CONFIG] ⚠️  Firebase configured but LOGS_ENABLED=false, search logging DISABLED
[FIREBASE] ✅ Firestore initialized for project: my-project-123
```

⚠️ **Not Configured:**
```
[CONFIG] Firebase Configuration:
[CONFIG] ⚠️  Firebase NOT configured, search logging DISABLED
[FIREBASE] ⚠️  Firebase not configured - search logging disabled
```

❌ **Configuration Error:**
```
[CONFIG] Firebase Configuration:
  FIREBASE_PROJECT_ID: my-project-123
  FIREBASE_CLIENT_EMAIL: firebase-adminsdk@my-project.iam.gserviceaccount.com
  FIREBASE_PRIVATE_KEY: SET (***-----BEGIN PRIVATE...)
  LOGS_ENABLED: true
[CONFIG] ✅ Firebase search logging ENABLED
[FIREBASE] ❌ Failed to initialize Firebase Admin: Invalid credentials
```

---

## FirebaseSearchLogService

### File: `src/services/FirebaseSearchLogService.js`

#### Primary Function: `logMarketplaceSearch`

```javascript
/**
 * Log marketplace search to Firestore
 * Fire-and-forget logging that never throws errors
 */
export async function logMarketplaceSearch({ request, response, meta })
```

**Parameters:**

```javascript
{
  request: {
    maker: string | null,
    model: string | null,
    year: number | null,
    subModel: string | null,
    engine: string | null,
    userQuery: string,
    language: 'he' | 'en' | 'other',
    cleanSearch: string,
  },
  response: {
    reqId: string,
  },
  meta: {
    durationMs: number,
    status: 'success' | 'partial' | 'error',
    providers: {
      [providerId]: {
        enabled: boolean,
        itemCount: number,
        errorCode?: string,
        errorMessage?: string,
        latencyMs?: number,
      },
    },
    results: Array<NormalizedProduct>,
    userLanguage: string,
    frontendVersion?: string,
    ipHash?: string,
  },
}
```

**Behavior:**

1. **Graceful Degradation:** Returns silently if `db` is null (Firebase not configured)
2. **Privacy Check:** Rejects any request containing VIN-like patterns
3. **Validation:** Skips logging if required fields (`userQuery`, `cleanSearch`) are missing
4. **Error Handling:** Catches all errors, logs warnings, never throws
5. **Async:** Returns immediately, writes to Firestore asynchronously

**Error Handling:**

- `PERMISSION_DENIED` → Logs specific error about Firestore rules
- `UNAVAILABLE` → Logs temporary unavailability
- Any other error → Logs generic warning

### Helper Function: `buildSearchLogDocument`

Transforms controller data into Firestore document schema:

- Flattens provider results into `results` array
- Adds `providerId` to each result item
- Caps string lengths (title: 500 chars, URL: 1000 chars)
- Infers `status` if not provided
- Sets `createdAt` using `FieldValue.serverTimestamp()`

---

## Integration Flow

### POST /api/marketplaces Request Flow

```
┌─────────────────────────────────────────────────────────────┐
│ 1. Request arrives at MarketplacesController.search         │
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 2. Extract & validate input (maker, model, year, userQuery)│
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 3. Language detection & translation (if needed)             │
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 4. Build cleanSearch canonical format                       │
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 5. Call MarketplacesManager.aggregateMarketplaces           │
│    (parallel fan-out to Amazon/eBay/Made-in-China)          │
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 6. Build response object with results/errors/telemetry      │
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 7. ✨ FIREBASE LOGGING (fire-and-forget)                   │
│    logMarketplaceSearch({                                    │
│      request: { maker, model, year, cleanSearch, ... },     │
│      response: { reqId },                                    │
│      meta: { durationMs, status, providers, results },      │
│    })                                                        │
└────────────────────┬────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────────────────┐
│ 8. Return response to frontend (200 OK)                     │
└─────────────────────────────────────────────────────────────┘
```

### Integration Point: `src/controllers/MarketplacesController.js`

**Location:** After success logging, before sending HTTP response

```javascript
// Log success with telemetry
logger.info({ reqId, cleanSearch, ... }, 'marketplaces-controller:search:success');

// ✨ Firebase logging (fire-and-forget)
logMarketplaceSearch({
  request: {
    maker: maker || null,
    model: model || null,
    year: year || null,
    subModel: subModel || null,
    engine: finalEngine || null,
    userQuery: userQuery || '',
    language: languageDetected,
    cleanSearch: cleanSearch,
  },
  response: {
    reqId: reqId,
  },
  meta: {
    durationMs: totalLatency,
    status: /* inferred from telemetry */,
    providers: buildProvidersMap(aggregationResult.results, aggregationResult.errors),
    results: flattenResultsArray(aggregationResult.results),
    userLanguage: languageDetected,
    frontendVersion: req.headers['x-frontend-version'] || null,
    ipHash: null,
  },
}).catch(err => {
  logger.warn({ error: err.message }, 'firebase-log:unexpected-error');
});

res.status(200).json(response);
```

### Helper Functions

#### `buildProvidersMap(results, errors)`

Converts aggregation results into provider-agnostic map:

```javascript
{
  amazon: { enabled: true, itemCount: 10, errorCode: null, errorMessage: null },
  ebay: { enabled: true, itemCount: 8, errorCode: null, errorMessage: null },
  madeinchina: { enabled: false, itemCount: 0, errorMessage: 'disabled' },
}
```

#### `flattenResultsArray(results)`

Flattens provider-keyed results object into single array:

```javascript
// Input:
{
  amazon: [item1, item2],
  ebay: [item3, item4],
}

// Output:
[
  { ...item1, source: 'amazon' },
  { ...item2, source: 'amazon' },
  { ...item3, source: 'ebay' },
  { ...item4, source: 'ebay' },
]
```

---

## Privacy & Security

### No VIN Numbers

**Multiple layers of protection:**

1. **Schema:** VIN field explicitly excluded from `MarketplacesSearchSchema`
2. **Controller:** VIN detection regex rejects VIN-like patterns (400 error)
3. **Logging Service:** Additional VIN check before Firestore write (blocks logging)

**VIN Detection Patterns:**
- 17-character alphanumeric (standard VIN)
- 15-16 character variants
- "VIN" keyword + long alphanumeric sequence

### No Raw IP Addresses

**Current Implementation:**
- `ipHash` field provided but always set to `null`
- If IP hashing is implemented in the future, only hash is stored

**Best Practice for IP Hashing:**
```javascript
import crypto from 'crypto';

function hashIP(ip) {
  return crypto.createHash('sha256')
    .update(ip + process.env.IP_HASH_SALT)
    .digest('hex')
    .substring(0, 16);
}
```

### Firestore Security Rules

**Recommended rules for `marketplace_search_logs`:**

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Only authenticated backend can write
    match /marketplace_search_logs/{document=**} {
      allow write: if request.auth != null && request.auth.token.admin == true;
      allow read: if request.auth != null && request.auth.token.admin == true;
    }
  }
}
```

**Security Notes:**
- Backend uses Firebase Admin SDK (bypasses security rules)
- Rules protect against unauthorized access from other clients
- Consider adding field validation in rules for extra safety

---

## Testing

### Unit Tests

**File:** `tests/services/FirebaseSearchLogService.test.js`

**Test Coverage:**

✅ **Successful logging** - Verifies document structure and Firestore write  
✅ **VIN detection** - Blocks logging when VIN detected  
✅ **Missing fields** - Skips logging when required fields absent  
✅ **Error handling** - Catches Firestore errors without throwing  
✅ **Provider-agnostic** - Supports dynamic provider IDs  
✅ **String capping** - Limits title (500) and URL (1000) lengths  
✅ **Status inference** - Calculates status from provider results  
✅ **Firebase not configured** - Graceful no-op when db is null  

### Run Tests

```bash
# Run all tests
npm test

# Run Firebase logging tests only
npm test -- tests/services/FirebaseSearchLogService.test.js

# Run with coverage
npm run test:coverage
```

### Manual Testing

**1. Test with Firebase configured and logging enabled:**

```bash
# Set environment variables
export FIREBASE_PROJECT_ID=my-project-123
export FIREBASE_CLIENT_EMAIL=firebase-adminsdk@my-project.iam.gserviceaccount.com
export FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
export LOGS_ENABLED=true

# Start server
npm run dev

# Make test request
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "KIA",
    "model": "SPORTAGE",
    "year": 2017,
    "userQuery": "brake pads"
  }'

# Check Firestore Console for new document in marketplace_search_logs
```

**2. Test with Firebase configured but logging disabled:**

```bash
# Set Firebase credentials but disable logging
export FIREBASE_PROJECT_ID=my-project-123
export FIREBASE_CLIENT_EMAIL=firebase-adminsdk@my-project.iam.gserviceaccount.com
export FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
export LOGS_ENABLED=false

# Start server
npm run dev

# Should see: [CONFIG] ⚠️  Firebase configured but LOGS_ENABLED=false, search logging DISABLED

# Make request - should work normally without logging
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"KIA","model":"SPORTAGE","year":2017,"userQuery":"brake pads"}'

# No documents should appear in Firestore
```

**3. Test without Firebase (graceful degradation):**

```bash
# Don't set Firebase env variables (or set them to empty)
export LOGS_ENABLED=false
npm run dev

# Should see: [CONFIG] ⚠️  Firebase NOT configured, search logging DISABLED

# Make request - should work normally without logging
curl -X POST http://localhost:3001/api/marketplaces ...
```

**4. Test VIN protection:**

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "1HGBH41JXMN109186",
    "model": "SPORTAGE",
    "year": 2017,
    "userQuery": "brake pads"
  }'

# Should return 400: "VIN numbers or VIN-like strings are not allowed"
# Logging service will also block if VIN detected
```

---

## Environment Variables

### Required for Firebase Logging

| Variable | Description | Example |
|----------|-------------|---------|
| `FIREBASE_PROJECT_ID` | Firebase project ID | `my-project-123` |
| `FIREBASE_CLIENT_EMAIL` | Service account email | `firebase-adminsdk@...iam.gserviceaccount.com` |
| `FIREBASE_PRIVATE_KEY` | Service account private key | `"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"` |
| `LOGS_ENABLED` | Enable/disable Firestore logging | `true` or `false` |

**Important:** Both Firebase credentials AND `LOGS_ENABLED=true` must be set for logging to work.

### Optional

| Variable | Description | Default |
|----------|-------------|---------|
| `LOG_LEVEL` | Logging verbosity | `info` |

### Obtaining Firebase Credentials

1. **Go to Firebase Console:** https://console.firebase.google.com/
2. **Select your project**
3. **Project Settings → Service Accounts**
4. **Generate New Private Key**
5. Download JSON file containing:
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
   - `private_key` → `FIREBASE_PRIVATE_KEY`

**Important:** In environment variables, escape newlines as `\n` (literal backslash-n).

**Example `.env` file:**

```bash
# Firebase credentials
FIREBASE_PROJECT_ID=my-marketplace-project
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-abc123@my-project.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n"

# Enable/disable logging (REQUIRED)
LOGS_ENABLED=true
```

**Development/Local:**
```bash
# Disable logging in development
LOGS_ENABLED=false
```

**Production:**
```bash
# Enable logging in production
LOGS_ENABLED=true
```

---

## Deployment

### Production Checklist

- [ ] Firebase project created in production environment
- [ ] Service account created with Firestore write permissions
- [ ] Environment variables set in production deployment platform
- [ ] Firestore security rules configured
- [ ] Firestore indexes created (if needed for queries)
- [ ] Monitoring/alerting set up for write errors
- [ ] Cost alerts configured (Firestore write volume)

### Deployment Platforms

#### **Render.com / Railway.app / Heroku**

Set environment variables in platform dashboard:

```
FIREBASE_PROJECT_ID=...
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY=...
LOGS_ENABLED=true
```

#### **Docker / Kubernetes**

Use secrets or environment variables:

```yaml
env:
  - name: FIREBASE_PROJECT_ID
    valueFrom:
      secretKeyRef:
        name: firebase-secrets
        key: project-id
  - name: FIREBASE_CLIENT_EMAIL
    valueFrom:
      secretKeyRef:
        name: firebase-secrets
        key: client-email
  - name: FIREBASE_PRIVATE_KEY
    valueFrom:
      secretKeyRef:
        name: firebase-secrets
        key: private-key
```

### Performance Considerations

**Firestore Pricing (Free Tier):**
- 20,000 writes/day free
- $0.18 per 100,000 writes after free tier

**Estimated Costs:**
- 100 searches/day → 100 writes → Free
- 1,000 searches/day → 1,000 writes → Free
- 100,000 searches/month → ~3,300 writes/day → Free
- 1M searches/month → ~33,000 writes/day → ~$23.40/month

**Optimization Tips:**
- Batch writes if volume becomes very high
- Move `results` array to subcollection if documents exceed 1MB
- Implement sampling (log only 10% of searches) if needed

---

## Monitoring & Troubleshooting

### Application Logs

**Success:**
```
[firebase-log:success] docId: abc123, status: success, itemCount: 18, durationMs: 2145
```

**Skipped (not configured):**
```
[firebase-log:skipped:not-configured]
```

**Skipped (logs disabled):**
```
[firebase-log:skipped:logs-disabled]
```

**VIN detected:**
```
[firebase-log:blocked:vin-detected] vinDetected: true
```

**Missing fields:**
```
[firebase-log:skipped:missing-required-fields] hasUserQuery: false, hasCleanSearch: false
```

**Firestore error:**
```
[firebase-log:error] error: "Firestore write failed", code: "PERMISSION_DENIED"
[firebase-log:permission-denied] error: "Firestore permission denied - check Firebase rules"
```

### Firestore Console

**View logs:**
1. Go to Firebase Console → Firestore Database
2. Select `marketplace_search_logs` collection
3. View documents sorted by `createdAt` (descending)

### Common Issues

#### Issue: "Firebase not configured"

**Cause:** Missing environment variables

**Solution:**
```bash
# Check env variables are set
echo $FIREBASE_PROJECT_ID
echo $FIREBASE_CLIENT_EMAIL
echo $FIREBASE_PRIVATE_KEY

# If missing, set them in .env or deployment platform
```

#### Issue: "PERMISSION_DENIED"

**Cause:** Firestore security rules too restrictive

**Solution:**
- Backend uses Admin SDK which bypasses rules
- Check if service account credentials are correct
- Verify service account has Firestore write permissions

#### Issue: "Invalid credentials"

**Cause:** Malformed private key

**Solution:**
- Ensure `\n` in private key are literal backslash-n (not actual newlines)
- Check private key starts with `-----BEGIN PRIVATE KEY-----\n`
- Re-download service account JSON if still failing

#### Issue: "Documents not appearing in Firestore"

**Cause:** Logging silently failing

**Solution:**
1. Check application logs for `firebase-log:error`
2. Enable debug logging: `LOG_LEVEL=debug`
3. Verify Firestore database exists in correct region
4. Check network connectivity to Firebase

---

## Future Enhancements

### Potential Improvements

1. **IP Hash Implementation:**
   ```javascript
   ipHash: hashIP(req.ip)
   ```

2. **Per-Provider Latency:**
   Track latency in `MarketplacesManager.callProvider()` and include in `providers` map

3. **Sampling:**
   ```javascript
   if (Math.random() < 0.1) {  // Log 10% of searches
     await logMarketplaceSearch(...);
   }
   ```

4. **Batch Writes:**
   Queue writes and batch them for high-volume scenarios

5. **Analytics Queries:**
   - Most searched terms
   - Provider success rates
   - Average response times
   - Language distribution

6. **Firestore Indexes:**
   Create indexes for common queries:
   ```
   request.language + createdAt (DESC)
   status + createdAt (DESC)
   request.maker + request.model + createdAt (DESC)
   ```

---

## Appendix

### Related Files

```
src/
├── config/
│   ├── env.js                      # Firebase config added
│   └── firebase.js                 # Firebase Admin initialization
├── services/
│   └── FirebaseSearchLogService.js # Logging service
└── controllers/
    └── MarketplacesController.js   # Integration point

tests/
└── services/
    └── FirebaseSearchLogService.test.js  # Unit tests

docs/
└── cursor/
    ├── firebase_marketplace_logging.md   # This document
    └── backend_session_log.md            # Session log entry
```

### Dependencies Added

```json
{
  "dependencies": {
    "firebase-admin": "^12.0.0"
  }
}
```

### Git Branch

```bash
# Feature branch
git checkout feature/firebase-marketplace-logging

# View changes
git diff Production

# Merge when ready
git checkout Production
git merge feature/firebase-marketplace-logging
```

---

**Document Version:** 1.0  
**Last Updated:** 2025-11-14  
**Maintainer:** Backend Team

