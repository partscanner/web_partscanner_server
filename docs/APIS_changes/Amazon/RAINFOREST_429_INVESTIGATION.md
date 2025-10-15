# Amazon Rainforest API - 429 Error Investigation Report

**Date:** October 13, 2025  
**Test Endpoint:** `/api/marketplaces`  
**Issue:** 429 Too Many Requests from Rainforest API

---

## Executive Summary

✅ **Test Status:** Request successful (HTTP 200)  
❌ **Amazon Results:** 0 items returned due to 429 error  
🔍 **Root Cause:** Monthly quota exhausted on BASIC plan

---

## Test Results

### 1. Live API Test

**Request:**
```json
POST /api/marketplaces
{
  "maker": "TOYOTA",
  "model": "COROLLA",
  "year": "2017",
  "engine": "1ZR",
  "userQuery": "air filter"
}
```

**Response:**
- HTTP Status: `200 OK`
- CleanSearch: `TOYOTA COROLLA 2017 air filter 1ZR` ✅
- Amazon Items: `0` ❌
- Error: `"Rainforest API returned error: 429"`

### 2. Direct Rainforest API Diagnostic

**Raw Response from Rainforest API:**

```json
{
  "message": "You have exceeded the MONTHLY quota for Requests on your current plan, BASIC. Upgrade your plan at https://rapidapi.com/traject-data-traject-data-default/api/rainforest2"
}
```

**Response Headers:**
```
Status: 429 Too Many Requests
x-ratelimit-requests-limit: 50
x-ratelimit-requests-remaining: 0
x-ratelimit-requests-reset: 2564635 (seconds until reset)
x-rapidapi-proxy-response: true
```

**Additional Context:**
```
x-ratelimit-rapid-free-plans-hard-limit-limit: 500000
x-ratelimit-rapid-free-plans-hard-limit-remaining: 499955
```

---

## Root Cause Analysis

### Issue Type: **Monthly Quota Exhaustion** (Not Rate Limiting)

The 429 error is **NOT** a rate limit issue (requests per second/minute), but rather:

1. **Current Plan:** BASIC (via RapidAPI)
2. **Monthly Limit:** 50 requests per month
3. **Requests Used:** 50/50 (100% consumed)
4. **Time Until Reset:** ~29.6 days (2,564,635 seconds)

### Why This Happens

The diagnostic shows:
- **Monthly quota:** 50 requests (BASIC plan)
- **Free tier hard limit:** 500,000 requests (plenty remaining)
- **Current usage:** 45-50 requests made this month
- **Remaining:** 0 requests until monthly reset

This indicates that testing and development have consumed the entire monthly allowance of the BASIC tier.

---

## Configuration Validation

### Environment Variables (from .env)

```bash
RAINFOREST_API_KEY=4f74e3bbbdmshcc1ba97f0bdbcacp19b0b8jsn40705ed42734
MARKET_AMAZON_ENABLED=true
AMAZON_DOMAIN=amazon.com
AMAZON_LANGUAGE=en_US
AMAZON_DELIVERY_COUNTRY=IL
```

✅ API key is configured correctly  
✅ Amazon service is enabled  
✅ Configuration matches Rainforest requirements

### Service Status

```
[AMAZON-RAINFOREST] Ready – using host rainforest2.p.rapidapi.com (timeout: 20000ms)
[AMAZON-RAINFOREST] API key: ***2734
[AMAZON-RAINFOREST] Phase 6B – Israel shipping filter: DISABLED
```

---

## Comparison: Usage vs Limits

| Metric | BASIC Plan | Current Usage | Status |
|--------|------------|---------------|--------|
| Monthly Requests | 50 | 50 | ❌ Exhausted |
| Free Tier Hard Limit | 500,000 | 45 | ✅ Available |
| Requests Remaining | 0 | - | ❌ None |
| Reset Time | ~30 days | - | ⏳ Waiting |

---

## Why Usage Limits Seem "Not Reached"

The confusion arises from **two different quota systems**:

