# eBay Shipping-to-Israel Filter Design

**Document Version:** 1.0  
**Date:** 2025-10-12  
**Status:** Design Phase  
**Target:** CarPartsSearcher - eBay Integration

---

## 🎯 Objectives

Integrate eBay's Official APIs to fetch car parts listings with **strict shipping-to-Israel filtering**. Only items with explicit evidence of shipping to Israel will be included in results. All items must have Hebrew titles and ILS pricing, matching the Amazon integration behavior.

### Core Requirements

1. ✅ **Explicit Shipping Evidence Required** - No guessing; discard items without confirmation
2. ✅ **Hebrew Translation** - All titles translated via Google Translate
3. ✅ **ILS Currency** - Price conversion at 3.4 USD → ILS rate
4. ✅ **Israel-Only Results** - Filter out non-shippable items before normalization
5. ✅ **Maintain Existing Architecture** - Reuse translation/currency utilities

---

## 📚 eBay API Architecture

### Primary API: eBay Buy Browse API

**Base URL:** `https://api.ebay.com/buy/browse/v1`

**Authentication:** OAuth 2.0 Client Credentials (already implemented)

### Key Endpoints

#### 1. Item Summary Search (Current - Insufficient for Shipping)

```
GET /buy/browse/v1/item_summary/search
```

**What it provides:**
- Basic item info (title, price, image, itemId)
- Limited shipping info (`shippingOptions` array - often empty or incomplete)
- Does NOT consistently include destination countries

**Limitation:** 🚫 **Cannot reliably determine shipping to Israel**

---

#### 2. Get Item (Required for Shipping Details)

```
GET /buy/browse/v1/item/{item_id}
```

**What it provides:**
- Complete item details
- Full shipping information via `shipToLocations` object
- Detailed `shippingOptions` with costs and regions

**Structure of `shipToLocations`:**
```json
{
  "shipToLocations": {
    "regionIncluded": [
      {
        "regionName": "Worldwide",
        "regionType": "WORLDWIDE"
      }
    ],
    "regionExcluded": [
      {
        "regionName": "APO/FPO",
        "regionType": "LOCATION"
      }
    ]
  }
}
```

**This is our primary source of truth.**

---

## 🔍 Shipping Metadata Fields Analysis

### Field Hierarchy (Priority Order)

| Field | Location | Reliability | Notes |
|-------|----------|-------------|-------|
| `shipToLocations.regionIncluded` | Item Details | ⭐⭐⭐ HIGH | Most reliable - explicit regions |
| `shipToLocations.regionExcluded` | Item Details | ⭐⭐⭐ HIGH | Blocks specific regions |
| `shippingOptions[].shippingCost` | Item Details | ⭐⭐ MEDIUM | May exist but not always |
| `shippingOptions[].shipToLocationUsedForEstimate` | Item Details | ⭐⭐ MEDIUM | Estimate location |
| `itemLocation.country` | Item Summary | ⭐ LOW | Seller location, not shipping |

### Region Types (from eBay API)

```typescript
enum RegionType {
  WORLDWIDE = "WORLDWIDE",           // Ships everywhere (includes Israel)
  WORLD_REGION = "WORLD_REGION",     // E.g., "Europe", "Middle East"
  COUNTRY = "COUNTRY",               // Specific country (e.g., "Israel")
  STATE_OR_PROVINCE = "STATE_OR_PROVINCE",
  LOCATION = "LOCATION"              // APO/FPO, etc.
}
```

---

## 🧠 Decision Logic: Does Item Ship to Israel?

### Algorithm Overview

```
FOR each eBay item:
  1. Fetch item details via GET /buy/browse/v1/item/{item_id}
  2. Extract shipToLocations.regionIncluded
  3. Extract shipToLocations.regionExcluded
  4. Apply decision rules (see below)
  5. If YES → normalize, translate, convert currency
  6. If NO → discard item completely
```

### Decision Rules (Evaluated in Order)

#### Rule 1: Explicit Israel Inclusion ✅

**Check:** Does `regionIncluded` contain Israel?

