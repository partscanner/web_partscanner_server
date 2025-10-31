# Product DTO Flow - End-to-End Architecture

**Purpose**: Document the complete request → response flow for marketplace search, focusing on where Product DTOs are created and finalized.

**Date**: October 31, 2025  
**Status**: Read-only analysis (no code modifications)

---

## A. Request → Response Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────────┐
│ 1. ENTRY POINT                                                          │
│    POST /api/marketplaces                                               │
│    ↓                                                                    │
│    src/routes/marketplaces.routes.js                                    │
│    - Zod validation (MarketplacesSearchSchema)                          │
│    - Attaches request ID                                                │
└─────────────────────────────────────────────────────────────────────────┘
                                ↓
┌─────────────────────────────────────────────────────────────────────────┐
│ 2. CONTROLLER LAYER                                                     │
│    src/controllers/MarketplacesController.js                            │
│    Function: search(req, res, next)  [Lines 301-501]                    │
│                                                                         │
│    Responsibilities:                                                    │
│    ✓ VIN privacy validation (reject VIN-like patterns)                  │
│    ✓ Language detection (isEnglish())                                   │
│    ✓ Translation orchestration (dictionary → GoogleTranslatorService)   │
│    ✓ Build canonical cleanSearch (buildCleanSearch())                   │
│    ✓ Call MarketplacesManager for aggregation                           │
│    ✓ Assemble final response with telemetry                             │
└─────────────────────────────────────────────────────────────────────────┘
                                ↓
┌─────────────────────────────────────────────────────────────────────────┐
│ 3. AGGREGATION LAYER                                                    │
│    src/managers/MarketplacesManager.js                                  │
│    Function: aggregateMarketplaces(payload)  [Lines 252-499]            │
│                                                                         │
│    Responsibilities:                                                    │
│    ✓ Apply feature flags (which providers enabled)                      │
│    ✓ Finalize cleanSearch (finalizeCleanSearch())                       │
│    ✓ Fan-out to provider services (parallel Promise.allSettled)         │
│    ✓ Normalize items via normalizeProviderItem() (legacy fallback)      │
│    ✓ Cap results at 10 items per provider                               │
│    ✓ Handle failures gracefully (fail-safe design)                      │
└─────────────────────────────────────────────────────────────────────────┘
                                ↓
                    ┌───────────┴───────────┐
                    ↓                       ↓
        ┌────────────────────┐  ┌────────────────────┐
        │ AMAZON PATH        │  │ EBAY PATH          │
        └────────────────────┘  └────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│ 4A. AMAZON SERVICE LAYER                                                │
│     src/services/AmazonService.rainforest.js                            │
│     Function: search({ cleanSearch, country, page })  [Lines 397-732]   │
│                                                                         │
│     Flow:                                                               │
│     ① Build Rainforest API query params                                 
│     ② Make HTTPS request to api.rainforestapi.com                      │
│     ③ Extract rawItems from response.search_results[]                  │
│     ④ For each item → normalizeRainforestItem()  [Lines 252-291]       │
│         → translateToHebrew(title)                                      │
│         → detectIsraelShipping(item)  [async, returns shipping info]    │
│         → normalizeAmazonProduct(item, options)  [from utils]           │
│         → Augment with shipping fields                                  │
│     ⑤ Filter nulls, apply shipping filter if enabled                   │
│     ⑥ Return { status, items: ProductDTO[], raw, telemetry }           │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│ 4B. EBAY SERVICE LAYER                                                  │
│     src/services/EbayService.official.js                                │
│     Function: search({ cleanSearch, country, page })  [Lines 560-771]   │
│                                                                         │
│     Flow:                                                               │
│     ① Get OAuth access token (cached, auto-refresh)                    │
│     ② Build Browse API query params                                    │
│     ③ Make request to api.ebay.com/buy/browse/v1/item_summary/search   │
│     ④ Extract rawItems from response.itemSummaries[]                   │
│     ⑤ For each item → normalizeEbayItem()  [Lines 405-529]             │
│         → Extract core fields (itemId, title, url, price)               │
│         → translateToHebrew(title)                                      │
│         → convertCurrency(price, currency, 'ILS')                       │
│         → Build shipping status (with price conversion + translation)   │
│     ⑥ Filter nulls, cap at targetItems                                 │
│     ⑦ Return { status, items: ProductDTO[], raw, telemetry }           │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│ 4C. OTHER PROVIDERS (MadeInChina, Temu, AliExpress)                     │
│     Similar pattern to Amazon/eBay but use manager's legacy normalizer  │
│                                                                         │
│     src/services/MadeInChinaService.js                                  │
│     - Returns { items: rawItems[] }                                     │
│     - Manager normalizes via normalizeProviderItem() fallback           │
│     - Results in legacy DTO (missing titleHebrew, priceILS, shipping)   │
└─────────────────────────────────────────────────────────────────────────┘

                                ↓
