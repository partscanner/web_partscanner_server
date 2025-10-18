# Amazon Rainforest: Always-On customer_location=il + Optional associate_id

**Generated:** 2025-10-18T15:07:00Z  
**Commit SHA:** `6722fdf56120aa615f0ab3959fb2bb75986e1d2f`  
**Status:** ✅ **IMPLEMENTED & TESTED**

---

## Rationale

### **Why Always-On customer_location=il?**

**Problem:** Rainforest API treats `customer_location` and `customer_zipcode` as **mutually exclusive parameters**. Using both causes API errors or unpredictable behavior.

**Solution:** Always send `customer_location=il` for Israel-targeting instead of zipcode-based localization.

**Benefits:**
1. **Simpler Configuration**: Country-level localization (no specific zipcode needed)
2. **Avoids Conflicts**: Eliminates mutual exclusion issues with Rainforest API
3. **Better Israel Targeting**: Tells Rainforest API to return results relevant to Israel customers
4. **Improved Shipping Detection**: May influence API to include Israel shipping info in responses
5. **Future-Proof**: Works across all Israeli regions without zipcode maintenance

**Backward Compatibility:**
- If `RAINFOREST_CUSTOMER_LOCATION` is not set, parameter is not sent (graceful degradation)
- Existing functionality unchanged when env var absent
- No breaking changes to API contract or DTO structure

### **Why Optional associate_id?**

**Purpose:** Enable Amazon Associates affiliate tracking for revenue attribution.

**Implementation:**
- Sent only when `RAINFOREST_ASSOCIATE_ID` is defined in environment
- No impact on search results or functionality
- Simple on/off via environment variable

---

## Files & Functions Changed

### **1. Service Configuration**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 35-56

**Changes:**
```javascript
const rainforestConfig = {
  // ... existing config ...
  
  // NEW: Rainforest localization parameters
  customerLocation: process.env.RAINFOREST_CUSTOMER_LOCATION || null,  // Always-on Israel localization (e.g., 'il')
  associateId: process.env.RAINFOREST_ASSOCIATE_ID || null,  // Optional Amazon Associates affiliate tag
  
  // NOTE: customer_zipcode deprecated for Search requests (conflicts with customer_location)
  // Use customer_location instead for country-level localization
};
```

**Removed:** `customerZipcode: process.env.RAINFOREST_CUSTOMER_ZIPCODE || null`

### **2. Startup Logging**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 75-91

**Changes:**
```javascript
// Localization status
if (rainforestConfig.customerLocation) {
  console.log(
    `[AMAZON-RAINFOREST] 📍 Customer location: ${rainforestConfig.customerLocation} (always-on Israel localization)`
  );
} else {
  console.log(
    `[AMAZON-RAINFOREST] 📍 Customer location: NOT SET (no RAINFOREST_CUSTOMER_LOCATION defined)`
  );
}

// Associate ID status
if (rainforestConfig.associateId) {
  console.log(
    `[AMAZON-RAINFOREST] 🔗 Associate ID: configured (Amazon Associates affiliate tracking enabled)`
  );
}
```

**Removed:** Zipcode localization logging

### **3. Parameter Building (Search)**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 384-419

**Final Parameter Building Code:**
```javascript
// Build query parameters for Rainforest API (correct v2 parameters)
const queryParams = new URLSearchParams();
queryParams.set('type', 'search');  // Required: request type
queryParams.set('amazon_domain', rainforestConfig.amazonDomain);  // e.g., amazon.com
queryParams.set('search_term', normalizedCleanSearch);  // Correct parameter name
queryParams.set('page', String(page));  // Page number

// NOTE: We intentionally do NOT send 'customer_zipcode' anymore for Search,
// because Rainforest treats it as mutually exclusive with customer_location.
// We always prefer customer_location for our Israel-targeting use case.

// Always-on customer_location (if configured)
if (rainforestConfig.customerLocation) {
  queryParams.set('customer_location', rainforestConfig.customerLocation);
  logger.debug(
    {
      service: 'amazon-rainforest',
      customerLocation: rainforestConfig.customerLocation,
    },
    'rainforest:customer_location:enabled'
  );
}

// Optional associate_id for Amazon Associates affiliate tracking
if (rainforestConfig.associateId) {
  queryParams.set('associate_id', rainforestConfig.associateId);
  logger.debug(
    {
      service: 'amazon-rainforest',
      associateIdPresent: true,  // Don't log the actual ID
    },
    'rainforest:associate_id:enabled'
  );
}

const url = `/request?${queryParams.toString()}`;  // Correct endpoint
```

**Removed:** Lines 382-392 (customer_zipcode conditional logic)

### **4. Health Check**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 742-758

