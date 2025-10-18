# Amazon Search Flow Audit - Rainforest API Integration

**Generated:** 2025-10-17T17:15:00Z  
**Commit SHA:** `6722fdf56120aa615f0ab3959fb2bb75986e1d2f`  
**Purpose:** Document current Amazon/Rainforest search flow for planned enhancements (customer_location, associate_id)

---

## Executive Summary

The Amazon marketplace search flow uses the **Rainforest API** (direct integration, not RapidAPI proxy) to query amazon.com product catalog. The flow follows a clean architecture pattern:

1. **POST /api/marketplaces** receives vehicle attributes and user query
2. **MarketplacesController** translates non-English queries and builds canonical `cleanSearch` string
3. **MarketplacesManager** orchestrates parallel calls to enabled marketplace services
4. **AmazonService.rainforest** builds Rainforest Search request with parameters: `type=search`, `amazon_domain=amazon.com`, `search_term`, `page`, and optional `customer_zipcode`
5. **Rainforest Client** (native HTTPS) makes authenticated request with `api_key` query parameter
6. **normalizeAmazonProduct** utility maps raw Rainforest items to canonical DTO with Hebrew translation and Israel shipping detection
7. **Response** returns aggregated results with telemetry to frontend

**Current optional parameters**: `customer_zipcode` (if `RAINFOREST_CUSTOMER_ZIPCODE` defined)  
**Planned additions**: `customer_location=il`, `associate_id` (both optional, no breaking changes)

---

## Flow Sequence Diagram

```mermaid
sequenceDiagram
    participant Client as Frontend
    participant Route as POST /api/marketplaces
    participant Controller as MarketplacesController
    participant Manager as MarketplacesManager
    participant Service as AmazonService.rainforest
    participant RFClient as Rainforest Client<br/>(Native HTTPS)
    participant RainforestAPI as Rainforest API<br/>(api.rainforestapi.com)
    participant Normalizer as normalizeAmazonProduct
    
    Client->>Route: POST {maker, model, year, engine, userQuery}
    Route->>Controller: Request validation
    Controller->>Controller: Translate userQuery if non-English
    Controller->>Controller: buildCleanSearch()
    Controller->>Manager: aggregateMarketplaces(cleanSearch)
    Manager->>Service: AmazonService.search({cleanSearch, country, page})
    Service->>Service: Normalize cleanSearch (ASCII only)
    Service->>Service: Build query params:<br/>type=search, amazon_domain=amazon.com,<br/>search_term, page, customer_zipcode?
    Service->>RFClient: makeRainforestRequest(url)
    RFClient->>RFClient: Add api_key to query string
    RFClient->>RainforestAPI: HTTPS GET /request?type=search&...
    RainforestAPI-->>RFClient: {search_results: [...]}
    RFClient-->>Service: {status: 200, data: {...}}
    Service->>Service: Extract search_results array
    Service->>Normalizer: normalizeRainforestItem() for each
    Normalizer->>Normalizer: translateToHebrew(title)
    Normalizer->>Normalizer: detectIsraelShipping(item)
    Normalizer->>Normalizer: normalizeAmazonProduct()
    Normalizer-->>Service: Normalized DTO items
    Service-->>Manager: {status: 200, items: [...], telemetry: {...}}
    Manager-->>Controller: Aggregated results
    Controller-->>Client: JSON response with cleanSearch, results, errors, telemetry
```

---

## File and Function Call Stack

### **1. Route Entry Point**
📄 **File:** `app.js` (Express app setup)  
- Registers route: `app.use('/api/marketplaces', marketplacesRoutes)`

📄 **File:** `src/routes/marketplaces.routes.js`  
- Route handler: `POST /api/marketplaces` → `MarketplacesController.search`

### **2. Controller Orchestration**
📄 **File:** `src/controllers/MarketplacesController.js`  
**Function:** `search(req, res, next)` (Lines ~290-500)