┌─────────────────────────────────────────────────────────────────────────┐
│ 5. MANAGER AGGREGATION                                                  │
│    src/managers/MarketplacesManager.js                                  │
│    Function: normalizeProviderItem(item, source)  [Lines 68-143]        │
│                                                                         │
│    Logic:                                                               │
│    ① Check if item already normalized: item.source === source          │
│       → YES: Pass through unchanged (Amazon/eBay already normalized)    │
│       → NO: Apply legacy normalization (switch/case per provider)       │
│    ② Extract fields based on provider-specific field names             │
│    ③ Return basic DTO (7 fields: url, title, image, price, etc.)       │
│    ④ Missing: titleHebrew, priceILS, shipping fields                   │
└─────────────────────────────────────────────────────────────────────────┘
                                ↓
┌─────────────────────────────────────────────────────────────────────────┐
│ 6. FINAL RESPONSE ASSEMBLY                                              │
│    src/controllers/MarketplacesController.js  [Lines 436-453]           │
│                                                                         │
│    Response Shape:                                                      │
│    {                                                                    │
│      cleanSearch: string,                                               │
│      results: {                                                         │
│        amazon: ProductDTO[],      // Extended DTO (11 fields)           │
│        ebay: ProductDTO[],        // Extended DTO + metadata            │
│        madeinchina: ProductDTO[], // Legacy DTO (7 fields)              │
│        temu: ProductDTO[],        // Legacy DTO                         │ 
│        aliexpress: ProductDTO[]   // Legacy DTO                         │ 
│      },                                                                 │
│      errors: { [provider]: string | undefined },                        │
│      reqId: string,                                                     │
│      telemetry: {                                                       │
│        languageDetected: 'en' | 'non-en',                               │
│        translatedUsed: boolean,                                         │
│        cleanSearch: string                                              │
│      }                                                                  │
│    }                                                                    │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## B. Key Files and Functions

### Entry Points (Routes/Controllers)

| File | Function | Lines | Purpose |
|------|----------|-------|---------|
| `src/routes/marketplaces.routes.js` | POST /api/marketplaces | 1-50 | Route registration + Zod validation |
| `src/controllers/MarketplacesController.js` | `search()` | 301-501 | Request orchestration, translation, cleanSearch building |

### Provider Services (Amazon, eBay, Others)

| File | Function | Lines | Output |
|------|----------|-------|--------|
| `src/services/AmazonService.rainforest.js` | `search()` | 397-732 | Extended ProductDTO[] |
| `src/services/AmazonService.rainforest.js` | `normalizeRainforestItem()` | 252-291 | Single ProductDTO |
| `src/services/EbayService.official.js` | `search()` | 560-771 | Extended ProductDTO[] |
| `src/services/EbayService.official.js` | `normalizeEbayItem()` | 405-529 | Single ProductDTO |
| `src/services/MadeInChinaService.js` | `search()` | 190-632 | Raw items (normalized by manager) |
| `src/services/TemuService.js` | `search()` | Similar | Raw items (normalized by manager) |
| `src/services/AliExpressService.js` | `search()` | Similar | Raw items (normalized by manager) |

### Normalizers/DTO Builders

| File | Function | Lines | Stage | DTO Type |
|------|----------|-------|-------|----------|
| `src/utils/normalizeProduct.js` | `normalizeAmazonProduct()` | 38-93 | Utility | Basic DTO (10 fields) |
| `src/utils/normalizeProduct.js` | `normalizeEbayProduct()` | 104-162 | Utility | Basic DTO + metadata |
| `src/utils/normalizeProduct.js` | `normalizeGenericProduct()` | 173-226 | Utility | Basic DTO |
| `src/services/AmazonService.rainforest.js` | `normalizeRainforestItem()` | 252-291 | Service | Extended DTO (11 fields) |
| `src/services/EbayService.official.js` | `normalizeEbayItem()` | 405-529 | Service | Extended DTO (11 fields) |
| `src/managers/MarketplacesManager.js` | `normalizeProviderItem()` | 68-143 | Manager | Legacy DTO (7 fields) |

### Aggregation/Manager Layer

| File | Function | Lines | Purpose |
|------|----------|-------|---------|
| `src/managers/MarketplacesManager.js` | `aggregateMarketplaces()` | 252-499 | Fan-out orchestration |
| `src/managers/MarketplacesManager.js` | `callProvider()` | 153-241 | Single provider call |
| `src/managers/MarketplacesManager.js` | `normalizeProviderItem()` | 68-143 | Legacy fallback normalizer |
| `src/managers/MarketplacesManager.js` | `getProviderFlags()` | 49-58 | Feature flag resolution |

### Final Response Assembly

| File | Function | Lines | Purpose |
|------|----------|-------|---------|
| `src/controllers/MarketplacesController.js` | `search()` | 436-453 | Build final JSON response |

---

## C. Product DTO Creation Points

### DTO Creation Order (Per Provider)

**Amazon (Primary Path)**:
```
Raw Rainforest API response
  → AmazonService.normalizeRainforestItem()
    → translateToHebrew(title)
    → detectIsraelShipping(item) [async]
    → normalizeAmazonProduct(item, options)  [from utils/normalizeProduct.js]
      → convertCurrency(price, currency, 'ILS')
    → Augment with shipping fields
  → Extended ProductDTO (11 fields)
  → Manager receives pre-normalized items (pass-through)
  → Controller receives Extended ProductDTO[]
```

