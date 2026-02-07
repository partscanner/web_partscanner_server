# MongoDB Logging Integration Test

## Overview

End-to-end integration test that verifies marketplace search logging to MongoDB works correctly.

**Test File:** `tests/integration/MarketplaceMongoLogging.test.js`

## What It Tests

1. ✅ **Successful logging**: POST to `/api/marketplaces` creates a document in MongoDB
2. ✅ **Document structure**: Validates all required fields match the schema
3. ✅ **Privacy protection**: Verifies VIN detection blocks logging
4. ✅ **Graceful degradation**: API works even when `LOGS_ENABLED=false`
5. ✅ **Missing fields**: Logger handles optional fields gracefully (null values)
6. ✅ **Fire-and-forget**: HTTP response is not blocked by logging
7. ✅ **Data validation**: Checks string capping, field types, date objects

## Prerequisites

### 1. MongoDB Atlas Configured

Ensure these environment variables are set in `.env`:

```bash
MONGODB_URI="mongodb+srv://user:password@cluster.mongodb.net/?retryWrites=true&w=majority"
MONGODB_DB_NAME="partscanner_logs"  # Optional, defaults to this
LOGS_ENABLED=true                    # Required for test to run
```

### 2. Test Database (Optional)

For isolation, you can use a separate test database:

```bash
# In .env
MONGODB_DB_NAME="partscanner_logs_test"
```

The test will automatically clean up created documents, so production DB can be used safely.

## Running the Test

### Run Only MongoDB Logging Test

```bash
NODE_OPTIONS=--experimental-vm-modules jest tests/integration/MarketplaceMongoLogging.test.js --runInBand
```

### Run All Integration Tests (includes MongoDB test)

```bash
npm run test:int:mock
```

### Run with Verbose Output

```bash
NODE_OPTIONS=--experimental-vm-modules jest tests/integration/MarketplaceMongoLogging.test.js --runInBand --verbose
```

### Run with Debug Logging

```bash
LOG_LEVEL=debug NODE_OPTIONS=--experimental-vm-modules jest tests/integration/MarketplaceMongoLogging.test.js --runInBand
```

## Test Output

### Successful Run

```
=== MongoDB Logging Test Setup ===
  LOGS_ENABLED: true
  MONGODB_URI: SET
  MONGODB_DB_NAME: partscanner_logs

POST /api/marketplaces - MongoDB Logging Integration
  
=== Test: MongoDB Logging ===
  Initial document count: 42
  Sending POST /api/marketplaces...
  ✅ Request completed in 1523ms
  ✅ Response valid: cleanSearch="KIA SPORTAGE 2017 front brake pads 2.0"
  Waiting for MongoDB write (500ms)...
  Querying MongoDB for logged document...
  ✅ Document found in MongoDB
     _id: 6563a1b2c9d4e5f6a7b8c9d0
     status: success
     createdAt: 2025-11-15T10:30:45.123Z
  ✅ Root fields valid (createdAt, durationMs, status)
  ✅ Request fields valid
     userQuery: "front brake pads"
     cleanSearch: "KIA SPORTAGE 2017 front brake pads 2.0"
     language: "en"
  ✅ Providers object valid
     Providers logged: amazon, ebay, madeinchina
     amazon: enabled=true, items=10
     ebay: enabled=true, items=5
     madeinchina: enabled=true, items=8
  ✅ Results array valid (23 items)
     First result:
       providerId: amazon
       title: "Front Brake Pads for KIA Sportage 2017..."
       price: 45.99 USD
  ✅ Meta fields valid
     userLanguage: en
     frontendVersion: null
     ipHash: null
  ✅ Privacy check passed (no VIN detected)
  ✅ Document count increased: 42 → 43

=== Test Result ===
  ✅ ALL VALIDATIONS PASSED
  Document ID: 6563a1b2c9d4e5f6a7b8c9d0
  Status: success
  Results: 23 items logged
  Request latency: 1523ms
  Log duration: 1545ms
    ✓ should log marketplace search to MongoDB after successful request (2045ms)

=== Test: VIN Detection ===
  Initial document count: 43
  Sending request with VIN in userQuery...
  ✅ Request rejected with 400 (VIN detected in controller)
  ✅ Document count unchanged: 43 → 43
  ✅ VIN protection working correctly
    ✓ should handle VIN detection and block logging (634ms)

=== Test: LOGS_ENABLED=false ===
  Temporarily disabled logging
  Sending request...
  ✅ Request succeeded even with logging disabled
  ✅ Logging state restored
    ✓ should gracefully handle logging when LOGS_ENABLED=false (1234ms)

=== Test: Missing Required Fields ===
  Sending request with minimal fields...
  ✅ Request succeeded
  ✅ Optional fields logged as null
     subModel: null
     engine: null
  ✅ Document still logged successfully
    ✓ should handle missing fields gracefully in logger (1823ms)

=== Cleanup ===
  Deleted 2 test document(s)

🎯 MongoDB Logging Test Completed

Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
```

### Skipped (MongoDB Not Configured)

```
⚠️  MONGODB_URI not configured - skipping test
```

The test gracefully skips if MongoDB is not configured, allowing CI/CD to pass without MongoDB credentials.