```javascript
regionIncluded.some(region => 
  region.regionType === 'COUNTRY' && 
  region.regionName === 'Israel'
)
```

**Result:** ✅ **INCLUDE** - Explicit confirmation

---

#### Rule 2: Worldwide Inclusion ✅

**Check:** Does `regionIncluded` contain "Worldwide"?

```javascript
regionIncluded.some(region => 
  region.regionType === 'WORLDWIDE' ||
  region.regionName === 'Worldwide'
)
```

**AND:** Israel is NOT in `regionExcluded`

```javascript
!regionExcluded.some(region => 
  region.regionType === 'COUNTRY' && 
  region.regionName === 'Israel'
)
```

**Result:** ✅ **INCLUDE** - Worldwide includes Israel unless explicitly excluded

---

#### Rule 3: Middle East Region Inclusion ✅

**Check:** Does `regionIncluded` contain "Middle East"?

```javascript
regionIncluded.some(region => 
  region.regionType === 'WORLD_REGION' && 
  region.regionName === 'Middle East'
)
```

**AND:** Israel is NOT in `regionExcluded`

**Result:** ✅ **INCLUDE** - Regional coverage includes Israel

---

#### Rule 4: Israel in Exclusion List ❌

**Check:** Is Israel explicitly excluded?

```javascript
regionExcluded.some(region => 
  region.regionType === 'COUNTRY' && 
  region.regionName === 'Israel'
)
```

**Result:** ❌ **DISCARD** - Explicit exclusion overrides all

---

#### Rule 5: No Shipping Info ❌

**Check:** `shipToLocations` is missing or empty

```javascript
!shipToLocations || 
!shipToLocations.regionIncluded ||
shipToLocations.regionIncluded.length === 0
```

**Result:** ❌ **DISCARD** - Cannot confirm shipping

**Rationale:** We require explicit evidence. Ambiguity = discard.

---

#### Rule 6: Limited Regional Shipping (Not Israel) ❌

**Check:** Only ships to specific countries/regions that don't include Israel

```javascript
regionIncluded.length > 0 &&
!includesIsrael(regionIncluded) &&
!includesWorldwide(regionIncluded) &&
!includesMiddleEast(regionIncluded)
```

**Example:**
```json
{
  "regionIncluded": [
    {"regionName": "United States", "regionType": "COUNTRY"}
  ]
}
```

**Result:** ❌ **DISCARD** - Doesn't ship to Israel

---

## 🚫 Why Discard Items Without Evidence

### Principle: Conservative Filtering

**Philosophy:** Better to show fewer results that are guaranteed to be purchasable than to show many items that can't be shipped.

### User Experience Impact

**Scenario 1: Include Ambiguous Items**
- User sees 50 brake pad listings
- User clicks on 10 items
- 7 don't ship to Israel
- User frustrated, wastes time
- **Outcome:** ❌ Bad UX

**Scenario 2: Discard Ambiguous Items**
- User sees 15 brake pad listings
- User clicks on 10 items
- All 10 ship to Israel
- User finds what they need quickly
- **Outcome:** ✅ Good UX

### Business Logic

1. **Trust:** Users trust results are shippable
2. **Time:** No wasted time on non-shippable items
3. **Conversion:** Higher purchase completion rate
4. **Reputation:** Platform known for accurate results

### Technical Rationale

- eBay API provides explicit shipping data
- No need to guess or infer
- Reduces support burden
- Prevents cart abandonment

---

## 🏗️ Implementation Architecture

### Two-Phase API Call Strategy

#### Phase 1: Search (Get Item IDs)

```
GET /buy/browse/v1/item_summary/search?q=brake+pads&limit=50
```

**Returns:** Array of item summaries with `itemId`

**Extract:** `itemId` for each item

---

#### Phase 2: Details (Get Shipping Info)

For each `itemId`:

```
GET /buy/browse/v1/item/{itemId}
```

**Returns:** Full item with `shipToLocations`

**Decision:** Apply shipping filter logic

---

### Optimization Strategy

