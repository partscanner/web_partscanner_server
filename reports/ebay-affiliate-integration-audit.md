# eBay Affiliate Integration Audit - EPN Tracking Implementation

**Generated:** 2025-10-18T15:10:00Z  
**Commit SHA:** `a2c569b850551d41deb260e347d1b1d35abd4599`  
**Purpose:** Audit eBay service flow and plan eBay Partner Network (EPN) affiliate tracking integration

---

## Executive Summary

### **Current State: ✅ Full eBay Buy/Browse API Integration Working**

The eBay service currently implements:
- ✅ OAuth 2.0 Client Credentials flow for authentication
- ✅ Buy/Browse API `item_summary/search` endpoint integration
- ✅ Proper headers: `Authorization`, `X-EBAY-C-MARKETPLACE-ID`, `Accept-Language`, `X-EBAY-C-ENDUSERCTX`
- ✅ Israel localization with `contextualLocation=IL`
- ✅ Hebrew translation and currency conversion
- ✅ Complete DTO alignment with Amazon structure

### **Missing: ❌ eBay Partner Network (EPN) Affiliate Tracking**

**What's needed:**
1. **EPN Campaign ID** injection into `X-EBAY-C-ENDUSERCTX` header
2. **Optional Custom ID** for granular attribution
3. **Prefer `itemAffiliateWebUrl`** over `itemWebUrl` in response
4. **Graceful degradation** when affiliate envs not configured

**Impact:**
- **Revenue**: Currently no affiliate attribution for eBay clicks/purchases
- **Tracking**: Cannot measure eBay marketplace effectiveness
- **Optimization**: Missing data for conversion rate analysis

**Recommendation:**  
Implement EPN tracking via `X-EBAY-C-ENDUSERCTX` header extension with conditional env-based configuration for zero-impact rollout.

---

## eBay Service Flow: Complete Call Graph

### **Request Flow Architecture**

```
POST /api/marketplaces
  ↓
src/routes/marketplaces.routes.js
  ↓
src/controllers/MarketplacesController.js::search()
  → buildCleanSearch() [Line ~406]
  → aggregateMarketplaces() [Line ~426]
  ↓
src/managers/MarketplacesManager.js::aggregateMarketplaces() [Lines 252-430]
  → getProviderFlags() [Lines 49-58]
  → callProvider('ebay', EbayService.search, searchParams) [Line ~343]
  ↓
src/services/EbayService.official.js::search() [Lines 493-713]
  → getAccessToken() [Line ~545] ⭐ OAuth token retrieval
  → buildBrowseHeaders(accessToken) [Lines 334-350] ⭐ INJECTION POINT #1
  → httpClient.get(url, {headers}) [Line ~582]
  ↓
eBay Browse API (api.ebay.com)
  ↓
Response: {itemSummaries: [...]}
  ↓
src/services/EbayService.official.js::normalizeEbayItem() [Lines 374-443] ⭐ INJECTION POINT #2
  → Extract itemWebUrl [Line 383] ⭐ Should prefer itemAffiliateWebUrl
  → translateToHebrew() [Line 404]
  → convertCurrency() [Line 416]
  → Build canonical DTO [Lines 422-441]
  ↓
Frontend DTO (Amazon-compatible structure)
```

### **File Map by Layer**

| Layer | File Path | Key Functions | Lines |
|-------|-----------|---------------|-------|
| **Route** | `src/routes/marketplaces.routes.js` | Route registration | ~20 |
| **Controller** | `src/controllers/MarketplacesController.js` | `search()` | 290-500 |
| **Manager** | `src/managers/MarketplacesManager.js` | `aggregateMarketplaces()`, `callProvider()` | 252-430, 168-175 |
| **Service** | `src/services/EbayService.official.js` | `search()`, `getAccessToken()`, `buildBrowseHeaders()`, `normalizeEbayItem()` | 493-713, 144-250, 334-350, 374-443 |
| **Config** | `src/config/env.js` | `ebay: {...}` configuration | 150-169 |
| **Utility** | `src/utils/currency.js` | `convertCurrency()` | ~31 |
| **Utility** | (embedded) | `translateToHebrew()` | EbayService.official.js:82-121 |
| **HTTP Client** | `src/utils/http.js` | `createHttpClient()`, `withRetries()` | Various |

---

## Current eBay Request Construction

### **Endpoint Called**
📄 **File:** `src/services/EbayService.official.js` (Line 562)

**Base URL:** `https://api.ebay.com`  
**Endpoint:** `GET /buy/browse/v1/item_summary/search`

**Full URL Example:**
```
https://api.ebay.com/buy/browse/v1/item_summary/search?q=TOYOTA+COROLLA+2016+FILTER+air&limit=30&filter=deliveryCountry%3AIL&offset=0
```

