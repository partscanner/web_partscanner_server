# Amazon Environment Variable Detection Issue

**Date:** October 13, 2025  
**Status:** ✅ RESOLVED  
**Engineer:** Backend Engineer

---

## Issue Summary

Amazon marketplace was showing as "disabled" in the `/api/marketplaces` endpoint response despite `MARKET_AMAZON_ENABLED=true` being set in the `.env` file.

**Symptom:**
```json
{
  "errors": {
    "amazon": "disabled"
  },
  "results": {
    "amazon": []
  }
}
```

---

## Root Cause Analysis

### Investigation Process

1. **Environment Variable Check:** Confirmed `MARKET_AMAZON_ENABLED=true` was set correctly
2. **Configuration Loading:** Verified boolean parsing was working correctly  
3. **Diagnostic Logging:** Added logging to trace configuration flow

### Root Cause Discovered

The issue was **NOT** with `MARKET_AMAZON_ENABLED` parsing, but with a **host/baseURL mismatch** validation error.

**Server Startup Logs Revealed:**
```
[CONFIG] Amazon Configuration Check:
  RAINFOREST_API_KEY: ***1091 ✅
  MARKET_AMAZON_API_KEY: ***1091 ✅
  MARKET_AMAZON_ENABLED: true ✅
  config.amazon.apiKey (before): ***1091 ✅
  config.amazon.enabled (before): true ✅
[CONFIG] ✅ Amazon service enabled with Rainforest API key
  config.amazon.apiKey (after): ***1091 ✅
  config.amazon.enabled (after): true ✅

[CONFIG ERROR] [AMAZON] Host/BaseURL mismatch: 
  x-rapidapi-host=real-time-amazon-data.p.rapidapi.com 
  vs 
  baseUrl host=api.rainforestapi.com ❌
  
AMAZON service disabled due to configuration error ❌
```

### The Problem

In `.env` file:
```bash
# Set correctly:
AMAZON_RAPIDAPI_BASE_URL=https://api.rainforestapi.com ✅

# NOT set (defaulted to old RapidAPI host):
AMAZON_RAPIDAPI_HOST=  ❌
# Defaults to: real-time-amazon-data.p.rapidapi.com
```

The configuration validation in `src/config/env.js` checks that the hostname extracted from `AMAZON_RAPIDAPI_BASE_URL` matches `AMAZON_RAPIDAPI_HOST`. When they don't match, Amazon is automatically disabled for safety.

---

## Resolution

### Fix Applied

Updated `.env` file to include the missing `AMAZON_RAPIDAPI_HOST`:

```bash
# Before:
AMAZON_RAPIDAPI_HOST=
AMAZON_RAPIDAPI_BASE_URL=https://api.rainforestapi.com

# After:
AMAZON_RAPIDAPI_HOST=api.rainforestapi.com  ✅
AMAZON_RAPIDAPI_BASE_URL=https://api.rainforestapi.com ✅
```

### Code Changes

Added diagnostic logging to `src/config/env.js` (lines 239-256) to help identify configuration issues:

```javascript
// Diagnostic logging for Amazon configuration
console.log('[CONFIG] Amazon Configuration Check:');
console.log(`  RAINFOREST_API_KEY: ${rainforestKey ? '***' + rainforestKey.slice(-4) : 'NOT SET'}`);
console.log(`  MARKET_AMAZON_API_KEY: ${process.env.MARKET_AMAZON_API_KEY ? '***' + process.env.MARKET_AMAZON_API_KEY.slice(-4) : 'NOT SET'}`);
console.log(`  MARKET_AMAZON_ENABLED: ${process.env.MARKET_AMAZON_ENABLED}`);
console.log(`  config.amazon.apiKey (before): ${config.amazon.apiKey ? '***' + config.amazon.apiKey.slice(-4) : 'NOT SET'}`);
console.log(`  config.amazon.enabled (before): ${config.amazon.enabled}`);

if (rainforestKey) {
  config.amazon.apiKey = rainforestKey;
  config.amazon.enabled = bool(process.env.MARKET_AMAZON_ENABLED, true);
  console.log(`[CONFIG] ✅ Amazon service enabled with Rainforest API key`);
  console.log(`  config.amazon.apiKey (after): ***${config.amazon.apiKey.slice(-4)}`);
  console.log(`  config.amazon.enabled (after): ${config.amazon.enabled}`);
} else if (!config.amazon.apiKey) {
  config.amazon.enabled = false;
  console.warn('[CONFIG] ❌ Neither RAINFOREST_API_KEY nor MARKET_AMAZON_API_KEY set - Amazon service disabled');
}
```

---

## Verification

### Startup Logs (After Fix)

```
[CONFIG] Amazon Configuration Check:
  RAINFOREST_API_KEY: ***1091
  MARKET_AMAZON_API_KEY: ***1091
  MARKET_AMAZON_ENABLED: true
  config.amazon.apiKey (before): ***1091
  config.amazon.enabled (before): true
[CONFIG] ✅ Amazon service enabled with Rainforest API key
  config.amazon.apiKey (after): ***1091
  config.amazon.enabled (after): true

[CONFIG] Startup Configuration:
  Amazon: {
    enabled: true, ✅
    host: 'api.rainforestapi.com', ✅
    baseUrl: 'https://api.rainforestapi.com', ✅
    keyLast4: '***1091'
  }
```

### Live Test Results

**Request:**
```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"COROLLA","year":"2017","engine":"1ZR","userQuery":"air filter"}'
```