#### Problem: N+1 API Calls

- Search returns 50 items
- Need to call details for each item
- 50 additional API calls
- High latency (~2-3 seconds each)

#### Solution: Parallel Batch Processing

```javascript
// Get all item IDs from search
const itemIds = searchResults.map(item => item.itemId);

// Fetch details in parallel (max 10 concurrent)
const detailsPromises = itemIds.map(itemId => 
  fetchItemDetails(itemId)
    .catch(err => {
      logger.warn(`Failed to fetch ${itemId}: ${err.message}`);
      return null; // Discard on error
    })
);

const itemDetails = await Promise.all(detailsPromises);

// Filter: only items that ship to Israel
const shippableItems = itemDetails.filter(item => 
  item !== null && shipsToIsrael(item)
);
```

**Benefits:**
- Parallel execution reduces total latency
- Graceful error handling per item
- Continue if individual items fail

---

### Rate Limiting & Circuit Breaker

**eBay API Limits:**
- 5,000 calls/day (standard)
- 10,000 calls/day (advanced)

**Strategy:**
- Use existing `withCircuitBreaker` utility
- Cache OAuth token (already implemented)
- Implement exponential backoff on 429 errors
- Log rate limit warnings

---

## 🧩 Integration with Existing Utilities

### 1. Translation (`src/utils/translation.js`)

**Already implemented** - reuse without changes

```javascript
import { translateToHebrew } from '../utils/translation.js';

const titleHebrew = await translateToHebrew(item.title);
```

---

### 2. Currency Conversion (`src/utils/currency.js`)

**Already implemented** - reuse without changes

```javascript
import { convertUSDtoILS } from '../utils/currency.js';

const priceILS = convertUSDtoILS(item.price.value);
```

---

### 3. Product Normalization (`src/utils/normalizeProduct.js`)

**New function needed:** `normalizeEbayProduct`

```javascript
export function normalizeEbayProduct(item, options = {}) {
  return {
    url: item.itemWebUrl,
    title: item.title,
    titleHebrew: options.titleHebrew,
    image: item.image?.imageUrl,
    price: item.price?.value,
    currency: item.price?.currency,
    priceILS: options.priceILS,
    id: item.itemId,
    source: 'ebay',
    deliveryCountry: 'IL',
    condition: item.condition,
    seller: item.seller?.username,
    shipsToIsrael: true, // Guaranteed by filter
    shippingStatus: 'Confirmed shipping to Israel',
    shippingDetails: options.shippingDetails,
  };
}
```

---

### 4. Telemetry (`src/utils/telemetry.js`)

**Add eBay-specific fields:**

```javascript
{
  service: 'ebay_official_api',
  phase: 4,
  itemsFetched: 50,
  itemsWithShippingInfo: 45,
  itemsShippingToIsrael: 12,
  itemsDiscarded: 38,
  filterEfficiency: '24%', // 12/50
  avgItemDetailLatency: 850, // ms
}
```

---

## 📊 Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────┐
│ MarketplacesController                                      │
│ - Receives user search request                             │
│ - Builds cleanSearch                                        │
└──────────────────┬──────────────────────────────────────────┘
                   │
                   v
┌─────────────────────────────────────────────────────────────┐
│ MarketplacesManager                                         │
│ - Calls EbayService.search(cleanSearch)                    │
└──────────────────┬──────────────────────────────────────────┘
                   │
                   v
┌─────────────────────────────────────────────────────────────┐
│ EbayService (Enhanced)                                      │
│                                                             │
│ 1. OAuth Token (cached)                                    │
│ 2. Search API → Get itemIds (50 items)                     │
│ 3. Details API → Fetch each item in parallel (50 calls)    │
│ 4. Filter → Apply shipping rules                           │
│    ├─ shipsToIsrael(item) → true/false                     │
│    ├─ Discard items returning false                        │
│    └─ Keep only confirmed shippable items (e.g., 12)       │
│ 5. Normalize → For each kept item:                         │
│    ├─ translateToHebrew(title)                             │
│    ├─ convertUSDtoILS(price)                               │
│    └─ normalizeEbayProduct(item, {titleHebrew, priceILS})  │
│ 6. Return → {items: [...12 items], telemetry}              │
└──────────────────┬──────────────────────────────────────────┘
                   │
                   v
