# Phase 5 – Amazon Rainforest API Validation

**Date:** October 12, 2025  
**Purpose:** Execute comprehensive validation of the Amazon Rainforest API integration independently, verifying product search, Hebrew translation, ILS price conversion, and DTO normalization.

## Summary

This phase validates the Amazon (Rainforest API) integration implemented in Phase 3, ensuring all features work correctly in isolation before full system integration. eBay and other marketplaces are disabled during this validation to focus exclusively on Amazon functionality.

### Validation Scope

- ✅ Product search via Rainforest API
- ✅ Hebrew translation pipeline
- ✅ ILS currency conversion
- ✅ DTO normalization and schema consistency
- ✅ Error handling and graceful degradation
- ✅ Latency benchmarking
- ✅ Telemetry validation

## Environment Preparation

### Required Configuration

Update `.env` file with the following configuration:

```bash
# Enable Amazon only (disable all other marketplaces for focused testing)
MARKET_AMAZON_ENABLED=true
MARKET_EBAY_ENABLED=false
MARKET_TEMU_ENABLED=false
MARKET_ALI_EXPRESS_ENABLED=false
MARKET_MADE_IN_CHINA_ENABLED=false

# Amazon Rainforest API Configuration
RAINFOREST_API_KEY=your_rapidapi_key_here
AMAZON_DOMAIN=amazon.com
AMAZON_LANGUAGE=en_US
AMAZON_DELIVERY_COUNTRY=IL
CUSTOMER_LOCATION=Israel
CURRENCY=ILS
AMAZON_TIMEOUT_MS=10000
AMAZON_RETRIES=2

# Google Translate Configuration (for Hebrew translation)
GOOGLE_TRANSLATE_ENABLED=true
GOOGLE_TRANSLATE_PROJECT_ID=carparts-474711
GOOGLE_APPLICATION_CREDENTIALS=/Users/alenwuhl/.config/gcloud/service-accounts/carparts-sa.json

# Debug mode for detailed logging
MARKET_DEBUG=true
```

### Server Restart

```bash
cd /Users/alenwuhl/Downloads/Development/projects/amazon-proxy-server
npm start
```

**Expected Console Output:**
```
[INFO] [AMAZON-RAINFOREST] Service initialized with configuration
[INFO] Amazon: { enabled: true, host: 'rainforest-api.p.rapidapi.com', ... }
[WARN] eBay service disabled
```

## Test Suite

### Test 1: Health Check Validation

**Objective:** Verify service configuration and availability.

**Request:**
```bash
curl -X GET http://localhost:3001/api/health
```

**Expected Response:**
```json
{
  "status": "healthy",
  "services": {
    "amazon": "enabled",
    "ebay": "disabled",
    "temu": "disabled",
    "aliexpress": "disabled",
    "madeinchina": "disabled"
  },
  "timestamp": "2025-10-12T16:00:00.000Z"
}
```

**Validation Criteria:**
- ✅ Amazon service shows as "enabled"
- ✅ All other services show as "disabled"
- ✅ HTTP 200 status code
- ✅ Response time < 100ms

**Result:** [ ] PASS  [ ] FAIL

---

### Test 2: Functional Product Search

**Objective:** Retrieve products from Amazon Rainforest API with proper DTO normalization.

**Request:**
```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "TOYOTA",
    "model": "COROLLA",
    "year": "2019",
    "engine": "2ZR-FE",
    "userQuery": "air filter"
  }'
```

**Derived cleanSearch:**
```
"TOYOTA COROLLA 2019 air filter 2ZR-FE"
```

**Expected Response Structure:**
```json
{
  "results": {
    "amazon": [
      {
        "url": "https://www.amazon.com/dp/...",
        "title": "Air Filter for Toyota Corolla 2019",
        "titleHebrew": "מסנן אוויר לטויוטה קורולה 2019",
        "image": "https://m.media-amazon.com/images/...",
        "price": 24.99,
        "currency": "USD",
        "priceILS": 84.97,
        "id": "B08XYZ1234",
        "source": "amazon",
        "deliveryCountry": "IL"
      }
      // ... more products (up to 50)
    ],
    "ebay": [],
    "temu": [],
    "aliexpress": [],
    "madeinchina": []
  },
  "errors": {
    "ebay": "disabled",
    "temu": "disabled",
    "aliexpress": "disabled",
    "madeinchina": "disabled"
  },
  "telemetry": {
    "totalLatencyMs": 1400,
    "providersQueried": 1,
    "providersSucceeded": 1,
    "providersFailed": 0,
    "totalItems": 10,
    "allProvidersDisabled": false
  }
}
```