### **Query Parameters** (Lines 555-570)
```javascript
const queryParams = new URLSearchParams();
queryParams.set('q', normalizedCleanSearch);
queryParams.set('limit', String(limit));
queryParams.set('offset', String(offset));

// Add delivery country filter when supported
if (ebayConfig.deliveryCountry) {
  queryParams.set('filter', `deliveryCountry:${ebayConfig.deliveryCountry}`);
}
```

### **Headers Currently Used** (Lines 334-350)

📄 **File:** `src/services/EbayService.official.js`  
**Function:** `buildBrowseHeaders(accessToken)`

```javascript
function buildBrowseHeaders(accessToken) {
  const headers = {
    // Required: OAuth Bearer token
    'Authorization': `Bearer ${accessToken}`,
    
    // Required: Marketplace identification
    'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,  // 'EBAY_US'
    
    // Optional: Preferred response language
    'Accept-Language': ebayConfig.language,  // 'he-IL'
  };

  // Optional: Contextual buyer location for localized results
  if (ebayConfig.deliveryCountry) {
    headers['X-EBAY-C-ENDUSERCTX'] = `contextualLocation=${ebayConfig.deliveryCountry}`;  // 'IL'
  }

  return headers;
}
```

### **Current Header Values**
```
Authorization: Bearer v^1.1#i^1#r^0#...  (OAuth 2.0 Application Access Token)
X-EBAY-C-MARKETPLACE-ID: EBAY_US
Accept-Language: he-IL
X-EBAY-C-ENDUSERCTX: contextualLocation=IL
```

### **Sample Fully-Rendered Request**

**HTTP Request:**
```
GET /buy/browse/v1/item_summary/search?q=TOYOTA+COROLLA+2016+FILTER+air&limit=30&filter=deliveryCountry%3AIL&offset=0 HTTP/1.1
Host: api.ebay.com
Authorization: Bearer v^1.1#i^1#r^0#p^3#f^0#I^3#t^Ul...
X-EBAY-C-MARKETPLACE-ID: EBAY_US
Accept-Language: he-IL
X-EBAY-C-ENDUSERCTX: contextualLocation=IL
Accept: application/json
User-Agent: CarParts-eBay-Official/1.0
```

---

## eBay Partner Network (EPN) Affiliate Tracking

### **Primary Approach: REST Buy/Browse API Headers** ⭐ **RECOMMENDED**

#### **Method: Extend X-EBAY-C-ENDUSERCTX Header**

**eBay API Specification:**  
The `X-EBAY-C-ENDUSERCTX` header supports multiple key=value pairs separated by commas.

**Format:**
```
X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=<EPN_CAMPAIGN_ID>,affiliateReferenceId=<EPN_CUSTOM_ID>
```

**Parameters:**
- `affiliateCampaignId`: EPN Campaign ID (required for attribution)
- `affiliateReferenceId`: Custom tracking ID (optional for granular analytics)

**Benefits:**
- ✅ Official eBay API method for affiliate tracking
- ✅ Returns `itemAffiliateWebUrl` in response (pre-formatted affiliate link)
- ✅ Automatic attribution tracking by eBay
- ✅ No manual URL manipulation needed
- ✅ Works with all Browse API endpoints

#### **Response Enhancement**

When affiliate headers are sent, eBay Browse API includes:
```json
{
  "itemId": "v1|177403109575|0",
  "title": "Brake Pads for Toyota...",
  "itemWebUrl": "https://www.ebay.com/itm/177403109575?...",
  "itemAffiliateWebUrl": "https://www.ebay.com/itm/177403109575?mkcid=1&mkrid=711-53200-19255-0&campid=5339128789&customid=carparts-searcher&...",
  "...": "..."
}
```

**Key Field:** `itemAffiliateWebUrl` - Use this for outbound links to get affiliate attribution

### **Fallback Approach: Manual URL Building**