┌─────────────────────────────────────────────────────────────┐
│ Response to Frontend                                        │
│ {                                                           │
│   "results": {                                              │
│     "amazon": [...10 items],                                │
│     "ebay": [...12 items]  ← All ship to Israel           │
│   },                                                        │
│   "telemetry": {...}                                        │
│ }                                                           │
└─────────────────────────────────────────────────────────────┘
```

---

## 🧪 Test Cases

### Test 1: Explicit Israel Inclusion

**Input:**
```json
{
  "shipToLocations": {
    "regionIncluded": [
      {"regionName": "Israel", "regionType": "COUNTRY"}
    ]
  }
}
```

**Expected:** ✅ INCLUDE

---

### Test 2: Worldwide (No Exclusions)

**Input:**
```json
{
  "shipToLocations": {
    "regionIncluded": [
      {"regionName": "Worldwide", "regionType": "WORLDWIDE"}
    ],
    "regionExcluded": []
  }
}
```

**Expected:** ✅ INCLUDE

---

### Test 3: Worldwide but Israel Excluded

**Input:**
```json
{
  "shipToLocations": {
    "regionIncluded": [
      {"regionName": "Worldwide", "regionType": "WORLDWIDE"}
    ],
    "regionExcluded": [
      {"regionName": "Israel", "regionType": "COUNTRY"}
    ]
  }
}
```

**Expected:** ❌ DISCARD (exclusion overrides)

---

### Test 4: Middle East Region

**Input:**
```json
{
  "shipToLocations": {
    "regionIncluded": [
      {"regionName": "Middle East", "regionType": "WORLD_REGION"}
    ],
    "regionExcluded": []
  }
}
```

**Expected:** ✅ INCLUDE

---

### Test 5: US Only

**Input:**
```json
{
  "shipToLocations": {
    "regionIncluded": [
      {"regionName": "United States", "regionType": "COUNTRY"}
    ]
  }
}
```

**Expected:** ❌ DISCARD

---

### Test 6: No Shipping Info

**Input:**
```json
{
  "shipToLocations": null
}
```

**Expected:** ❌ DISCARD

---

### Test 7: Empty Regions

**Input:**
```json
{
  "shipToLocations": {
    "regionIncluded": [],
    "regionExcluded": []
  }
}
```

**Expected:** ❌ DISCARD

---

## 🔒 Error Handling

### Item Details API Failures

**Scenario:** Individual item details fetch fails (timeout, 404, etc.)

**Strategy:**
```javascript
const itemDetail = await fetchItemDetails(itemId)
  .catch(err => {
    logger.warn({
      service: 'ebay',
      itemId,
      error: err.message,
    }, 'item-details-fetch-failed');
    return null; // Discard this item
  });