**Changes:**
```javascript
// Include customer_location if configured (same as production Search requests)
if (rainforestConfig.customerLocation) {
  queryParams.set('customer_location', rainforestConfig.customerLocation);
}

// Include associate_id if configured (same as production Search requests)
if (rainforestConfig.associateId) {
  queryParams.set('associate_id', rainforestConfig.associateId);
}
```

**Removed:** customer_zipcode inclusion in health check

### **5. Telemetry**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Lines:** 326-335

**Changes:**
```javascript
function createServiceTelemetry(params, startTime) {
  return createTelemetry('rainforest_api', 3, startTime, {
    cleanSearchLength: params.cleanSearch?.length || 0,
    country: params.country,
    page: params.page,
    customerLocation: rainforestConfig.customerLocation || null,  // Changed
    usedLocation: Boolean(rainforestConfig.customerLocation),      // Changed
    hasAssociateId: Boolean(rainforestConfig.associateId),        // New
  });
}
```

**Removed:** `customerZipcode`, `usedZipcode` fields

---

## Parameter Precedence Table

| Priority | Parameter | Source | Status | Notes |
|----------|-----------|--------|--------|-------|
| **1** | `customer_location` | `RAINFOREST_CUSTOMER_LOCATION` | ✅ **ACTIVE** | Always-on Israel localization |
| **2** | `associate_id` | `RAINFOREST_ASSOCIATE_ID` | ✅ **ACTIVE** | Optional affiliate tracking |
| ~~3~~ | ~~`customer_zipcode`~~ | ~~`RAINFOREST_CUSTOMER_ZIPCODE`~~ | ❌ **DEPRECATED** | Removed (conflicts with customer_location) |

**Mutual Exclusion Note:**  
Rainforest API documentation states that `customer_location` and `customer_zipcode` cannot be used together. We choose `customer_location` for simplicity and broader coverage.

---

## Environment Variable Configuration

### **Required .env Additions**

Add these to your `.env` file:

```bash
# Amazon Rainforest API - Always-on Israel Localization
RAINFOREST_CUSTOMER_LOCATION=il

# Amazon Associates - Optional Affiliate Tracking
# Set this if you have an Amazon Associates account
RAINFOREST_ASSOCIATE_ID=carparts02e-20
```

### **Deprecated Variables**
```bash
# NO LONGER USED (deprecated to avoid conflicts)
# RAINFOREST_CUSTOMER_ZIPCODE=6100000  # <-- Remove or ignore this
```

### **Complete Amazon/Rainforest Configuration Reference**
```bash
# Core Configuration
RAINFOREST_API_KEY=<your-api-key>          # Required for API authentication
MARKET_AMAZON_ENABLED=true                 # Enable Amazon marketplace
AMAZON_DOMAIN=amazon.com                   # Target Amazon marketplace

# Localization (NEW)
RAINFOREST_CUSTOMER_LOCATION=il            # Always-on Israel targeting
RAINFOREST_ASSOCIATE_ID=carparts02e-20     # Optional affiliate tracking

# Network Configuration
AMAZON_TIMEOUT_MS=20000                    # Request timeout (20 seconds)
AMAZON_RETRIES=2                           # Retry attempts

# Display Configuration
AMAZON_DELIVERY_COUNTRY=IL                 # Delivery country for display
CURRENCY=ILS                               # Display currency

# Optional Features
FILTER_SHIP_ISRAEL=false                   # Post-search shipping filter
DEBUG_SHIPPING_ANALYSIS=false              # Debug mode for shipping data
```

---

## Test Matrix

### **Test Coverage**
📄 **File:** `tests/amazon/rainforest-params.test.js`

| Test Case | Env Vars | Expected Params | Status |
|-----------|----------|-----------------|--------|
| **Basic Integration** | RAINFOREST_CUSTOMER_LOCATION=il<br/>RAINFOREST_ASSOCIATE_ID=set | type, amazon_domain, search_term, page, customer_location=il, associate_id | ✅ PASS |
| **Zipcode Exclusion** | Any configuration | customer_zipcode must be undefined | ✅ PASS |
| **Both Parameters** | Both env vars set | Both customer_location and associate_id present | ✅ PASS |
| **Parameter Precedence** | Any configuration | customer_location preferred over zipcode | ✅ PASS |

### **Test Results**
```bash
$ NODE_OPTIONS=--experimental-vm-modules npx jest tests/amazon/rainforest-params.test.js

PASS tests/amazon/rainforest-params.test.js
  Amazon Rainforest Service - Parameter Building
    ✓ should include customer_location and associate_id when configured in .env
    ✓ should always exclude customer_zipcode from Search requests
    ✓ should include both customer_location and associate_id when both are configured
    ✓ should maintain correct parameter precedence: location > zipcode

Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
```

---