**Responsibilities:**
- Extract request parameters: `{maker, model, year, engine, userQuery}`
- Detect language: `isEnglish(userQuery)` 
- Translate if needed: `GoogleTranslatorService.translateText()` or `translateFromDict()`
- Build cleanSearch: `buildCleanSearch({maker, model, year, subModel, userQuery, engine})` (Line 406)
- Delegate to manager: `aggregateMarketplaces({cleanSearch, country: 'US', page: 1, correlationId})` (Line 426)

### **3. Manager Aggregation**
📄 **File:** `src/managers/MarketplacesManager.js`  
**Function:** `aggregateMarketplaces({cleanSearch, country, page, correlationId})` (Lines ~252-430)

**Key Steps:**
- Line 34: Import Amazon service: `import * as AmazonService from '../services/AmazonService.rainforest.js';`
- Line 339: Call Amazon: `callProvider('amazon', AmazonService.search, searchParams, correlationId)`
- Line 168-175: `callProvider()` helper function that invokes service with params

**Parameters passed to Amazon service:**
```javascript
const searchParams = {
  cleanSearch,  // Canonical search string
  country,      // Fixed to 'US'  
  page,         // Page number (default 1)
  correlationId // Request tracking ID
};
```

### **4. Amazon Service (Rainforest API)**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `search({cleanSearch, country, page, correlationId})` (Lines 336-656)

**Key Operations:**
- **Lines 361-373**: Normalize cleanSearch to ASCII-only
- **Lines 375-395**: Build Rainforest query parameters
- **Line 432**: Make HTTP request: `makeRainforestRequest(url)`
- **Lines 478-482**: Extract `search_results` array from response
- **Line 522**: Normalize items: `rawItems.map(item => normalizeRainforestItem(item))`

### **5. Rainforest HTTP Client**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `makeRainforestRequest(path)` (Lines 244-312)

**Authentication Logic:**
- **Lines 253-261**: Detect API type (Direct vs RapidAPI proxy)
- **Direct API Mode** (Line 254-256): Adds `api_key` as query parameter
- **RapidAPI Proxy Mode** (Line 258-260): Adds headers `X-RapidAPI-Key`, `X-RapidAPI-Host`
- **Line 263-269**: Build native HTTPS request options
- **Line 271-311**: Execute HTTPS request and handle response

### **6. DTO Normalization**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `normalizeRainforestItem(item)` (Lines 193-231)

**Steps:**
1. **Line 201**: Translate title: `translateToHebrew(title)`
2. **Line 204**: Detect shipping: `detectIsraelShipping(item)` 
3. **Lines 207-210**: Normalize product: `normalizeAmazonProduct(item, {titleHebrew, deliveryCountry})`
4. **Lines 213-216**: Add shipping fields: `shipsToIsrael`, `shippingStatus`, `deliveryPhrase`

📄 **File:** `src/utils/normalizeProduct.js`  
**Function:** `normalizeAmazonProduct(rawItem, options)` (Lines 38-93)

**Returns Canonical Amazon DTO.**

---

## Current Rainforest Parameters (Search Request)

### **Parameters Sent Today**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 375-395)

```javascript
// Build query parameters for Rainforest API (correct v2 parameters)
const queryParams = new URLSearchParams();
queryParams.set('type', 'search');  // Required: request type
queryParams.set('amazon_domain', rainforestConfig.amazonDomain);  // e.g., amazon.com
queryParams.set('search_term', normalizedCleanSearch);  // Correct parameter name
queryParams.set('page', String(page));  // Page number

// Optional: Customer zipcode for localization
if (rainforestConfig.customerZipcode) {
  queryParams.set('customer_zipcode', rainforestConfig.customerZipcode);
  // ...
}

const url = `/request?${queryParams.toString()}`;  // Correct endpoint
```

### **Parameter Summary**