```

**Result:** Continue with other items, log failure

---

### All Items Filtered Out

**Scenario:** 50 items fetched, 0 ship to Israel

**Strategy:**
```javascript
if (shippableItems.length === 0) {
  logger.info({
    service: 'ebay',
    itemsFetched: searchResults.length,
    itemsDiscarded: searchResults.length,
    reason: 'no_items_ship_to_israel',
  }, 'ebay:all-items-filtered');
  
  return {
    status: 200,
    items: [],
    telemetry: {
      ...telemetry,
      filterReason: 'no_shipping_to_israel',
    },
  };
}
```

**Result:** Return empty array with clear telemetry

---

### Rate Limit Exceeded (429)

**Strategy:**
```javascript
if (response.status === 429) {
  const retryAfter = response.headers.get('retry-after') || 60;
  
  logger.warn({
    service: 'ebay',
    retryAfter,
  }, 'rate-limit-exceeded');
  
  throw new AppError(
    'SERVICE_UNAVAILABLE',
    503,
    `eBay rate limit exceeded. Retry after ${retryAfter}s`,
    { retryAfter }
  );
}
```

---

## 📈 Performance Considerations

### Expected Latency

| Phase | Time | Notes |
|-------|------|-------|
| OAuth token (cached) | ~50ms | First call only |
| Search API | ~800ms | Get 50 itemIds |
| Details API (parallel) | ~2-3s | 50 calls, max 10 concurrent |
| Translation (parallel) | ~500ms | 12 items (after filter) |
| Currency conversion | ~1ms | Synchronous |
| **Total** | **~3.5-4.5s** | End-to-end |

### Optimization Opportunities

1. **Reduce Search Results:** Fetch 30 instead of 50 items
2. **Increase Concurrency:** 20 concurrent details calls (if rate limit allows)
3. **Cache Item Details:** 5-minute cache for repeated searches
4. **Lazy Translation:** Translate on frontend if Hebrew not needed

---

## 🚀 Rollout Plan

### Phase 1: Design Review (Current)

- ✅ Document strategy
- ✅ Review with team
- ✅ Confirm approach

### Phase 2: Implementation

1. Add `shipsToIsrael()` function to `EbayService.official.js`
2. Add `fetchItemDetails()` function
3. Update `search()` to call details API
4. Implement parallel batch processing
5. Add shipping filter before normalization

### Phase 3: Testing

1. Unit tests for shipping decision logic
2. Integration tests with real eBay API
3. Compare filtered vs. unfiltered result counts
4. Validate Hebrew translation and ILS pricing

### Phase 4: Monitoring

1. Track filter efficiency (% items kept)
2. Monitor latency impact
3. Watch for rate limit issues
4. Collect user feedback

---

## 🎯 Success Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| Filter Accuracy | 100% | Manual verification of 50 items |
| False Negatives | <5% | Items excluded but do ship to IL |
| False Positives | 0% | Items included but don't ship to IL |
| Avg Latency | <5s | End-to-end API response time |
| Translation Success | >95% | Hebrew titles present |
| Currency Conversion | 100% | ILS prices accurate |
| User Satisfaction | >90% | Items are shippable |

---

## 🔄 Alternative Approaches Considered

### Option 1: Use Search API Only (Rejected)

**Pros:** Single API call, faster  
**Cons:** Unreliable shipping data, many false positives  
**Decision:** ❌ Rejected - accuracy is priority

### Option 2: Client-Side Filtering (Rejected)

**Pros:** Lower backend latency  
**Cons:** Users see irrelevant items, bad UX  
**Decision:** ❌ Rejected - filter before showing results

### Option 3: eBay Fulfillment API (Considered)

**Pros:** More shipping details  
**Cons:** Requires additional authentication, seller-specific  
**Decision:** ⏸️ Future consideration if Browse API insufficient

---

## 📚 References

- [eBay Buy Browse API Documentation](https://developer.ebay.com/api-docs/buy/browse/overview.html)
- [eBay OAuth 2.0 Guide](https://developer.ebay.com/api-docs/static/oauth-authorization-code-grant.html)
- [eBay Shipping & Fulfillment](https://developer.ebay.com/api-docs/buy/browse/resources/item/methods/getItem)
- [CarPartsSearcher Backend Architecture](../../tools/BackendArchitecture.md)

---

## 🤝 Integration Checklist

- [x] Design document complete
- [ ] Code backup branch created
- [ ] `shipsToIsrael()` function implemented
- [ ] `fetchItemDetails()` function added
- [ ] Parallel batch processing added
- [ ] Filter logic integrated into `search()`
- [ ] Hebrew translation confirmed
- [ ] ILS pricing confirmed
- [ ] Telemetry enhanced
- [ ] Unit tests written
- [ ] Integration tests passed
- [ ] Documentation updated
- [ ] Committed to main

---

**Status:** 📝 **DESIGN COMPLETE - AWAITING REVIEW**  
**Next Step:** Review design → Create backup → Implement code  
**Owner:** Backend Team  
**Reviewer:** Project Lead