**Validation Criteria:**
- ✅ `results.amazon` contains array of products (length > 0)
- ✅ All other marketplace arrays are empty
- ✅ HTTP 200 status code
- ✅ `telemetry.providersQueried` equals 1
- ✅ `telemetry.providersSucceeded` equals 1

**Result:** [ ] PASS  [ ] FAIL

**Actual Item Count:** _________

---

### Test 3: DTO Schema Consistency

**Objective:** Verify all products follow the standard DTO schema with no undefined fields.

**Validation Script:**
```javascript
// Save response to variable and run:
const products = response.results.amazon;

products.forEach((product, index) => {
  const requiredFields = [
    'url', 'title', 'titleHebrew', 'image',
    'price', 'currency', 'priceILS', 'id',
    'source', 'deliveryCountry'
  ];
  
  requiredFields.forEach(field => {
    if (product[field] === undefined) {
      console.error(`Product ${index}: Missing field '${field}'`);
    }
  });
  
  if (product.source !== 'amazon') {
    console.error(`Product ${index}: Invalid source '${product.source}'`);
  }
  
  if (product.deliveryCountry !== 'IL') {
    console.error(`Product ${index}: Invalid deliveryCountry '${product.deliveryCountry}'`);
  }
});
```

**Expected Output:**
```
No errors (all fields present and valid)
```

**Validation Criteria:**
- ✅ All required fields present in every product
- ✅ No `undefined` values
- ✅ `source` always equals "amazon"
- ✅ `deliveryCountry` always equals "IL"
- ✅ URLs are valid and start with "https://"

**Result:** [ ] PASS  [ ] FAIL

**Schema Violations Found:** _________

---

### Test 4: Hebrew Translation Validation

**Objective:** Verify Google Translate integration produces accurate Hebrew titles.

**Test 4a: Translation Enabled**

**Configuration:**
```bash
GOOGLE_TRANSLATE_ENABLED=true
```

**Sample Products to Examine:**

| English Title | Expected Hebrew (approximate) | Actual Hebrew |
|---------------|------------------------------|---------------|
| "Air Filter for Toyota Corolla 2019" | "מסנן אוויר לטויוטה קורולה 2019" | ___________ |
| "Brake Pads Front Set" | "רפידות בלם ערכה קדמית" | ___________ |
| "Engine Oil Filter" | "מסנן שמן מנוע" | ___________ |

**Validation Criteria:**
- ✅ `titleHebrew` contains Hebrew characters (Unicode range U+0590 to U+05FF)
- ✅ `titleHebrew` is different from `title`
- ✅ Translation is contextually appropriate
- ✅ No translation errors in logs

**Console Logs Expected:**
```
[DEBUG] hebrew-translation:success { service: 'amazon-rainforest', originalLength: 42, translatedLength: 35 }
```

**Result:** [ ] PASS  [ ] FAIL

---

**Test 4b: Translation Disabled (Fallback Test)**

**Configuration:**
```bash
GOOGLE_TRANSLATE_ENABLED=false
```

**Expected Behavior:**
- `titleHebrew` equals `title` (English fallback)
- No translation API calls made
- Service continues to function normally

**Console Logs Expected:**
```
[DEBUG] google-translate:not-configured:using-original-text
```

**Validation Criteria:**
- ✅ `titleHebrew` equals `title` for all products
- ✅ HTTP 200 status code (no errors)
- ✅ Products still returned successfully

**Result:** [ ] PASS  [ ] FAIL

---

### Test 5: Currency Conversion Validation

**Objective:** Verify USD to ILS conversion uses correct rate (3.4) and proper rounding.

**Test Cases:**

| Input Price | Currency | Expected priceILS | Actual priceILS | Pass/Fail |
|-------------|----------|-------------------|-----------------|-----------|
| 20.00 | USD | 68.00 | _________ | [ ] |
| 50.00 | USD | 170.00 | _________ | [ ] |
| 45.99 | USD | 156.37 | _________ | [ ] |
| 100.00 | ILS | 100.00 | _________ | [ ] |
| 19.95 | USD | 67.83 | _________ | [ ] |

**Conversion Formula:**
```javascript
priceILS = Math.round(priceUSD * 3.4 * 100) / 100
```

**Validation Criteria:**
- ✅ All USD prices converted correctly (× 3.4)
- ✅ ILS prices remain unchanged
- ✅ Rounding to 2 decimal places
- ✅ No NaN or null values for valid prices