**eBay (Primary Path)**:
```
Raw eBay Browse API response
  → EbayService.normalizeEbayItem()
    → Extract core fields (inline, no utility call)
    → translateToHebrew(title)
    → convertCurrency(price, currency, 'ILS')
    → Build shipping status (with price conversion)
    → replaceMonetaryAmountWithILS()
    → translateToHebrew(shippingStatus)
  → Extended ProductDTO (11 fields + metadata)
  → Manager receives pre-normalized items (pass-through)
  → Controller receives Extended ProductDTO[]
```

**MadeInChina/Temu/AliExpress (Legacy Path)**:
```
Raw provider API response
  → Service returns raw items (no normalization)
  → Manager.normalizeProviderItem()
    → Switch/case per provider
    → Map provider-specific field names
  → Legacy ProductDTO (7 fields)
  → Controller receives Legacy ProductDTO[]
```

### DTO Finalization Points

1. **Amazon/eBay**: DTO finalized in **service layer** (normalizeRainforestItem, normalizeEbayItem)
2. **Other Providers**: DTO finalized in **manager layer** (normalizeProviderItem)
3. **No post-processing**: Controller does NOT mutate DTOs, only assembles response

---

## D. Supporting Utilities

### Translation
- **File**: `src/utils/translation.js`
- **Function**: `translateToHebrew(text)`
- **Used by**: Amazon service, eBay service
- **Purpose**: Translate English titles to Hebrew for frontend display

### Currency Conversion
- **File**: `src/utils/currency.js`
- **Function**: `convertCurrency(amount, fromCurrency, toCurrency)`
- **Used by**: Amazon utility, eBay service, delivery text processor
- **Purpose**: Convert prices to ILS with fixed exchange rates

### Delivery Text Processing
- **File**: `src/utils/deliveryTextPrice.js`
- **Function**: `replaceMonetaryAmountWithILS(text, convertFn)`
- **Used by**: Amazon service (detectIsraelShipping), eBay service
- **Purpose**: Find embedded prices in text (e.g., "$12.99") and convert to ILS

### Shipping Detection (Amazon-specific)
- **File**: `src/services/AmazonService.rainforest.js`
- **Function**: `detectIsraelShipping(item)` [Lines 136-242]
- **Purpose**: Analyze delivery fields for Israel shipping confirmation
- **Returns**: `{ shipsToIsrael, shippingStatus, deliveryPhrase }`

### CleanSearch Processing
- **File**: `src/utils/cleanSearch.js`
- **Function**: `buildCleanSearch(input)`, `finalizeCleanSearch(dto)`
- **Used by**: Controller (build), Manager (finalize)
- **Purpose**: Create space-delimited canonical search string

---

## E. Critical Observations

### 1. Heterogeneous DTO Shapes
- **Amazon**: Extended DTO (11 fields including shipping)
- **eBay**: Extended DTO + metadata object (12+ fields)
- **Others**: Legacy DTO (7 fields, missing titleHebrew, priceILS, shipping)

### 2. No Centralized Validation
- No Zod schema for ProductDTO
- No runtime validation of DTO shape
- JSDoc `@typedef` exists but not enforced

### 3. Pass-Through Logic
- Manager checks `item.source === source` to detect pre-normalized items
- If match → pass through unchanged
- If no match → apply legacy normalization

### 4. Null Handling
- Normalizers return `null` for invalid items
- Manager filters nulls: `.filter(item => item !== null)`
- No "unknown" defaults used (complies with requirement)

### 5. Field Extraction from Provider APIs

**Amazon (Rainforest API)**:
- `item.link` → `url`
- `item.title` → `title` + `titleHebrew` (translated)
- `item.price.value` → `price` (number)
- `item.price.currency` → `currency`
- `item.asin` → `id`
- `item.delivery.*` → shipping fields (parsed)

**eBay (Browse API)**:
- `item.itemAffiliateWebUrl` / `item.itemWebUrl` → `url`
- `item.title` → `title` + `titleHebrew` (translated)
- `item.price.value` → `price` (number)
- `item.itemId` → `id`
- `item.condition` / `item.conditionId` → `metadata.condition` (currently)
- `item.shippingOptions[0].*` → shipping fields (computed)

---

## F. Next Steps (For Implementation Phase)

This flow analysis provides the foundation for adding the `condition` field. Key injection points identified:

1. **Amazon**: Extract from `item.condition` (if available in Rainforest API) in `normalizeRainforestItem()`
2. **eBay**: Promote `item.condition` from `metadata.condition` to top-level field in `normalizeEbayItem()`
3. **Utility**: Add `condition` field to `normalizeAmazonProduct()` and `normalizeEbayProduct()`
4. **Manager**: Add `condition` field to legacy `normalizeProviderItem()` normalizer

---

**End of Flow Analysis**