| Parameter | Required | Source | Default | Notes |
|-----------|----------|--------|---------|-------|
| `type` | ✅ Yes | Hardcoded | `'search'` | Request type for Rainforest API |
| `amazon_domain` | ✅ Yes | `process.env.AMAZON_DOMAIN` | `'amazon.com'` | Target Amazon marketplace |
| `search_term` | ✅ Yes | Passed as `cleanSearch` | N/A | Canonical search query |
| `page` | ✅ Yes | Passed as parameter | `1` | Pagination |
| `customer_zipcode` | ❌ Optional | `process.env.RAINFOREST_CUSTOMER_ZIPCODE` | `null` | Localization (if defined) |
| `api_key` | ✅ Yes | `process.env.RAINFOREST_API_KEY` | N/A | Added by client layer |

### **Authentication**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 253-256)

```javascript
if (isDirectAPI) {
  // Direct API: Add api_key as query parameter
  const separator = path.includes('?') ? '&' : '?';
  finalPath = `${path}${separator}api_key=${rainforestConfig.apiKey}`;
}
```

**Mode Detection** (Line 57):
```javascript
const isDirectAPI = !rainforestConfig.host.includes('rapidapi.com');
```

---

## Environment Variables Currently Consumed

### **Amazon/Rainforest Configuration**
📄 **File:** `src/config/env.js` (Lines 130-148)

| Variable | Default | Usage | Line |
|----------|---------|-------|------|
| `MARKET_AMAZON_ENABLED` | `true` | Enable/disable Amazon service | 130 |
| `RAINFOREST_API_KEY` | N/A | API authentication key | 238, 248 |
| `MARKET_AMAZON_API_KEY` | N/A | Fallback API key (legacy) | 243 |
| `AMAZON_RAPIDAPI_HOST` | `'api.rainforestapi.com'` | API hostname | 132 |
| `AMAZON_RAPIDAPI_BASE_URL` | `'https://api.rainforestapi.com'` | API base URL | 133-136 |
| `AMAZON_TIMEOUT_MS` | `10000` | Request timeout (ms) | 137 |
| `AMAZON_RETRIES` | `2` | Retry attempts | 138 |

### **Amazon Service Configuration**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 35-54)

| Variable | Default | Usage | Line |
|----------|---------|-------|------|
| `AMAZON_DOMAIN` | `'amazon.com'` | Target Amazon marketplace | 41 |
| `AMAZON_LANGUAGE` | `'en_US'` | API language preference | 42 |
| `AMAZON_DELIVERY_COUNTRY` | `'IL'` | Delivery country for results | 43 |
| `CUSTOMER_LOCATION` | `'Israel'` | Customer location (not used in params yet) | 44 |
| `CURRENCY` | `'ILS'` | Display currency | 45 |
| `RAINFOREST_CUSTOMER_ZIPCODE` | `null` | Optional zipcode for localization | 53 |
| `FILTER_SHIP_ISRAEL` | `false` | Enable post-search shipping filter | 49 |
| `DEBUG_SHIPPING_ANALYSIS` | `false` | Debug mode for shipping data | 51 |

---

## Amazon DTO Currently Returned to Frontend

### **Canonical Amazon DTO Structure**
📄 **File:** `src/utils/normalizeProduct.js` (Lines 38-93)

**Base DTO from normalizeAmazonProduct:**
```javascript
{
  url: string,              // Product URL
  title: string,            // English title  
  titleHebrew: string,      // Hebrew translation
  image: string|null,       // Product image URL
  price: number|null,       // Price value (number, not string!)
  currency: string,         // Currency code (USD, ILS, etc.)
  priceILS: number|null,    // Price converted to ILS
  id: string,               // ASIN
  source: 'amazon',         // Marketplace identifier
  deliveryCountry: string,  // Delivery country (default: 'IL')
}
```

### **Enhanced DTO with Shipping Detection**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 213-216)

**Additional fields added by normalizeRainforestItem:**
```javascript
{
  ...baseDTO,
  shipsToIsrael: boolean,      // Israel shipping detected
  shippingStatus: string,      // Shipping status message
  deliveryPhrase: string|null  // Delivery tagline from API
}
```