**Result:** [ ] PASS  [ ] FAIL

**Conversion Errors Found:** _________

---

### Test 6: Error Handling Validation

**Objective:** Verify graceful error handling for various failure scenarios.

**Test 6a: Missing API Key**

**Configuration:**
```bash
RAINFOREST_API_KEY=
```

**Expected Response:**
```json
{
  "code": "SERVICE_UNAVAILABLE",
  "status": 503,
  "message": "Rainforest API key not configured"
}
```

**Result:** [ ] PASS  [ ] FAIL

---

**Test 6b: Invalid API Key**

**Configuration:**
```bash
RAINFOREST_API_KEY=invalid_key_12345
```

**Expected Response:**
```json
{
  "code": "UPSTREAM_ERROR",
  "status": 400,
  "message": "Rainforest API returned error: 403"
}
```

**Console Logs Expected:**
```
[ERROR] [DEBUG] Rainforest API error response { provider: 'amazon-rainforest', status: 403, hint: '403 often indicates: wrong key...' }
```

**Result:** [ ] PASS  [ ] FAIL

---

**Test 6c: Network Timeout**

**Configuration:**
```bash
AMAZON_TIMEOUT_MS=100  # Very short timeout to force failure
```

**Expected Response:**
```json
{
  "code": "UPSTREAM_ERROR",
  "status": 503,
  "message": "Rainforest API request timeout"
}
```

**Result:** [ ] PASS  [ ] FAIL

---

**Test 6d: Empty Search Query**

**Request:**
```json
{
  "maker": "",
  "model": "",
  "year": "",
  "engine": "",
  "userQuery": ""
}
```

**Expected Response:**
```json
{
  "code": "VALIDATION_ERROR",
  "status": 400,
  "message": "cleanSearch cannot be empty"
}
```

**Result:** [ ] PASS  [ ] FAIL

---

**Test 6e: Malformed API Response**

**Objective:** Simulate API returning invalid JSON.

**Expected Behavior:**
- Graceful error handling
- No server crash
- Appropriate error message returned

**Result:** [ ] PASS  [ ] FAIL

---

### Test 7: Latency Benchmark

**Objective:** Measure average response time for Amazon Rainforest API integration.

**Test Methodology:**
Run the same search query 5 times and record latency:

```bash
# Run 5 times
for i in {1..5}; do
  curl -X POST http://localhost:3001/api/marketplaces \
    -H "Content-Type: application/json" \
    -d '{"maker":"TOYOTA","model":"COROLLA","year":"2019","engine":"2ZR-FE","userQuery":"air filter"}' \
    -w "\nTime: %{time_total}s\n"
done
```

**Latency Results:**

| Run | Total Latency (ms) | Items Returned | Translation Time (approx) |
|-----|-------------------|----------------|---------------------------|
| 1   | _________         | _________      | _________                 |
| 2   | _________         | _________      | _________                 |
| 3   | _________         | _________      | _________                 |
| 4   | _________         | _________      | _________                 |
| 5   | _________         | _________      | _________                 |
| **Average** | _________  | _________      | _________                 |

**Expected Range:** 1200ms - 1600ms

**Validation Criteria:**
- ✅ Average latency within acceptable range
- ✅ No extreme outliers (>3000ms)
- ✅ Consistent item counts across runs
- ✅ `telemetry.latencyMs` matches observed time

**Result:** [ ] PASS  [ ] FAIL

**Performance Notes:**
_______________________________________________________________________

---

### Test 8: Telemetry Validation

**Objective:** Verify telemetry object contains all required fields with correct values.

**Expected Telemetry Structure:**
```json
{
  "cleanSearchLength": 38,
  "country": "US",
  "page": 1,
  "latencyMs": 1350,
  "timestamp": "2025-10-12T16:00:00.000Z",
  "phase": 3,
  "service": "rainforest_api"
}
```

**Validation Criteria:**
- ✅ `phase` equals 3
- ✅ `service` equals "rainforest_api"
- ✅ `latencyMs` is a number > 0
- ✅ `timestamp` is valid ISO 8601 format
- ✅ `cleanSearchLength` matches actual cleanSearch length
- ✅ `country` reflects delivery country

**Result:** [ ] PASS  [ ] FAIL

---

### Test 9: Parallel Translation Performance

**Objective:** Verify translation happens in parallel for multiple products.

**Methodology:**
1. Search returns 10+ products
2. Observe logs for translation timing
3. Calculate total translation time

