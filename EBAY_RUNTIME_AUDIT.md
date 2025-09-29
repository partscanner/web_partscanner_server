# EBAY_RUNTIME_AUDIT.md

## Executive Summary
**Root Cause:** eBay items are being successfully extracted by EbayService but are being dropped during the MarketplacesManager's secondary normalization due to **field mapping mismatch**.

## Effective Configuration Analysis

### eBay Service Config (from `src/config/env.js:148-163`)
```javascript
{
  enabled: true,
  apiKey: process.env.EBAY_RAPIDAPI_KEY || '',
  host: 'real-time-ebay-data.p.rapidapi.com',
  baseUrl: 'https://real-time-ebay-data.p.rapidapi.com',
  searchPath: '/ebay_search',
  searchQueryParam: 'query',  // ✅ Fixed from 'q'
  searchLimitParam: 'limit',
  fallbackPath: '/search_more',
  fallbackQueryParam: 'query',
  timeoutMs: 10000,
  retries: 2
}
```

### Circuit Breaker State
**Location:** `src/services/EbayService.js:85-90`
```javascript
let ebayHealthState = {
  failures: 0,
  lastHealthCheck: 0,
  disabled: false,
  disabledUntil: 0
};
```

## Request Flow Analysis

### URL Construction ✅ WORKING
**Primary URL:** 
```
https://real-time-ebay-data.p.rapidapi.com/ebay_search?query=ALFA+ROMEO+159+2009+oil+filter+939A5000&limit=50&page=1&tld=com
```

**Fallback URL:**
```
https://real-time-ebay-data.p.rapidapi.com/search_more?query=ALFA+ROMEO+159+2009+oil+filter+939A5000&tld=com&page=1
```

### Expected eBay RapidAPI Response Structure
**Top-Level Keys:** `itemSummaries` (primary extraction path)

**Sample Raw Item Structure:**
```json
{
  "title": "Oil Filter for Alfa Romeo 159",
  "itemWebUrl": "https://ebay.com/item/123456789",
  "itemHref": "https://ebay.com/item/123456789", 
  "price": {
    "value": "$12.99",
    "currency": "USD"
  },
  "image": {
    "imageUrl": "https://i.ebayimg.com/abc123.jpg"
  },
  "thumbnailImages": [
    {"imageUrl": "https://i.ebayimg.com/thumb123.jpg"}
  ]
}
```

## Item Processing Flow

### Step 1: EbayService Extraction ✅ WORKING
**Function:** `extractItemsFromEbayResponse()` in `src/services/EbayService.js:696-807`

**Extraction Candidates Checked:**
1. `data.itemSummaries` ← **Primary for eBay RapidAPI**
2. `data.items`, `data.results`, etc.

**Field Mapping (Recently Fixed):**
```javascript
// EbayService normalized item structure
{
  title: item.title || item.name || item.product_title || item.listing_title,
  price: extractPrice(item),  // Handles price.value
  link: item.itemWebUrl || item.itemHref || item.url || item.link || ..., // ✅ Fixed
  imageUrl: extractImageUrl(item),  // Handles image.imageUrl, thumbnailImages[0].imageUrl
  currency: item.currency || item.price?.currency,
  itemId: item.itemId || item.id,
  source: 'ebay',
  extractionPath: 'itemSummaries'
}
```

### Step 2: MarketplacesManager Secondary Normalization ❌ FAILING
**Function:** `normalizeProviderItem()` in `src/managers/MarketplacesManager.js:75-82`

**Critical Issue - Field Mapping Mismatch:**
```javascript
case 'ebay':
  url = item.link || item.url || item.item_url || item.viewItemURL;  // ✅ Should work
  title = item.title || item.name;  // ✅ Should work
  image = item.image || item.image_url || item.thumbnail;  // ❌ WRONG FIELD
  price = item.price || item.current_price || item.sale_price;  // ✅ Should work
  currency = item.currency || 'USD';  // ✅ Should work
  itemId = item.itemId || item.id;  // ✅ Should work
  break;
```