### **Complete Frontend DTO Example**
```json
{
  "url": "https://www.amazon.com/...",
  "title": "Toyota Corolla Air Filter 2016...",
  "titleHebrew": "מסנן אוויר לטויוטה קורולה...",
  "image": "https://m.media-amazon.com/images/...",
  "price": 12.97,
  "currency": "USD",
  "priceILS": 44.10,
  "id": "B017OI9N4Y",
  "source": "amazon",
  "deliveryCountry": "IL",
  "shipsToIsrael": false,
  "shippingStatus": "Delivery available (Israel not mentioned)",
  "deliveryPhrase": "FREE delivery Wed, Oct 22..."
}
```

### **DTO Mapper Chain**
1. **Raw Rainforest Item** → `normalizeRainforestItem()` (Lines 193-231)
2. **Translate Title** → `translateToHebrew(title)` (Line 201)
3. **Detect Shipping** → `detectIsraelShipping(item)` (Line 204, Lines 124-183)
4. **Base Normalization** → `normalizeAmazonProduct(item, options)` (Line 207)
5. **Add Shipping Fields** → Lines 213-216
6. **Return Complete DTO**

---

## Concrete Example: Current Request

### **Input (cleanSearch)**
```
"TOYOTA COROLLA 2016 filter air"
```

### **Parameters Built** (Lines 375-395)
```javascript
const queryParams = new URLSearchParams();
queryParams.set('type', 'search');
queryParams.set('amazon_domain', 'amazon.com');
queryParams.set('search_term', 'TOYOTA COROLLA 2016 filter air');
queryParams.set('page', '1');
// customer_zipcode NOT included (env var not set)
```

### **Final URL**
```
/request?type=search&amazon_domain=amazon.com&search_term=TOYOTA+COROLLA+2016+filter+air&page=1
```

### **With Authentication** (Direct API Mode)
```
/request?type=search&amazon_domain=amazon.com&search_term=TOYOTA+COROLLA+2016+filter+air&page=1&api_key=<RAINFOREST_API_KEY>
```

---

## Where to Inject New Optional Parameters

### **✅ Recommended Injection Point**
📄 **File:** `src/services/AmazonService.rainforest.js`  
**Function:** `search()` - Parameter Building Section  
**Lines:** 375-395 (right after existing parameter setup)

**Rationale:**
- **Respects Layer Boundaries**: Service layer is responsible for API-specific parameter construction
- **Configuration-Driven**: Can read from `rainforestConfig` object (sourced from env.js)
- **Conditional Logic**: Already has pattern for optional params (`customer_zipcode`)
- **No Breaking Changes**: Can add params only when env vars are defined
- **Testable**: Service-level injection is easy to test in isolation

### **Proposed Code Addition** (Lines ~392-395, after customer_zipcode)
```javascript
// Lines 375-392: Existing parameters (type, amazon_domain, search_term, page, customer_zipcode)

// NEW: Optional customer_location for Israel-specific results
// Only add when defined AND amazon_domain is amazon.com
// Do NOT send together with customer_zipcode (Rainforest spec)
if (rainforestConfig.customerLocation && 
    rainforestConfig.amazonDomain === 'amazon.com' &&
    !rainforestConfig.customerZipcode) {  // Mutual exclusion
  queryParams.set('customer_location', rainforestConfig.customerLocation);
  logger.debug(
    {
      service: 'amazon-rainforest',
      customerLocation: rainforestConfig.customerLocation,
    },
    'rainforest:location-localization:enabled'
  );
}

// NEW: Optional associate_id for affiliate tracking
if (rainforestConfig.associateId) {
  queryParams.set('associate_id', rainforestConfig.associateId);
  logger.debug(
    {
      service: 'amazon-rainforest',
      associateId: rainforestConfig.associateId,
    },
    'rainforest:associate-id:enabled'
  );
}

// Line 395: const url = `/request?${queryParams.toString()}`;
```

### **Configuration Changes Required**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 35-54)

**Add to rainforestConfig object:**
```javascript
const rainforestConfig = {
  // ... existing config ...
  customerLocation: process.env.RAINFOREST_CUSTOMER_LOCATION || null,  // NEW
  associateId: process.env.RAINFOREST_ASSOCIATE_ID || null,  // NEW
};
```