If `itemAffiliateWebUrl` is not present in response (shouldn't happen with proper headers), manually append:

**URL Parameters:**
```
mkevt=1                                    # Event type
&mkcid=1                                   # Marketing channel (affiliate link)
&mkrid=711-53200-19255-0                   # Marketplace routing ID (EBAY_US)
&campid=<EPN_CAMPAIGN_ID>                  # Campaign ID
&toolid=10001                              # Tool ID
&customid=<EPN_CUSTOM_ID>                  # Optional custom tracking ID
```

**Marketplace Routing IDs (mkrid):**
- **EBAY_US**: `711-53200-19255-0`
- **EBAY_UK**: `710-53481-19255-0`
- **EBAY_DE**: `707-53477-19255-0`
- **EBAY_AU**: `705-53470-19255-0`

**Not recommended** - prefer `itemAffiliateWebUrl` from API response.

---

## Environment & Configuration Plan

### **New Optional Environment Variables**

```bash
# eBay Partner Network (EPN) Affiliate Tracking
EPN_CAMPAIGN_ID=5339128789              # Required to enable affiliate tracking
EPN_CUSTOM_ID=carparts-searcher         # Optional custom tracking identifier
```

### **Default Behavior (Safe)**
- If `EPN_CAMPAIGN_ID` is **NOT** set → No affiliate headers sent, no `itemAffiliateWebUrl` requested
- If `EPN_CAMPAIGN_ID` is set but `EPN_CUSTOM_ID` is not → Only send `affiliateCampaignId`
- Service functions identically whether affiliate tracking is enabled or not

### **Configuration Layer Changes**

📄 **File:** `src/config/env.js` (Lines 150-169)

**Proposed Addition:**
```diff
  // eBay Official API configuration  
  ebay: {
    enabled: bool(process.env.MARKET_EBAY_ENABLED, true),
    // OAuth Client Credentials
    clientId: optional(process.env.EBAY_CLIENT_ID, '').trim(),
    clientSecret: optional(process.env.EBAY_CLIENT_SECRET, '').trim(),
    // Official API endpoints
    baseUrl: 'https://api.ebay.com',
    tokenUrl: 'https://api.ebay.com/identity/v1/oauth2/token',
    scope: 'https://api.ebay.com/oauth/api_scope',
    // Localization & marketplace settings
    marketplaceId: optional(process.env.EBAY_MARKETPLACE_ID, 'EBAY_US').trim(),
    deliveryCountry: optional(process.env.EBAY_DELIVERY_COUNTRY, 'IL').trim(),
    language: optional(process.env.EBAY_LANGUAGE, 'he-IL').trim(),
+   // EPN Affiliate tracking
+   epnCampaignId: optional(process.env.EPN_CAMPAIGN_ID, '').trim(),
+   epnCustomId: optional(process.env.EPN_CUSTOM_ID, '').trim(),
    // Network configuration
    timeoutMs: Number(process.env.EBAY_TIMEOUT_MS) || 10000,
    retries: Number(process.env.EBAY_RETRIES) || 2,
    targetItems: Number(process.env.EBAY_TARGET_ITEMS) || 15,
    maxConcurrent: Number(process.env.EBAY_MAX_CONCURRENT) || 10,
  },
```

### **Service Layer Configuration**

📄 **File:** `src/services/EbayService.official.js` (Lines 29-30)

**Current:**
```javascript
// eBay Official API configuration from centralized config
const ebayConfig = config.ebay;
```

**No changes needed** - configuration already flows from `config.ebay`

---

## Precise Injection Points

### **Injection Point #1: Header Building** ⭐ **PRIMARY**

📄 **File:** `src/services/EbayService.official.js`  
**Function:** `buildBrowseHeaders(accessToken)`  
**Lines:** 334-350

**Current Code:**
```javascript
function buildBrowseHeaders(accessToken) {
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
    'Accept-Language': ebayConfig.language,
  };

  // Optional: Contextual buyer location for localized results
  if (ebayConfig.deliveryCountry) {
    headers['X-EBAY-C-ENDUSERCTX'] = `contextualLocation=${ebayConfig.deliveryCountry}`;
  }

  return headers;
}
```

**Proposed Changes:**
```diff
function buildBrowseHeaders(accessToken) {
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
    'Accept-Language': ebayConfig.language,
  };

- // Optional: Contextual buyer location for localized results
- if (ebayConfig.deliveryCountry) {
-   headers['X-EBAY-C-ENDUSERCTX'] = `contextualLocation=${ebayConfig.deliveryCountry}`;
- }
+ // Build X-EBAY-C-ENDUSERCTX with multiple context values (comma-separated key=value pairs)
+ const contextParts = [];
+ 
+ // Add buyer location context (for localized results)
+ if (ebayConfig.deliveryCountry) {
+   contextParts.push(`contextualLocation=${ebayConfig.deliveryCountry}`);
+ }
+ 
+ // Add EPN affiliate tracking (if configured)
+ if (ebayConfig.epnCampaignId) {
+   contextParts.push(`affiliateCampaignId=${ebayConfig.epnCampaignId}`);
+   
+   // Optional: Add custom tracking ID for granular attribution
+   if (ebayConfig.epnCustomId) {
+     contextParts.push(`affiliateReferenceId=${ebayConfig.epnCustomId}`);
+   }
+ }
+ 
+ // Set combined context header
+ if (contextParts.length > 0) {
+   headers['X-EBAY-C-ENDUSERCTX'] = contextParts.join(',');
+ }

  return headers;
}
```

**Result Example:**
```
X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=5339128789,affiliateReferenceId=carparts-searcher
```

### **Injection Point #2: URL Preference in Normalizer** ⭐ **SECONDARY**

📄 **File:** `src/services/EbayService.official.js`  
**Function:** `normalizeEbayItem(item)`  
**Lines:** 374-443 (specifically Line 383)

**Current Code:**
```javascript
async function normalizeEbayItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Extract core fields from eBay Browse API response
    const itemId = item.itemId || item.legacyItemId || null;
    const title = item.title || '';
    const url = item.itemWebUrl || null;  // ⚠️ Should prefer itemAffiliateWebUrl
    const image = item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl || null;
    // ...
```

**Proposed Changes:**
```diff
async function normalizeEbayItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Extract core fields from eBay Browse API response
    const itemId = item.itemId || item.legacyItemId || null;
    const title = item.title || '';
-   const url = item.itemWebUrl || null;
+   // Prefer itemAffiliateWebUrl for EPN attribution (returned when affiliate headers sent)
+   const url = item.itemAffiliateWebUrl || item.itemWebUrl || null;
    const image = item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl || null;
    // ...
```

**Rationale:**
- When EPN headers are sent, Browse API returns `itemAffiliateWebUrl` with pre-formatted affiliate tracking
- Fallback to `itemWebUrl` maintains backward compatibility
- **No DTO structure changes** - still uses `url` field
- Frontend code unchanged

### **Injection Point #3: Startup Logging** (Optional)

📄 **File:** `src/services/EbayService.official.js`  
**Lines:** 41-91

**Proposed Addition (after Line 60):**
```diff
  console.log(`  Max Concurrent: ${ebayConfig.maxConcurrent}`);

+ // EPN Affiliate tracking status
+ if (ebayConfig.epnCampaignId) {
+   console.log('[EBAY-OFFICIAL] 🔗 EPN Affiliate: ENABLED');
+   console.log(`  Campaign ID: ${ebayConfig.epnCampaignId}`);
+   console.log(`  Custom ID: ${ebayConfig.epnCustomId || 'NOT SET (optional)'}`);
+ } else {
+   console.log('[EBAY-OFFICIAL] 🔗 EPN Affiliate: DISABLED (no EPN_CAMPAIGN_ID)');
+ }
+
  // Validate configuration at startup
  if (!ebayConfig.clientId || !ebayConfig.clientSecret) {
```

---

## Proposed Implementation Diffs

### **Diff 1: Config Layer**

📄 **File:** `src/config/env.js` (Lines 150-169)

```diff
  // eBay Official API configuration  
  ebay: {
    enabled: bool(process.env.MARKET_EBAY_ENABLED, true),
    // OAuth Client Credentials
    clientId: optional(process.env.EBAY_CLIENT_ID, '').trim(),
    clientSecret: optional(process.env.EBAY_CLIENT_SECRET, '').trim(),
    // Official API endpoints
    baseUrl: 'https://api.ebay.com',
    tokenUrl: 'https://api.ebay.com/identity/v1/oauth2/token',
    scope: 'https://api.ebay.com/oauth/api_scope',
    // Localization & marketplace settings
    marketplaceId: optional(process.env.EBAY_MARKETPLACE_ID, 'EBAY_US').trim(),
    deliveryCountry: optional(process.env.EBAY_DELIVERY_COUNTRY, 'IL').trim(),
    language: optional(process.env.EBAY_LANGUAGE, 'he-IL').trim(),
+   // EPN Affiliate tracking
+   epnCampaignId: optional(process.env.EPN_CAMPAIGN_ID, '').trim(),
+   epnCustomId: optional(process.env.EPN_CUSTOM_ID, '').trim(),
    // Network configuration
    timeoutMs: Number(process.env.EBAY_TIMEOUT_MS) || 10000,
    retries: Number(process.env.EBAY_RETRIES) || 2,
    targetItems: Number(process.env.EBAY_TARGET_ITEMS) || 15,
    maxConcurrent: Number(process.env.EBAY_MAX_CONCURRENT) || 10,
  },
```

### **Diff 2: Header Building**

📄 **File:** `src/services/EbayService.official.js` (Lines 334-350)

```diff
function buildBrowseHeaders(accessToken) {
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
    'Accept-Language': ebayConfig.language,
  };

- // Optional: Contextual buyer location for localized results
- if (ebayConfig.deliveryCountry) {
-   headers['X-EBAY-C-ENDUSERCTX'] = `contextualLocation=${ebayConfig.deliveryCountry}`;
- }
+ // Build X-EBAY-C-ENDUSERCTX with multiple context values
+ // Format: key1=value1,key2=value2 (comma-separated, no spaces)
+ const contextParts = [];
+ 
+ // Add buyer location context
+ if (ebayConfig.deliveryCountry) {
+   contextParts.push(`contextualLocation=${ebayConfig.deliveryCountry}`);
+ }
+ 
+ // Add EPN affiliate tracking (if configured)
+ if (ebayConfig.epnCampaignId) {
+   contextParts.push(`affiliateCampaignId=${ebayConfig.epnCampaignId}`);
+   
+   if (ebayConfig.epnCustomId) {
+     contextParts.push(`affiliateReferenceId=${ebayConfig.epnCustomId}`);
+   }
+ }
+ 
+ // Set combined context header
+ if (contextParts.length > 0) {
+   headers['X-EBAY-C-ENDUSERCTX'] = contextParts.join(',');
+ }

  return headers;
}
```

### **Diff 3: URL Preference in Normalizer**

📄 **File:** `src/services/EbayService.official.js` (Line 383)

```diff
async function normalizeEbayItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  try {
    // Extract core fields from eBay Browse API response
    const itemId = item.itemId || item.legacyItemId || null;
    const title = item.title || '';
-   const url = item.itemWebUrl || null;
+   // Prefer itemAffiliateWebUrl for EPN attribution (returned when affiliate headers sent)
+   // Falls back to itemWebUrl if affiliate tracking not configured
+   const url = item.itemAffiliateWebUrl || item.itemWebUrl || null;
    const image = item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl || null;
    
    // ... rest unchanged
```

---

## Tests to Add/Update

### **1. Unit Test: Header Building with EPN**

📄 **New File:** `tests/unit/ebay/epn-header-building.test.js`

**Test Cases:**
```javascript
describe('eBay EPN Header Building', () => {
  test('should NOT include affiliate params when EPN_CAMPAIGN_ID not set', () => {
    // Given: No EPN env vars
    // When: buildBrowseHeaders() called
    // Then: X-EBAY-C-ENDUSERCTX = 'contextualLocation=IL' (only location)
  });

  test('should include affiliateCampaignId when EPN_CAMPAIGN_ID is set', () => {
    // Given: EPN_CAMPAIGN_ID=5339128789
    // When: buildBrowseHeaders() called
    // Then: X-EBAY-C-ENDUSERCTX = 'contextualLocation=IL,affiliateCampaignId=5339128789'
  });

  test('should include both affiliateCampaignId and affiliateReferenceId when both set', () => {
    // Given: EPN_CAMPAIGN_ID=5339128789, EPN_CUSTOM_ID=carparts-searcher
    // When: buildBrowseHeaders() called
    // Then: X-EBAY-C-ENDUSERCTX = 'contextualLocation=IL,affiliateCampaignId=5339128789,affiliateReferenceId=carparts-searcher'
  });

  test('should preserve existing headers when adding affiliate tracking', () => {
    // Given: EPN configured
    // When: buildBrowseHeaders() called
    // Then: Authorization, X-EBAY-C-MARKETPLACE-ID, Accept-Language all still present
  });

  test('should format context header without spaces (comma-separated)', () => {
    // Given: EPN configured  
    // When: buildBrowseHeaders() called
    // Then: No spaces in X-EBAY-C-ENDUSERCTX value
  });
});
```

### **2. Integration Test: itemAffiliateWebUrl Preference**

📄 **File:** `tests/integration/ebay/ebay-official-api.test.js`

**New Test Case:**
```javascript
test('should prefer itemAffiliateWebUrl over itemWebUrl when available', async () => {
  // Given: Mock Browse API response with both URLs
  const mockItem = {
    itemId: 'v1|12345|0',
    title: 'Test Product',
    itemWebUrl: 'https://www.ebay.com/itm/12345',
    itemAffiliateWebUrl: 'https://www.ebay.com/itm/12345?mkcid=1&campid=5339128789...',
    price: { value: 19.99, currency: 'USD' },
    // ...
  };
  
  // When: normalizeEbayItem() processes it
  // Then: DTO.url === itemAffiliateWebUrl (not itemWebUrl)
});
```

### **3. Negative Test: No Affiliate When Envs Missing**

📄 **File:** `tests/integration/ebay/ebay-official-api.test.js`

**New Test Case:**
```javascript
test('should maintain existing behavior when EPN envs not configured', async () => {
  // Given: EPN_CAMPAIGN_ID and EPN_CUSTOM_ID not set
  // When: Search request made
  // Then: 
  //   - X-EBAY-C-ENDUSERCTX contains only contextualLocation
  //   - No affiliateCampaignId or affiliateReferenceId
  //   - itemWebUrl used (itemAffiliateWebUrl likely not in response)
  //   - No errors or warnings
});
```

### **4. E2E Test: Full Flow with EPN**

📄 **File:** `tests/e2e/marketplace.search.e2e.test.js`

**New Test Case:**
```javascript
test('should return eBay results with affiliate URLs when EPN configured', async () => {
  // Given: POST /api/marketplaces with eBay-enabled query
  // And: EPN_CAMPAIGN_ID is set in environment
  // When: Request processed
  // Then:
  //   - response.results.ebay[0].url contains affiliate tracking params
  //   - OR url is itemAffiliateWebUrl format
  //   - Service logs show affiliate headers were sent
});
```

---

## Smoke Test Recipes

### **Smoke Test 1: Basic eBay Request (No Affiliate)**

**Setup:**
```bash
# Ensure EPN envs are NOT set
unset EPN_CAMPAIGN_ID
unset EPN_CUSTOM_ID

# Start server
npm start
```

**Request:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  -H "X-Request-Id: ebay-smoke-baseline-$(date +%s)" \
  --data-raw '{
    "maker": "Toyota",
    "model": "Corolla",
    "year": 2016,
    "userQuery": "air filter",
    "engine": "1ZR"
  }' | jq '.results.ebay[0] | {url, title, price, priceILS}'