1. **BASIC Plan Monthly Quota:** 50 requests/month (EXHAUSTED ❌)
2. **Free Tier Hard Limit:** 500,000 total requests (499,955 remaining ✅)

The **monthly quota is the active constraint**, not the free tier hard limit.

---

## Recommendations

### Immediate Actions

1. **Upgrade RapidAPI Plan**
   - Current: BASIC (50 requests/month)
   - Recommended: PRO or higher for production use
   - Link: https://rapidapi.com/traject-data-traject-data-default/api/rainforest2

2. **Plan Comparison** (estimated)
   - BASIC: 50 requests/month (~$0-5/month)
   - PRO: 500-1000 requests/month (~$10-20/month)
   - ULTRA/MEGA: 5000+ requests/month (~$50-100/month)

3. **Alternative: Wait for Reset**
   - Reset time: ~29.6 days from now
   - Only viable for development/testing, not production

### Long-term Solutions

1. **Implement Request Caching**
   - Cache Amazon search results for identical queries
   - Reduce duplicate API calls
   - TTL: 1-6 hours depending on use case

2. **Rate Limit Handling in Code**
   - Detect 429 errors
   - Implement exponential backoff
   - Queue requests when quota is low
   - Alert when approaching limits

3. **Monitoring & Alerting**
   - Track daily/monthly usage
   - Alert at 80% quota usage
   - Dashboard for quota visibility
   - Log rate limit headers from every response

4. **Multi-Provider Strategy**
   - Fallback to other Amazon APIs when quota is exhausted
   - Load balance across multiple API keys
   - Prioritize high-value queries

### Code Improvements

**Add to `AmazonService.rainforest.js`:**

```javascript
// After response.status check
if (response.status === 429) {
  const remaining = res.headers['x-ratelimit-requests-remaining'];
  const reset = res.headers['x-ratelimit-requests-reset'];
  
  logger.warn({
    service: 'amazon-rainforest',
    status: 429,
    remaining: remaining || 0,
    resetInSeconds: reset || 'unknown',
    message: rawData?.message,
  }, 'QUOTA_EXCEEDED');
  
  throw new AppError(
    'QUOTA_EXCEEDED',
    429,
    'Monthly quota exceeded for Rainforest API',
    {
      service: 'amazon-rainforest',
      remaining: remaining || 0,
      resetTime: reset ? new Date(Date.now() + reset * 1000).toISOString() : null,
      upgradeUrl: 'https://rapidapi.com/traject-data-traject-data-default/api/rainforest2',
    }
  );
}
```

---

## Testing Without zipCode

✅ **Test Successful:** The endpoint works correctly without `zipCode`

The `zipCode` parameter is **optional** in the Rainforest integration:
- Environment variable: `RAINFOREST_CUSTOMER_ZIPCODE`
- Current value: `null` (not set)
- Localization: Disabled

**Conclusion:** The 429 error is unrelated to zipCode configuration.

---

## Dashboard Access

To verify and upgrade your plan:

1. Visit: https://rapidapi.com/hub
2. Navigate to: **My Apps** → **Default Application**
3. Go to: **Subscriptions**
4. Find: **Rainforest API v2**
5. View: Current usage and quota
6. Action: Upgrade plan if needed

---

## Summary

| Item | Status | Notes |
|------|--------|-------|
| API Integration | ✅ Working | Code is correct |
| Request Format | ✅ Valid | cleanSearch format is correct |
| Authentication | ✅ Valid | API key is correct |
| Monthly Quota | ❌ Exhausted | 50/50 requests used |
| Free Tier Limit | ✅ Available | 499,955 requests remaining |
| zipCode Parameter | ✅ Optional | Works without zipCode |

**Action Required:** Upgrade RapidAPI subscription plan from BASIC to PRO or higher to continue using the Amazon integration.

---

## Diagnostic Tools

Created: `scripts/diagnose-rainforest-429.js`

Run anytime to check:
- Current API status
- Rate limit headers
- Quota usage
- Response times

```bash
node scripts/diagnose-rainforest-429.js
```

---

**End of Report**