**No changes needed in:**
- `src/config/env.js` (environment already loaded)
- Controllers (they don't build API params)
- Managers (they pass through cleanSearch)
- Normalizers (DTO structure unchanged)

---

## Operational Considerations

### **Timeouts & Retries**
📄 **File:** `src/services/AmazonService.rainforest.js`

- **Timeout:** 20000ms (20 seconds) - Line 46
- **Retries:** 2 attempts - Line 47
- **Configured via:** `AMAZON_TIMEOUT_MS`, `AMAZON_RETRIES`

### **Circuit Breaker**
**Not currently implemented** for Rainforest service. Error handling via try/catch only.

### **Logging**
- **Debug Mode:** Controlled by `MARKET_DEBUG` environment variable
- **Request Logging:** Lines 398-419 (full URL, params, API mode)
- **Response Logging:** Lines 588-602 (items found, latency)
- **Error Logging:** Lines 436-473 (detailed error responses)

### **Caching**
**No caching implemented.** Every request hits Rainforest API directly.

### **Rate Limiting**
**No explicit rate limiting.** Relies on Rainforest API's own limits.

---

## Tests That Exercise Amazon Search Flow

### **Unit Tests**
- `tests/amazon/AmazonService.search.test.js` - Service search function tests
- `tests/amazon/validation.schemas.test.js` - Schema validation

### **Integration Tests**
- `tests/controllers/marketplaces.controller.int.test.js` - Controller integration
- `tests/integration/manager.vetListings.integration.test.js` - Manager flow

### **E2E Tests**
- `tests/e2e/marketplace.search.e2e.test.js` - Full flow end-to-end
- `tests/e2e/marketplace.cleanSearch.vetting.e2e.test.js` - cleanSearch validation
- `tests/e2e/health.endpoints.e2e.test.js` - Health check endpoints

### **Fixtures**
- `tests/fixtures/marketplaces/amazon/scenario-a-honda-civic-brake-pads.json`
- `tests/fixtures/marketplaces/amazon/scenario-b-kia-sportage-turbo.json`
- `tests/fixtures/marketplaces/amazon/scenario-c-toyota-corolla-alternator.json`
- `tests/fixtures/marketplaces/amazon/scenario-d-ford-f150-flux-capacitor.json`

### **Tests Requiring Updates** (After Parameter Addition)
1. `tests/amazon/AmazonService.search.test.js` - Verify optional params are added conditionally
2. `tests/controllers/marketplaces.controller.int.test.js` - Ensure params don't break integration
3. `tests/e2e/marketplace.search.e2e.test.js` - Validate end-to-end flow with new params
4. Mock data fixtures may need updates if they validate exact param structures

---

## Alternatives for Israel Shipping in Rainforest

### **Current Approach: Post-Search Detection**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 124-183)

**Function:** `detectIsraelShipping(item)`

**Method:**
- Analyzes `delivery.tagline`, `delivery.text`, `availability.raw` fields
- Searches for case-insensitive "israel" string
- Sets `shipsToIsrael: true` if found
- **Limitation:** Relies on Amazon including "Israel" in delivery text (not guaranteed)

### **Alternative 1: customer_location Parameter** ⭐ **RECOMMENDED**
**Rainforest Spec:** `customer_location=<country_code>`

**Benefits:**
- Tells Rainforest API to return results for specific customer location
- May influence shipping options and availability in API response
- More reliable than post-search text matching
- **Usage:** `customer_location=il` for Israel

**Constraints:**
- Only supported for `amazon.com` domain
- Cannot be used together with `customer_zipcode` (mutually exclusive)
- Should enhance (not replace) post-search detection

### **Alternative 2: delivery_zip Parameter**
**Rainforest Spec:** `delivery_zip=<zipcode>`

**Benefits:**
- More specific than country-level `customer_location`
- Can provide region-specific delivery estimates
- **Example:** `delivery_zip=6100000` (Tel Aviv area)

**Constraints:**
- Requires knowing specific Israeli zipcodes
- More configuration overhead
- May be overkill for general "ships to Israel" detection

### **Alternative 3: Enhanced Post-Search Filtering**
**Current Implementation:** Lines 545-584

**Potential Enhancements:**
- Parse delivery cost/availability fields more intelligently
- Check for specific shipping carriers that serve Israel
- Analyze `delivery.price` for international shipping indicators
- Filter items with `is_prime` (less likely to ship internationally)

**Location:** Same function, improved regex/logic in `detectIsraelShipping()`

### **Recommended Strategy**
1. **Add `customer_location=il`** as primary enhancement (Rainforest API level)
2. **Keep existing `detectIsraelShipping()`** as secondary validation
3. **Optionally enable filtering** via `FILTER_SHIP_ISRAEL=true` for strict Israel-only results

---

## Code References Summary

### **Request Flow Chain**
```
POST /api/marketplaces
  ↓
src/routes/marketplaces.routes.js
  ↓
src/controllers/MarketplacesController.js::search() [Lines 290-500]
  → buildCleanSearch() [Line 406]
  → aggregateMarketplaces() [Line 426]
  ↓
src/managers/MarketplacesManager.js::aggregateMarketplaces() [Lines 252-430]
  → callProvider('amazon', AmazonService.search, ...) [Line 339]
  ↓
src/services/AmazonService.rainforest.js::search() [Lines 336-656]
  → Build query params [Lines 375-395] ⭐ INJECTION POINT
  → makeRainforestRequest(url) [Line 432]
  ↓
src/services/AmazonService.rainforest.js::makeRainforestRequest() [Lines 244-312]
  → Add api_key [Lines 253-256]
  → Native HTTPS request [Lines 263-311]
  ↓
Rainforest API Response
  ↓
src/services/AmazonService.rainforest.js::normalizeRainforestItem() [Lines 193-231]
  → translateToHebrew() [Line 201]
  → detectIsraelShipping() [Line 204]
  → normalizeAmazonProduct() [Line 207]
  ↓
src/utils/normalizeProduct.js::normalizeAmazonProduct() [Lines 38-93]
  → Convert currency [Lines 61-68]
  → Build canonical DTO [Lines 71-82]
  ↓
Frontend DTO (with shipping fields added)
```

### **Key Files by Layer**

| Layer | File | Key Functions |
|-------|------|---------------|
| **Route** | `app.js` | Express app setup |
| **Route** | `src/routes/marketplaces.routes.js` | Route registration |
| **Controller** | `src/controllers/MarketplacesController.js` | `search()` |
| **Manager** | `src/managers/MarketplacesManager.js` | `aggregateMarketplaces()`, `callProvider()` |
| **Service** | `src/services/AmazonService.rainforest.js` | `search()`, `makeRainforestRequest()`, `normalizeRainforestItem()`, `detectIsraelShipping()` |
| **Utility** | `src/utils/normalizeProduct.js` | `normalizeAmazonProduct()` |
| **Utility** | `src/utils/translation.js` | `translateToHebrew()` |
| **Utility** | `src/utils/currency.js` | `convertCurrency()` |
| **Utility** | `src/utils/cleanSearch.js` | `buildCleanSearch()` |
| **Config** | `src/config/env.js` | Environment variable loading |

---

## Parameter Injection Strategy

### **✅ Recommended Approach: Service-Level Injection**

**Why inject at service layer (AmazonService.rainforest.js)?**

1. **Single Responsibility**: Service layer owns API-specific parameter construction
2. **Configuration Isolation**: Keeps Rainforest-specific params out of shared manager/controller
3. **Backward Compatibility**: Optional params don't affect calling code
4. **Easy Testing**: Service tests can verify param logic independently
5. **Future-Proof**: Can add more Rainforest-specific params without touching upper layers

**Implementation Pattern:**
```javascript
// EXISTING: Lines 375-392
queryParams.set('type', 'search');
queryParams.set('amazon_domain', rainforestConfig.amazonDomain);
queryParams.set('search_term', normalizedCleanSearch);
queryParams.set('page', String(page));

if (rainforestConfig.customerZipcode) {
  queryParams.set('customer_zipcode', rainforestConfig.customerZipcode);
}

// NEW: Lines ~393-410 (proposed)
// ⚠️ customer_location and customer_zipcode are mutually exclusive
if (rainforestConfig.customerLocation && 
    rainforestConfig.amazonDomain === 'amazon.com' &&
    !rainforestConfig.customerZipcode) {
  queryParams.set('customer_location', rainforestConfig.customerLocation);
}

if (rainforestConfig.associateId) {
  queryParams.set('associate_id', rainforestConfig.associateId);
}
```

**Configuration Addition** (Lines 35-54):
```javascript
const rainforestConfig = {
  // ... existing config ...
  customerLocation: process.env.RAINFOREST_CUSTOMER_LOCATION || null,  // e.g., 'il'
  associateId: process.env.RAINFOREST_ASSOCIATE_ID || null,            // e.g., affiliate tag
};
```

### **Environment Variables to Add**
```bash
# .env additions (optional)
RAINFOREST_CUSTOMER_LOCATION=il           # Country code for customer location
RAINFOREST_ASSOCIATE_ID=<your-tag>        # Amazon Associates affiliate ID
```

### **No Changes Required In:**
- ✅ `src/config/env.js` - Already loads all env vars via dotenv
- ✅ `src/controllers/MarketplacesController.js` - Doesn't build API params
- ✅ `src/managers/MarketplacesManager.js` - Passes cleanSearch through
- ✅ `src/utils/normalizeProduct.js` - DTO structure unchanged
- ✅ `app.js` / Routes - No routing changes

---

## Rainforest API Shipping Enhancement Options

### **Option 1: customer_location Parameter** ⭐ **PRIMARY RECOMMENDATION**
```
customer_location=il
```

**Pros:**
- Official Rainforest parameter for geographic localization
- May influence API to return Israel-relevant shipping info
- Simple country code (no zipcode lookup needed)
- Works with amazon.com domain

**Cons:**
- Cannot guarantee API will filter to Israel-shipping items only
- Still need post-search `detectIsraelShipping()` validation

**When to Use:**
- Always (when targeting Israel customers)
- Mutually exclusive with `customer_zipcode`

### **Option 2: customer_zipcode Parameter** (CURRENTLY SUPPORTED)
```
customer_zipcode=6100000  # Tel Aviv
```

**Pros:**
- More specific than country-level location
- May provide better delivery estimates
- Currently implemented in codebase

**Cons:**
- Requires specific zipcode configuration
- Mutually exclusive with `customer_location`
- Less flexible than country-level approach

**Current Usage:**
- Enabled when `RAINFOREST_CUSTOMER_ZIPCODE` env var is set
- Lines 382-392 in AmazonService.rainforest.js

### **Option 3: Enhanced detectIsraelShipping() Logic**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 124-183)

**Current Detection:**
```javascript
const combinedText = [
  deliveryTagline,
  deliveryText,
  availabilityRaw,
  availabilityType,
].join(' ').toLowerCase();

if (combinedText.includes('israel')) {
  result.shipsToIsrael = true;
  result.shippingStatus = 'Ships to Israel';
}
```

**Potential Enhancements:**
- Parse `delivery.price.is_free` for international shipping
- Check `availability.dispatch_days` for reasonable delivery times
- Analyze seller location vs customer location
- Match against known Israel-shipping carriers

**Implementation Note:** Would require more comprehensive Rainforest response data analysis

### **Option 4: Post-Search Filtering**
📄 **File:** `src/services/AmazonService.rainforest.js` (Lines 545-584)

**Current Implementation:**
```javascript
if (rainforestConfig.filterShipIsrael) {
  items = items.filter(item => item.shipsToIsrael === true);
}
```

**Control:** `FILTER_SHIP_ISRAEL=true` environment variable

**Pros:**
- Guarantees only Israel-shipping items returned
- User-controllable via env var
- No API changes needed

**Cons:**
- May reduce result count significantly
- Post-search filtering (not API-level)
- Depends on detection accuracy

---

## Recommended Implementation Plan

### **Phase 1: Add customer_location (Primary)**
1. Add `RAINFOREST_CUSTOMER_LOCATION=il` to .env
2. Update `rainforestConfig` in AmazonService.rainforest.js (Line ~54)
3. Add conditional param injection (Lines ~393-401)
4. Add mutual exclusion logic with `customer_zipcode`
5. Update tests to verify param appears when env var set
6. Verify param NOT sent when env var absent

### **Phase 2: Add associate_id (Secondary)**
1. Add `RAINFOREST_ASSOCIATE_ID=<tag>` to .env (if applicable)
2. Update `rainforestConfig` in AmazonService.rainforest.js
3. Add conditional param injection (Lines ~402-410)
4. No mutual exclusion needed (can coexist with other params)
5. Update tests to verify optional behavior

### **Phase 3: Monitor & Validate**
1. Compare shipping detection rates before/after `customer_location`
2. Analyze Rainforest response changes (delivery fields)
3. Consider enabling `FILTER_SHIP_ISRAEL=true` for strict filtering
4. Log when params are injected for observability

---

## Rainforest API Documentation References

### **Search Parameters (Official)**
- **type**: `'search'` (required)
- **amazon_domain**: Target marketplace (required)
- **search_term**: Query string (required)
- **page**: Pagination (required)
- **customer_location**: Country code (optional, e.g., 'il', 'us')
- **customer_zipcode**: ZIP code (optional, mutually exclusive with customer_location)
- **associate_id**: Amazon Associates tag (optional)
- **language**: API response language (optional)
- **sort_by**: Sort order (optional)
- **max_page**: Max pages to retrieve (optional)

### **Mutual Exclusions**
- `customer_location` **cannot** be used with `customer_zipcode`
- Choose one based on specificity needs:
  - **Country-level**: Use `customer_location=il`
  - **Region-specific**: Use `customer_zipcode=6100000`

---

## Architecture Compliance Check

### **✅ Follows Backend Architecture Principles**
📄 **Reference:** `tools/BackendArchitecture.md`

- **Routes** → Define HTTP endpoints, delegate immediately ✅
- **Controllers** → Validate input, orchestrate flow, build cleanSearch ✅
- **Managers** → Coordinate multiple services, aggregate results ✅
- **Services** → Perform external I/O only, build API-specific params ✅
- **Utilities** → Provide reusable normalization, translation, currency logic ✅

### **Parameter Injection Follows Correct Layer**
- **Config Layer**: Loads env vars (src/config/env.js) ✅
- **Service Layer**: Builds API params from config (proposed injection point) ✅
- **No Leakage**: Controllers/Managers don't know about Rainforest-specific params ✅

---

## Summary & Next Steps

### **Current State**
- **Amazon search uses Rainforest API** with 5 parameters: `type`, `amazon_domain`, `search_term`, `page`, optional `customer_zipcode`
- **DTO normalization** produces consistent frontend structure with Hebrew translation and Israel shipping detection
- **Flow is clean** following architecture boundaries correctly

### **Planned Enhancements**
- **Add `customer_location=il`** when `RAINFOREST_CUSTOMER_LOCATION` defined (improves Israel shipping detection)
- **Add `associate_id`** when `RAINFOREST_ASSOCIATE_ID` defined (affiliate tracking)
- **Both optional** - service behaves identically when env vars absent

### **Injection Points Identified**
- **Service Config** (Line ~54): Add env var reads to `rainforestConfig`
- **Parameter Building** (Lines ~393-410): Add conditional param injection
- **No other changes needed** - architecture supports optional params elegantly

### **Testing Requirements**
- Update 3-4 test files to verify optional parameter behavior
- Ensure no regression when params absent
- Validate mutual exclusion of `customer_location` and `customer_zipcode`

---

**Audit Complete. No code modified. Ready for implementation phase.**