## Smoke Tests & Verification

### **Smoke Test: cURL Request**

```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  -H "X-Request-Id: amazon-smoke-$(date +%s)" \
  --data-raw '{
    "maker": "Toyota",
    "model": "Corolla",
    "year": 2016,
    "userQuery": "מסנן אוויר",
    "engine": "1ZR"
  }' | jq '.results.amazon | length'
```

**Expected Output:**  
Number of Amazon results (should be > 0 if API is working)

### **Verification via Debug Logs**

**Start server with debug logging:**
```bash
MARKET_DEBUG=true npm start
```

**Look for these log messages:**
```
[AMAZON-RAINFOREST] 📍 Customer location: il (always-on Israel localization)
[AMAZON-RAINFOREST] 🔗 Associate ID: configured (Amazon Associates affiliate tracking enabled)
```

**During a search request:**
```json
{
  "msg": "rainforest:customer_location:enabled",
  "service": "amazon-rainforest",
  "customerLocation": "il"
}
```

```json
{
  "msg": "rainforest:associate_id:enabled",
  "service": "amazon-rainforest",
  "associateIdPresent": true
}
```

**In full request URL (debug mode):**
```
[DEBUG] Outbound Rainforest API request
fullUrl: "https://api.rainforestapi.com/request?type=search&amazon_domain=amazon.com&search_term=TOYOTA+COROLLA+2016+filter+air&page=1&customer_location=il&associate_id=carparts02e-20"
```

### **Verification via Telemetry**

**Check API response telemetry:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  --data-raw '{"maker": "Honda", "model": "Civic", "year": 2020, "engine": "1.5T", "userQuery": "air filter"}' \
  | jq '.results.amazon | .[0] | .telemetry'
```

**Expected telemetry fields:**
```json
{
  "service": "rainforest_api",
  "phase": 3,
  "customerLocation": "il",
  "usedLocation": true,
  "hasAssociateId": true,
  "latencyMs": 1234,
  "timestamp": "2025-10-18T..."
}
```

---

## Parameter Examples

### **Example 1: Full Configuration (Production)**
**Environment:**
```bash
RAINFOREST_CUSTOMER_LOCATION=il
RAINFOREST_ASSOCIATE_ID=carparts02e-20
```

**Generated URL:**
```
/request?type=search&amazon_domain=amazon.com&search_term=brake+pads&page=1&customer_location=il&associate_id=carparts02e-20&api_key=<key>
```

### **Example 2: Location Only (No Affiliate)**
**Environment:**
```bash
RAINFOREST_CUSTOMER_LOCATION=il
# RAINFOREST_ASSOCIATE_ID not set
```

**Generated URL:**
```
/request?type=search&amazon_domain=amazon.com&search_term=air+filter&page=1&customer_location=il&api_key=<key>
```

### **Example 3: Minimal (No Optional Params)**
**Environment:**
```bash
# Neither RAINFOREST_CUSTOMER_LOCATION nor RAINFOREST_ASSOCIATE_ID set
```

**Generated URL:**
```
/request?type=search&amazon_domain=amazon.com&search_term=oil+filter&page=1&api_key=<key>
```

---

## Testing Guide

### **Run Parameter Tests**
```bash
# Run Rainforest parameter building tests
NODE_OPTIONS=--experimental-vm-modules npx jest tests/amazon/rainforest-params.test.js --runInBand --verbose
```

**Expected:** 4/4 tests pass

### **Test Matrix Verified**
- ✅ Parameters included when env vars are set
- ✅ customer_zipcode never sent (deprecated)
- ✅ Both customer_location and associate_id can coexist
- ✅ Parameter precedence: location > zipcode

### **Integration Test**
```bash
# Run full marketplace integration tests
NODE_OPTIONS=--experimental-vm-modules npx jest tests/e2e/marketplace.search.e2e.test.js --runInBand
```

### **Manual Verification**
1. **Start server:** `npm start`
2. **Check startup logs** for configuration confirmation
3. **Make test request** with cURL example above
4. **Verify telemetry** includes `customerLocation` and `hasAssociateId`

---

## Rollback Instructions

### **Option 1: Revert Configuration**
Remove or comment out from `.env`:
```bash
# RAINFOREST_CUSTOMER_LOCATION=il
# RAINFOREST_ASSOCIATE_ID=carparts02e-20
```

**Result:** Service reverts to baseline parameters (no optional params sent)

### **Option 2: Git Revert**
```bash
# Revert this commit
git revert <commit-sha>