```

**Expected:**
- `url` field contains standard `itemWebUrl` (no affiliate params)
- No errors
- Debug logs show: `X-EBAY-C-ENDUSERCTX: contextualLocation=IL` (only location)

### **Smoke Test 2: eBay Request with EPN (Campaign ID Only)**

**Setup:**
```bash
# Set EPN campaign ID only
export EPN_CAMPAIGN_ID=5339128789
unset EPN_CUSTOM_ID

# Restart server to load new env
npm start
```

**Request:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  -H "X-Request-Id: ebay-smoke-epn-$(date +%s)" \
  --data-raw '{
    "maker": "Toyota",
    "model": "Corolla",
    "year": 2016,
    "userQuery": "brake pads",
    "engine": "1ZR"
  }' | jq '.results.ebay[0].url'
```

**Expected:**
- `url` field contains `itemAffiliateWebUrl` with `campid=5339128789`
- Debug logs show: `X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=5339128789`
- Server startup shows: `[EBAY-OFFICIAL] 🔗 EPN Affiliate: ENABLED`

### **Smoke Test 3: Full EPN Configuration**

**Setup:**
```bash
# Set both EPN envs
export EPN_CAMPAIGN_ID=5339128789
export EPN_CUSTOM_ID=carparts-searcher

# Restart server
npm start
```