## What Gets Tested

### 1. Document Structure Validation

```javascript
{
  _id: ObjectId("..."),
  createdAt: Date,              // ✅ Is Date object
  durationMs: Number,           // ✅ > 0
  status: String,               // ✅ 'success' | 'partial' | 'error'
  
  request: {
    maker: String,              // ✅ Matches input
    model: String,              // ✅ Matches input
    year: Number,               // ✅ Matches input
    subModel: String | null,    // ✅ Optional field
    engine: String | null,      // ✅ Optional field
    userQuery: String,          // ✅ Matches input
    language: String,           // ✅ 'en' | 'non-en' | 'other'
    cleanSearch: String,        // ✅ Non-empty, canonical format
  },
  
  providers: {
    [providerId]: {
      enabled: Boolean,         // ✅ Is boolean
      itemCount: Number,        // ✅ >= 0
      errorCode: String | null,
      errorMessage: String | null,
      latencyMs: Number | null,
    }
  },
  
  results: [{
    providerId: String,         // ✅ Matches provider
    title: String,              // ✅ <= 500 chars
    price: Number | null,
    currency: String | null,
    url: String,                // ✅ <= 1000 chars
    imageUrl: String | null,
    condition: String | null,
    deliveryText: String | null,
  }],
  
  meta: {
    userLanguage: String,       // ✅ Matches request
    frontendVersion: String | null,
    ipHash: null,               // ✅ Always null (privacy)
  }
}
```

### 2. Privacy Validation

- ✅ No VIN numbers in any field (17-char pattern detection)
- ✅ No raw IP addresses (`ipHash` always null)
- ✅ String length capping (title: 500, url: 1000)

### 3. Edge Cases

- ✅ Minimal payload (only required fields)
- ✅ Optional fields logged as `null`
- ✅ VIN detection blocks entire request (400 error)
- ✅ Logging disabled still allows API to work

## Cleanup

The test automatically cleans up created documents in `afterAll()`:

```javascript
afterAll(async () => {
  // Delete all test documents by _id
  await collection.deleteMany({
    _id: { $in: testDocumentIds }
  });
  
  // Close MongoDB connection
  await closeMongo();
});
```

This ensures:
- No leftover test data in MongoDB
- Idempotent tests (can run multiple times)
- Safe to use production database

## Manual Verification

After running the test, you can verify in MongoDB Atlas:

1. Go to MongoDB Atlas → Clusters → Browse Collections
2. Select database: `partscanner_logs` (or your custom DB name)
3. Select collection: `marketplace_search_logs`
4. Look for documents with:
   - `request.userQuery: "front brake pads"`
   - `request.maker: "KIA"`
   - Recent `createdAt` timestamp

**Note:** Test documents are deleted after test completion, so you may not see them unless you check during the test run.

## Troubleshooting

### Test Fails: "MongoDB not configured"

**Cause:** `MONGODB_URI` not set in `.env`

**Solution:**
1. Add `MONGODB_URI` to `.env`
2. Set `LOGS_ENABLED=true`
3. Restart test

### Test Fails: "Connection timeout"

**Cause:** MongoDB Atlas not accessible

**Solutions:**
- Check MongoDB Atlas IP whitelist
- Verify connection string is correct
- Check MongoDB cluster is running
- Test connection: `node scripts/test-mongo-logger.js`

### Test Passes but No Document Found

**Cause:** Logging might be disabled or timing issue

**Solutions:**
- Verify `LOGS_ENABLED=true` in `.env`
- Increase wait time (currently 500ms)
- Check server logs for `mongo-log:success`

### Test Creates Duplicate Documents

**Cause:** Cleanup failed in previous run

**Solution:**
- Manually delete test documents from MongoDB Atlas
- Check `afterAll()` hook is executing
- Verify no Jest timeout killing cleanup

## CI/CD Integration

### Skip on CI Without MongoDB

```yaml
# .github/workflows/test.yml
- name: Run Integration Tests
  env:
    LOGS_ENABLED: false  # Skip MongoDB tests in CI
  run: npm run test:int:mock
```

### Run on CI With MongoDB

```yaml
# .github/workflows/test.yml
- name: Run Integration Tests
  env:
    MONGODB_URI: ${{ secrets.MONGODB_URI_TEST }}
    MONGODB_DB_NAME: partscanner_logs_test
    LOGS_ENABLED: true
  run: npm run test:int:mock
```

## Performance

- **Full test suite**: ~30-60 seconds (includes external API calls)
- **Single test**: ~2-3 seconds per test
- **MongoDB operations**: ~100-200ms per query/insert
- **API request**: ~1-2 seconds (depends on marketplaces)

## Related Files

- **Test**: `tests/integration/MarketplaceMongoLogging.test.js`
- **Logger**: `src/services/MongoMarketplaceLogService.js`
- **Config**: `src/config/mongo.js`
- **Controller**: `src/controllers/MarketplacesController.js`

## Next Steps

After test passes:
1. ✅ Verify test output shows all validations passed
2. ✅ Check MongoDB Atlas for document structure
3. ✅ Run test multiple times to verify cleanup works
4. ✅ Add test to CI/CD pipeline
5. ✅ Monitor test execution time in CI