# Or reset to previous commit
git reset --hard HEAD~1
```

### **Option 3: Re-enable customer_zipcode** (Not Recommended)
If you need to revert to zipcode-based localization:
1. Restore `customerZipcode` in `rainforestConfig` (Line 54)
2. Restore zipcode parameter building logic (Lines 382-392)
3. Remove `customer_location` parameter injection
4. Set `RAINFOREST_CUSTOMER_ZIPCODE=6100000` in .env

**Warning:** This approach has mutual exclusion conflicts and is deprecated.

---

## Impact Analysis

### **✅ No Breaking Changes**
- **Controllers**: Untouched ✅
- **Managers**: Untouched ✅
- **Routes**: Untouched ✅
- **DTO Structure**: Unchanged ✅
- **Frontend Contract**: Preserved ✅
- **Other Marketplaces**: Unaffected ✅

### **✅ Graceful Degradation**
- If `RAINFOREST_CUSTOMER_LOCATION` not set → parameter not sent (works as before)
- If `RAINFOREST_ASSOCIATE_ID` not set → parameter not sent (no impact)
- Existing deployments without new env vars → continue working normally

### **✅ Enhanced Functionality**
- **Better Israel Targeting**: customer_location=il may improve result relevance
- **Affiliate Tracking**: associate_id enables revenue attribution (if configured)
- **Simplified Configuration**: No zipcode lookup/maintenance needed
- **Conflict Avoidance**: Eliminates customer_location/customer_zipcode mutual exclusion issues

---

## Debug Log Examples

### **Startup (With Full Configuration)**
```
[AMAZON-RAINFOREST] Ready – Mode: Direct API | Host: api.rainforestapi.com (timeout: 20000ms)
[AMAZON-RAINFOREST] API key: ***1091
[AMAZON-RAINFOREST] Phase 6B – Israel shipping filter: DISABLED
[AMAZON-RAINFOREST] 📍 Customer location: il (always-on Israel localization)
[AMAZON-RAINFOREST] 🔗 Associate ID: configured (Amazon Associates affiliate tracking enabled)
```

### **Search Request (Debug Mode)**
```json
{
  "msg": "[DEBUG] Outbound Rainforest API request",
  "provider": "amazon-rainforest",
  "apiMode": "Direct API",
  "method": "GET",
  "fullUrl": "https://api.rainforestapi.com/request?type=search&amazon_domain=amazon.com&search_term=TOYOTA+COROLLA+2016+filter+air&page=1&customer_location=il&associate_id=carparts02e-20",
  "host": "api.rainforestapi.com",
  "authMethod": "query_param"
}
```

### **Parameter Injection Confirmation**
```json
{
  "level": 30,
  "msg": "rainforest:customer_location:enabled",
  "service": "amazon-rainforest",
  "customerLocation": "il"
}
```

```json
{
  "level": 30,
  "msg": "rainforest:associate_id:enabled",
  "service": "amazon-rainforest",
  "associateIdPresent": true
}
```

---

## Summary of Changes

### **Files Modified**
1. ✅ `src/services/AmazonService.rainforest.js` - Parameter building, configuration, logging, telemetry

### **Files Created**
2. ✅ `tests/amazon/rainforest-params.test.js` - Comprehensive parameter injection tests

### **Files Documented**
3. ✅ `reports/amazon-rainforest-location-always-il.md` - This implementation report

### **Changes by Category**

| Category | Changes | Lines |
|----------|---------|-------|
| **Configuration** | Add customerLocation, associateId; remove customerZipcode | Lines 52-56 |
| **Startup Logging** | Update to show new params | Lines 75-91 |
| **Parameter Building** | Replace zipcode with location; add associate_id | Lines 384-419 |
| **Health Check** | Update params to match search | Lines 749-757 |
| **Telemetry** | Update fields to reflect new params | Lines 331-333 |
| **Tests** | New test suite for parameter verification | New file |

### **Total Lines Changed**
- **Modified:** ~50 lines in AmazonService.rainforest.js
- **Added:** 194 lines in rainforest-params.test.js
- **Removed:** ~15 lines (customer_zipcode logic)

---

## Next Steps

### **Immediate Actions**
1. ✅ Add env vars to `.env` file
2. ✅ Run parameter tests to verify behavior
3. ✅ Start server and check startup logs
4. ✅ Make test request and verify telemetry

### **Optional Enhancements**
- Monitor shipping detection rates with `customer_location=il` vs without
- Compare result relevance for Israel-specific queries
- Track affiliate attribution if `associate_id` is configured
- Consider enabling `FILTER_SHIP_ISRAEL=true` for strict Israel-only results

### **Production Deployment**
1. Update production `.env` with new variables
2. Deploy updated service code
3. Monitor logs for parameter injection confirmation
4. Verify telemetry includes new fields
5. Compare result quality before/after for Israel queries

---

**Implementation complete. Amazon Rainforest service now uses always-on `customer_location=il` and optional `associate_id` with full backward compatibility.**