**Request:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "maker": "Honda",
    "model": "Civic",
    "year": 2020,
    "userQuery": "מסנן אוויר",
    "engine": "1.5T"
  }' | jq '.results.ebay[] | {title, url}' | head -20
```

**Expected:**
- All eBay item URLs contain affiliate tracking
- Debug logs show: `X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=5339128789,affiliateReferenceId=carparts-searcher`
- Server startup shows both Campaign ID and Custom ID configured

### **Verification: Inspect Headers in Debug Mode**

**Enable debug logging:**
```bash
MARKET_DEBUG=true npm start
```

**Look for log message:**
```json
{
  "level": 30,
  "service": "ebay-official",
  "url": "/buy/browse/v1/item_summary/search?...",
  "headers": {
    "Authorization": "Bearer v^1.1#...",
    "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
    "Accept-Language": "he-IL",
    "X-EBAY-C-ENDUSERCTX": "contextualLocation=IL,affiliateCampaignId=5339128789,affiliateReferenceId=carparts-searcher"
  }
}
```

### **Verification: Check Affiliate URL Format**

**Extract first eBay result URL:**
```bash
curl -sS -X POST http://localhost:3001/api/marketplaces \
  -H 'Content-Type: application/json' \
  --data-raw '{"maker":"Toyota","model":"Corolla","year":2020,"userQuery":"filter","engine":"2.0L"}' \
  | jq -r '.results.ebay[0].url'