**Response:**
```json
{
  "cleanSearch": "TOYOTA COROLLA 2017 air filter 1ZR",
  "results": {
    "amazon": [
      {
        "url": "https://www.amazon.com/...",
        "title": "CA10190 Engine Air Filter...",
        "titleHebrew": "ערכת מסנן אוויר למנוע...",
        "price": 18.99,
        "currency": "USD",
        "priceILS": 64.57,
        "id": "B0FM73V3MR",
        "source": "amazon"
      }
      // ... 9 more items
    ]
  },
  "errors": {
    "ebay": "disabled",
    "temu": "disabled",
    "aliexpress": "disabled",
    "madeinchina": "disabled"
  }
}
```

✅ **10 Amazon items returned successfully!**

---

## Lessons Learned

### Why This Happened

1. **Phase 6C Implementation:** The recent refactor added support for direct Rainforest API
2. **Environment Variable:** Added `AMAZON_RAPIDAPI_HOST` as a configurable option
3. **Migration Incomplete:** Updated `AMAZON_RAPIDAPI_BASE_URL` but forgot `AMAZON_RAPIDAPI_HOST`
4. **Safety Validation:** The host/baseURL mismatch validation correctly caught the inconsistency

### Key Insights

1. **Configuration Validation Works:** The safety check prevented using mismatched endpoints
2. **Missing Environment Variables:** Empty string (`""`) in `.env` causes defaults to be used
3. **Diagnostic Logging Essential:** Added logging immediately revealed the root cause
4. **Not a Boolean Parsing Issue:** `MARKET_AMAZON_ENABLED` was working correctly all along

---

## Configuration Requirements

### Required Environment Variables (Direct API)

```bash
# Required for Direct Rainforest API
MARKET_AMAZON_ENABLED=true
RAINFOREST_API_KEY=<your-direct-api-key>

# CRITICAL: Both must be set and match!
AMAZON_RAPIDAPI_HOST=api.rainforestapi.com  # Must match baseUrl hostname
AMAZON_RAPIDAPI_BASE_URL=https://api.rainforestapi.com  # Must match host

# Optional
AMAZON_SEARCH_PATH=/request
AMAZON_DOMAIN=amazon.com
AMAZON_LANGUAGE=en_US
AMAZON_DELIVERY_COUNTRY=IL
```

### Configuration Validation

The system validates that:
1. `AMAZON_RAPIDAPI_HOST` matches the hostname extracted from `AMAZON_RAPIDAPI_BASE_URL`
2. If they don't match, Amazon service is automatically disabled
3. This prevents accidentally using wrong endpoints or mixed configurations

---

## Troubleshooting Guide

### Symptoms: Amazon shows as "disabled"

**Check 1: Environment Variables**
```bash
grep AMAZON .env
```

Expected:
```bash
MARKET_AMAZON_ENABLED=true
RAINFOREST_API_KEY=<key>
AMAZON_RAPIDAPI_HOST=api.rainforestapi.com
AMAZON_RAPIDAPI_BASE_URL=https://api.rainforestapi.com
```

**Check 2: Server Startup Logs**
```bash
npm run dev | grep -A 10 "CONFIG.*Amazon"
```

Look for:
- ✅ `[CONFIG] ✅ Amazon service enabled with Rainforest API key`
- ✅ `enabled: true`
- ❌ `[CONFIG ERROR]` messages
- ❌ `service disabled due to configuration error`

**Check 3: Host/BaseURL Match**
```bash
# Extract hostname from baseURL
echo $AMAZON_RAPIDAPI_BASE_URL | sed 's|https://||' | sed 's|/.*||'
# Should match AMAZON_RAPIDAPI_HOST
echo $AMAZON_RAPIDAPI_HOST
```

---

## Prevention

### For Future Configuration Changes

1. **Always Update Both:** When changing `AMAZON_RAPIDAPI_BASE_URL`, update `AMAZON_RAPIDAPI_HOST` too
2. **Check Startup Logs:** Always check logs after configuration changes
3. **Validation Errors:** Don't ignore configuration validation errors
4. **Use Diagnostic Script:** Run `node scripts/verify-rainforest-endpoint.js` to verify config

### For Development

1. **Document Required Variables:** Keep `.env.example` up to date
2. **Add Validation Tests:** Test configuration validation logic
3. **Clear Error Messages:** Make validation errors obvious
4. **Migration Guide:** Document environment variable changes

---

## Files Modified

1. **src/config/env.js**
   - Added diagnostic logging (lines 239-256)
   - Enhanced startup output
   
2. **.env**
   - Added `AMAZON_RAPIDAPI_HOST=api.rainforestapi.com`
   - Fixed host/baseURL mismatch

3. **docs/APIS_changes/Amazon/env-detection.md** (this file)
   - Documented issue and resolution

---

## Related Issues

- **Phase 6B:** Verification of direct API support (docs/testing/amazon-phase6b-verification.md)
- **Phase 6C:** Implementation of dual API mode support (docs/testing/amazon-phase6c-fix-report.md)
- **429 Investigation:** RapidAPI quota exhaustion (docs/APIS_changes/Amazon/RAINFOREST_429_INVESTIGATION.md)

---

## Summary

| Aspect | Details |
|--------|---------|
| **Issue** | Amazon showed as "disabled" despite `MARKET_AMAZON_ENABLED=true` |
| **Root Cause** | Missing `AMAZON_RAPIDAPI_HOST` environment variable causing host/baseURL mismatch |
| **Fix** | Added `AMAZON_RAPIDAPI_HOST=api.rainforestapi.com` to `.env` |
| **Prevention** | Always set both HOST and BASE_URL when configuring API endpoints |
| **Impact** | Amazon now working with 10+ items returned per search |
| **Time to Resolve** | ~30 minutes (with diagnostic logging) |

---

**Status:** ✅ RESOLVED  
**Verified:** October 13, 2025  
**Amazon Integration:** Fully Operational

---

**End of Report**