**Expected Behavior:**
- Translations happen concurrently (Promise.all)
- Total translation time ≈ slowest single translation (not sum of all)
- Approximate: 300-500ms for 10 translations (parallel)

**Console Logs to Observe:**
```
[DEBUG] hebrew-translation:success { service: 'amazon-rainforest', originalLength: 42, translatedLength: 35 }
[DEBUG] hebrew-translation:success { service: 'amazon-rainforest', originalLength: 38, translatedLength: 32 }
... (10 times)
```

**Result:** [ ] PASS  [ ] FAIL

**Translation Time (total):** _________

---

### Test 10: eBay Isolation Verification

**Objective:** Confirm eBay service is completely disabled and doesn't impact Amazon results.

**Configuration:**
```bash
MARKET_EBAY_ENABLED=false
```

**Validation Criteria:**
- ✅ `results.ebay` is empty array `[]`
- ✅ `errors.ebay` equals "disabled"
- ✅ No eBay API calls in network logs
- ✅ No eBay-related errors in console
- ✅ Amazon results unaffected by eBay status

**Console Logs Expected:**
```
[WARN] eBay service disabled
```

**Result:** [ ] PASS  [ ] FAIL

---

## Sample Normalized Product Objects

### Example 1: Standard Product
```json
{
  "url": "https://www.amazon.com/dp/B08N5WRWNW",
  "title": "K&N Premium Cabin Air Filter for Toyota Corolla 2019-2023",
  "titleHebrew": "מסנן אוויר פרימיום K&N לטויוטה קורולה 2019-2023",
  "image": "https://m.media-amazon.com/images/I/71abc123.jpg",
  "price": 29.99,
  "currency": "USD",
  "priceILS": 101.97,
  "id": "B08N5WRWNW",
  "source": "amazon",
  "deliveryCountry": "IL"
}
```

### Example 2: Product with Missing Image
```json
{
  "url": "https://www.amazon.com/dp/B07XYZ5678",
  "title": "Premium Engine Air Filter",
  "titleHebrew": "מסנן אוויר מנוע פרימיום",
  "image": null,
  "price": 19.95,
  "currency": "USD",
  "priceILS": 67.83,
  "id": "B07XYZ5678",
  "source": "amazon",
  "deliveryCountry": "IL"
}
```

### Example 3: Product in ILS
```json
{
  "url": "https://www.amazon.com/dp/B09ABC9012",
  "title": "Genuine Toyota Air Filter",
  "titleHebrew": "מסנן אוויר טויוטה מקורי",
  "image": "https://m.media-amazon.com/images/I/61def456.jpg",
  "price": 85.00,
  "currency": "ILS",
  "priceILS": 85.00,
  "id": "B09ABC9012",
  "source": "amazon",
  "deliveryCountry": "IL"
}
```

---

## Test Results Summary

| Test # | Test Name | Status | Notes |
|--------|-----------|--------|-------|
| 1 | Health Check | [ ] PASS [ ] FAIL | |
| 2 | Functional Product Search | [ ] PASS [ ] FAIL | |
| 3 | DTO Schema Consistency | [ ] PASS [ ] FAIL | |
| 4a | Hebrew Translation (Enabled) | [ ] PASS [ ] FAIL | |
| 4b | Translation Fallback | [ ] PASS [ ] FAIL | |
| 5 | Currency Conversion | [ ] PASS [ ] FAIL | |
| 6a | Missing API Key | [ ] PASS [ ] FAIL | |
| 6b | Invalid API Key | [ ] PASS [ ] FAIL | |
| 6c | Network Timeout | [ ] PASS [ ] FAIL | |
| 6d | Empty Search Query | [ ] PASS [ ] FAIL | |
| 6e | Malformed Response | [ ] PASS [ ] FAIL | |
| 7 | Latency Benchmark | [ ] PASS [ ] FAIL | |
| 8 | Telemetry Validation | [ ] PASS [ ] FAIL | |
| 9 | Parallel Translation | [ ] PASS [ ] FAIL | |
| 10 | eBay Isolation | [ ] PASS [ ] FAIL | |

**Overall Pass Rate:** _____ / 15 tests passed

---

## Translation Accuracy Assessment

### Sample Translations

| English | Hebrew | Accuracy (1-5) | Notes |
|---------|--------|----------------|-------|
| "Air Filter for Toyota Corolla 2019" | _____________ | [ ] | |
| "Brake Pads Front Set" | _____________ | [ ] | |
| "Engine Oil Filter" | _____________ | [ ] | |
| "Windshield Wiper Blades" | _____________ | [ ] | |
| "Premium Cabin Air Filter" | _____________ | [ ] | |