```

**Expected URL Format (with EPN):**
```
https://www.ebay.com/itm/177403109575?mkcid=1&mkrid=711-53200-19255-0&campid=5339128789&customid=carparts-searcher&...
```

**OR (if itemAffiliateWebUrl present):**
```
https://www.ebay.com/itm/177403109575?_trkparms=...&campid=5339128789&...
```

---

## Risk Analysis & Rollback

### **Risks**

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| **Header Formatting Error** | Low | Use eBay's exact format spec: `key=value,key=value` (no spaces) |
| **Comma Escaping Issues** | Low | Use simple join(',') - eBay handles comma-delimited contexts |
| **Rate Limit Impact** | None | Headers don't affect rate limits |
| **Marketplace Mismatch** | Low | Campaign ID 5339128789 is for EBAY_US (matches our config) |
| **Missing itemAffiliateWebUrl** | Medium | Fallback to itemWebUrl prevents breakage |
| **DTO Structure Change** | None | No new fields - uses existing `url` field |

### **Rollback Strategy**

#### **Option 1: Environment Variable Toggle** (Instant, No Deploy)
```bash
# Remove from .env
# EPN_CAMPAIGN_ID=5339128789
# EPN_CUSTOM_ID=carparts-searcher

# Restart service
pm2 restart amazon-proxy-server  # or npm start
```

**Result:** Service immediately reverts to non-affiliate behavior (existing `url` field still works)

#### **Option 2: Git Revert** (Full Rollback)
```bash
git revert <commit-sha>
git push origin <branch>
```

#### **Option 3: Feature Flag** (Recommended for Production)
Add conditional logic:
```javascript
const enableEpn = process.env.EPN_ENABLED === 'true';
if (enableEpn && ebayConfig.epnCampaignId) {
  // ... add affiliate headers
}
```

### **Monitoring Post-Deployment**
1. **Check Startup Logs**: Verify EPN status logged correctly
2. **Sample eBay URLs**: Confirm `campid=5339128789` appears in URLs
3. **Error Rates**: Monitor for any new 4xx errors from eBay API
4. **Click Tracking**: Verify EPN dashboard shows incoming traffic
5. **Revenue Attribution**: Check EPN reports for conversions

---

## Acceptance Criteria Checklist

### **Implementation**
- [ ] `EPN_CAMPAIGN_ID` and `EPN_CUSTOM_ID` env vars defined in config layer
- [ ] `buildBrowseHeaders()` function extends `X-EBAY-C-ENDUSERCTX` with affiliate params
- [ ] Affiliate params only added when `epnCampaignId` is configured (no breaking changes)
- [ ] Context header format: comma-separated `key=value` pairs (no spaces)
- [ ] Preserves existing `contextualLocation=IL` in header
- [ ] `normalizeEbayItem()` prefers `itemAffiliateWebUrl` over `itemWebUrl`
- [ ] Falls back to `itemWebUrl` if affiliate URL not present
- [ ] No changes to canonical Amazon DTO structure

### **Testing**
- [ ] Unit test: Headers built correctly with EPN envs
- [ ] Unit test: No affiliate params when envs missing
- [ ] Unit test: affiliateReferenceId only when `EPN_CUSTOM_ID` set
- [ ] Integration test: itemAffiliateWebUrl preference verified
- [ ] E2E test: Full marketplace flow with EPN returns affiliate URLs
- [ ] Negative test: Service works normally without EPN envs

### **Logging & Observability**
- [ ] Startup logs show EPN status (enabled/disabled)
- [ ] Debug logs show affiliate header values (campaign ID visible, safe logging)
- [ ] Request logs include affiliate context confirmation
- [ ] Telemetry includes EPN tracking indicators

### **Documentation**
- [ ] `.env.sample` updated with EPN variables and comments
- [ ] Implementation report created
- [ ] Rollback instructions documented
- [ ] Smoke test examples provided

### **Backward Compatibility**
- [ ] Service works without EPN envs (existing behavior)
- [ ] No breaking changes to controllers, managers, or routes
- [ ] DTO structure unchanged (uses existing `url` field)
- [ ] Frontend code requires no changes

---

## Example Header Values

### **Before EPN (Current)**
```
X-EBAY-C-ENDUSERCTX: contextualLocation=IL
```

### **After EPN (Campaign ID Only)**
```
X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=5339128789
```

### **After EPN (Full Configuration)**
```
X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=5339128789,affiliateReferenceId=carparts-searcher
```

### **Complete Request Headers (With EPN)**
```
Authorization: Bearer v^1.1#i^1#r^0#p^3#...
X-EBAY-C-MARKETPLACE-ID: EBAY_US
Accept-Language: he-IL
X-EBAY-C-ENDUSERCTX: contextualLocation=IL,affiliateCampaignId=5339128789,affiliateReferenceId=carparts-searcher
Accept: application/json
User-Agent: CarParts-eBay-Official/1.0
```

---

## DTO Impact Analysis

### **⚠️ Important: No DTO Structure Changes Required**

**Current Amazon DTO** (canonical):
```javascript
{
  url: string,              // Product URL
  title: string,
  titleHebrew: string,
  image: string|null,
  price: number|null,
  currency: string,
  priceILS: number|null,
  id: string,
  source: string,
  deliveryCountry: string,
  shipsToIsrael: boolean,
  shippingStatus: string,
  deliveryPhrase: string|null
}
```

**eBay DTO** (already aligned):
```javascript
{
  url: item.itemAffiliateWebUrl || item.itemWebUrl,  // ⭐ Only change: prefer affiliate URL
  // ... all other fields unchanged
}
```

**Analysis:**
- ✅ **No new fields needed** - `url` field already exists
- ✅ **No type changes** - still `string`
- ✅ **Frontend compatible** - receives same structure
- ✅ **Value enhancement** - URL now includes affiliate tracking when configured

### **If DTO Extension Were Needed** (Not Required)

If we wanted to expose both URLs separately (NOT recommended):
```javascript
// ⚠️ PROPOSED ADDITION (requires approval)
{
  url: string,                    // Existing (becomes affiliate URL when available)
  urlAffiliate: string|null,      // NEW: Explicit affiliate URL
  urlDirect: string|null,         // NEW: Direct non-affiliate URL
}
```

**Recommendation:** **DO NOT ADD THESE FIELDS**
- Prefer using `url` field with automatic affiliate URL preference
- Keeps DTO aligned with Amazon
- Frontend doesn't need URL choice logic

---

## Implementation Checklist (Proposed)

### **Phase 1: Configuration (5 minutes)**
- [ ] Add to `src/config/env.js` (Lines 167-168)
- [ ] Add startup logging in `EbayService.official.js` (Lines 61-91)

### **Phase 2: Header Building (10 minutes)**
- [ ] Update `buildBrowseHeaders()` function (Lines 334-350)
- [ ] Convert single context value to array-based building
- [ ] Add affiliate param injection with conditionals
- [ ] Test header formatting (no spaces, comma-separated)

### **Phase 3: Normalizer Enhancement (5 minutes)**
- [ ] Update URL extraction (Line 383)
- [ ] Prefer `itemAffiliateWebUrl` over `itemWebUrl`
- [ ] Maintain fallback for backward compatibility

### **Phase 4: Testing (30 minutes)**
- [ ] Create `tests/unit/ebay/epn-header-building.test.js`
- [ ] Update `tests/integration/ebay/ebay-official-api.test.js`
- [ ] Run full test suite to ensure no regressions
- [ ] Verify tests pass with and without EPN envs

### **Phase 5: Verification (15 minutes)**
- [ ] Add EPN envs to `.env`
- [ ] Run smoke tests with curl
- [ ] Inspect server logs for header confirmation
- [ ] Verify eBay result URLs contain affiliate tracking
- [ ] Check EPN dashboard for incoming traffic

### **Total Estimated Time: ~65 minutes**

---

## Code Summary

### **Files to Modify**
1. `src/config/env.js` - Add EPN config (2 lines)
2. `src/services/EbayService.official.js` - Header building + URL preference (~20 lines net)

### **Files to Create**
3. `tests/unit/ebay/epn-header-building.test.js` - New test suite (~150 lines)

### **Files to Update**
4. `tests/integration/ebay/ebay-official-api.test.js` - Add EPN test cases (~50 lines)
5. `.env.sample` or docs - Document EPN variables

### **Files Unchanged**
- ✅ Controllers, managers, routes
- ✅ Utilities (currency, translation, cleanSearch)
- ✅ Other marketplace services (Amazon, Temu, etc.)
- ✅ Frontend code
- ✅ DTO structure (canonical Amazon format preserved)

---

## eBay Partner Network (EPN) Resources

### **Official Documentation**
- **EPN Program**: https://partnernetwork.ebay.com/
- **Developer Docs**: https://developer.ebay.com/api-docs/buy/static/ref-epn-link-tracking.html
- **Affiliate Headers**: https://developer.ebay.com/api-docs/buy/static/ref-buy-browse-filters.html#ContextualLocation

### **Campaign ID Notes**
- **Campaign ID Format**: Numeric (e.g., `5339128789`)
- **Marketplace Specific**: Each marketplace has its own routing ID (mkrid)
- **EPN Dashboard**: Track clicks, conversions, revenue

### **Custom ID Best Practices**
- **Purpose**: Granular attribution (e.g., per-user, per-search, per-campaign)
- **Format**: Alphanumeric with hyphens (e.g., `carparts-searcher`, `user-12345`)
- **Privacy**: Don't include PII or sensitive data
- **Length**: Keep reasonably short (<50 chars recommended)

---

## Conclusion & Next Steps

### **Current State**
- eBay Buy/Browse API integration is **fully functional**
- OAuth, localization, DTO alignment all **working perfectly**
- **Missing only**: EPN affiliate tracking for revenue attribution

### **Proposed Enhancement**
- **Minimal Code Changes**: ~25 lines across 2 files
- **Zero Breaking Changes**: Graceful degradation when envs not set
- **High ROI**: Enables revenue tracking with minimal development effort
- **Low Risk**: env-based toggle allows instant rollback

### **Implementation Priority**
**Recommended:** ⭐ **HIGH PRIORITY**
- Quick implementation (~1 hour including tests)
- Immediate revenue attribution capability
- No technical blockers or dependencies

### **Ready for Implementation**
✅ Audit complete  
✅ Injection points identified  
✅ Diffs prepared  
✅ Tests specified  
✅ Smoke tests documented  
✅ Rollback plan ready  

**No code modified in this audit. Ready to proceed with implementation when approved.**

---

**Audit Report Generated:** `reports/ebay-affiliate-integration-audit.md`