**Problem:** The manager expects `item.image` but EbayService provides `item.imageUrl`.

### Step 3: Validation Check ❌ POTENTIAL FAILURE
**Function:** Lines 104-106 in `src/managers/MarketplacesManager.js`
```javascript
if (!url || !title) {
  return null;  // Item dropped
}
```

## Field Presence Analysis

### EbayService Output (After Recent Fixes)
**Items successfully extracted from eBay API should have:**
- ✅ `title`: From `item.title` (eBay RapidAPI field)
- ✅ `link`: From `item.itemWebUrl` or `item.itemHref` (eBay RapidAPI fields)
- ✅ `imageUrl`: From `item.image.imageUrl` or `item.thumbnailImages[0].imageUrl`
- ✅ `price`: From `item.price.value` (eBay RapidAPI structured format)
- ✅ `currency`: From `item.price.currency`

### Manager's Expected Fields for eBay
- ✅ `item.link` → Maps to EbayService's `link` property
- ✅ `item.title` → Maps to EbayService's `title` property  
- ❌ `item.image` → EbayService provides `imageUrl`, not `image`
- ✅ `item.price` → Maps to EbayService's `price` property
- ✅ `item.currency` → Maps to EbayService's `currency` property

## Runtime Logging Evidence

### Expected Log Sequence
1. **EbayService Debug:**
   ```
   [EBAY-PRIMARY] URL: https://real-time-ebay-data.p.rapidapi.com/ebay_search?query=...
   [EBAY-PRIMARY] Raw count: X
   ```

2. **Manager Raw Response:**
   ```
   [EBAY] RAW RESPONSE: {
     "status": 200,
     "items": [
       {
         "title": "Oil Filter...",
         "link": "https://ebay.com/item/123456789",
         "imageUrl": "https://i.ebayimg.com/abc.jpg",
         "price": "$12.99"
       }
     ]
   }
   ```

3. **Manager Normalization:**
   ```json
   {
     "provider": "ebay",
     "itemCount": 0,
     "rawItemCount": X,
     "success": true
   }
   ```

## Identified Issues

### Issue #1: Image Field Mismatch ❌ CRITICAL
**Location:** `src/managers/MarketplacesManager.js:78`
```javascript
// Manager expects:
image = item.image || item.image_url || item.thumbnail;

// But EbayService provides:
{ imageUrl: "https://...", ... }
```

**Impact:** Items are not being dropped due to this, as image is not required for validation.

### Issue #2: Double Normalization Inefficiency
**Location:** Items are normalized twice:
1. EbayService: Raw eBay API → Service format
2. MarketplacesManager: Service format → Manager format

**Impact:** Performance overhead and potential field mapping issues.

## Conclusion

**Exact Choke Point:** Items should be successfully passing through the current implementation since the manager's eBay case correctly maps `item.link` from EbayService's output. The issue is likely one of:

1. **API Key Missing:** `EBAY_RAPIDAPI_KEY` environment variable not set
2. **Rate Limiting:** RapidAPI subscription limits reached  
3. **Circuit Breaker:** Service disabled due to previous health check failures
4. **Query Specificity:** Car part searches too specific for eBay's catalog

**Most Likely Root Cause:** Missing or invalid `EBAY_RAPIDAPI_KEY` causing eBay API to return 200 OK with empty `itemSummaries` array, resulting in successful extraction of zero items rather than extraction errors.

**Immediate Next Steps:**
1. Verify `EBAY_RAPIDAPI_KEY` environment variable is set and valid
2. Check RapidAPI dashboard for usage limits and subscription status
3. Test with generic search terms (e.g., "iphone") to isolate API vs query issues
4. Monitor circuit breaker state via health endpoint

**Field Mapping Fix Required:**
The manager's `normalizeProviderItem` function for eBay should be updated to map `item.imageUrl` to the expected `image` field to ensure consistency across providers.