**Average Accuracy Score:** _____ / 5

**Translation Issues Found:**
- _______________________________________________________________________
- _______________________________________________________________________

---

## Performance Metrics

### Average Response Times

| Metric | Value | Target | Status |
|--------|-------|--------|--------|
| Total Request Latency | _____ms | 1200-1600ms | [ ] ✅ [ ] ⚠️ |
| Rainforest API Call | _____ms | 800-1200ms | [ ] ✅ [ ] ⚠️ |
| Translation (10 items) | _____ms | 300-500ms | [ ] ✅ [ ] ⚠️ |
| DTO Normalization | _____ms | <100ms | [ ] ✅ [ ] ⚠️ |

### Throughput

| Metric | Value |
|--------|-------|
| Average Items per Request | _____ |
| Successful Translations | _____% |
| Failed Normalizations | _____ |

---

## Known Issues & Observations

### Issues Found

1. **Issue:** _________________________________________________________
   - **Severity:** [ ] Critical  [ ] High  [ ] Medium  [ ] Low
   - **Impact:** _________________________________________________________
   - **Workaround:** _____________________________________________________

2. **Issue:** _________________________________________________________
   - **Severity:** [ ] Critical  [ ] High  [ ] Medium  [ ] Low
   - **Impact:** _________________________________________________________
   - **Workaround:** _____________________________________________________

### Observations

- _______________________________________________________________________
- _______________________________________________________________________
- _______________________________________________________________________

---

## Production Readiness Assessment

### Checklist

- [ ] All core functionality tests pass
- [ ] Hebrew translation works accurately
- [ ] Currency conversion is correct
- [ ] Error handling is robust
- [ ] Latency is within acceptable range
- [ ] DTO schema is consistent
- [ ] No undefined or null fields in required properties
- [ ] Translation fallback works correctly
- [ ] Telemetry data is complete
- [ ] Service isolation confirmed (eBay disabled)

### Recommendation

**Status:** [ ] READY FOR PRODUCTION  [ ] NEEDS FIXES  [ ] BLOCKED

**Justification:**
_______________________________________________________________________
_______________________________________________________________________
_______________________________________________________________________

---

## Declaration

Based on the validation results above:

**Amazon Rainforest API Integration Status:**

[ ] ✅ **FULLY VALIDATED AND PRODUCTION-READY**
[ ] ⚠️ **VALIDATED WITH MINOR ISSUES** (see Known Issues section)
[ ] ❌ **NOT READY FOR PRODUCTION** (critical issues found)

**Signed by:** _________________________________  
**Date:** October 12, 2025  
**Phase:** 5 - Amazon Rainforest Validation

---

## Next Steps

Upon successful validation:

1. **If PASS:** Proceed to Phase 5B - eBay Official API Validation
2. **If ISSUES FOUND:** Address critical/high severity issues before proceeding
3. **Documentation:** Archive this validation report in project documentation
4. **Monitoring:** Set up production monitoring for Amazon service metrics

**Phase 5B Preview:**
- Independent validation of eBay Official API (similar test suite)
- OAuth token lifecycle testing
- eBay-specific field validation
- Combined Amazon + eBay integration testing (Phase 6)

---

## Appendix: Validation Commands

### Quick Test Script

Save as `scripts/test-amazon-validation.sh`:

```bash
#!/bin/bash

echo "=== Amazon Rainforest API Validation ==="
echo ""

echo "1. Health Check..."
curl -s http://localhost:3001/api/health | jq '.services.amazon'

echo ""
echo "2. Product Search..."
curl -s -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"COROLLA","year":"2019","engine":"2ZR-FE","userQuery":"air filter"}' \
  | jq '{
    amazon_count: (.results.amazon | length),
    first_title: .results.amazon[0].title,
    first_hebrew: .results.amazon[0].titleHebrew,
    first_price: .results.amazon[0].priceILS,
    telemetry: .telemetry
  }'

echo ""
echo "=== Validation Complete ==="
```

**Run:**
```bash
chmod +x scripts/test-amazon-validation.sh
./scripts/test-amazon-validation.sh
```

---

**Phase 5 Status:** ⏳ In Progress  
**Migration Safety:** ✅ Full rollback capability maintained  
**Service Under Test:** Amazon Rainforest API (Phase 3 implementation)

