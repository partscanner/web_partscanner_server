# API Integration Plan - Amazon & eBay Localization for Israel

**Date:** 2025-01-09  
**Project:** Amazon Proxy Server - Marketplace Integration Update  
**Goal:** Enable localized results for Israel (IL) with ILS pricing and automatic Hebrew translations  
**Status:** Planning Phase

---

## Executive Summary

This document outlines the plan to migrate from current RapidAPI-based marketplace integrations (Amazon Real-Time Data, eBay Real-Time Data) to official marketplace APIs that support Israel localization. The migration will enable:

1. **Delivery to Israel:** `deliveryCountry:IL` filtering
2. **ILS Currency:** Prices in Israeli Shekels instead of USD
3. **Hebrew Translations:** Automatic translation of product titles to Hebrew
4. **Better Reliability:** Official APIs with more stable pricing and rate limits

---

## Current Architecture

### 1. Amazon Service (`src/services/AmazonService.js`)

**Provider:** RapidAPI - Real-Time Amazon Data  
**Endpoint:** `https://real-time-amazon-data.p.rapidapi.com/search`

#### Current Implementation

**Request Structure:**
```javascript
GET /search?query={cleanSearch}&page={page}&country={country}&sort_by=RELEVANCE&product_condition=ALL
Headers:
  x-rapidapi-key: {MARKET_AMAZON_API_KEY}
  x-rapidapi-host: real-time-amazon-data.p.rapidapi.com
  Accept: application/json
  Accept-Language: en-US,en;q=0.9
```

**Parameters:**
- `query` (string, required): Search query (English only, ASCII normalized)
- `page` (number, default: 1): Page number (1-5 limit)
- `country` (string, default: 'US'): Country code (US, UK, CA, DE, etc.)
- `sort_by` (string, default: 'RELEVANCE'): Sort order
- `product_condition` (string, default: 'ALL'): Product condition filter

**Response Structure:**
```javascript
{
  "data": {
    "products": [
      {
        "asin": "B08N5WRWNW",
        "product_title": "Samsung Galaxy S21 5G",
        "product_price": "699.99",
        "currency": "USD",
        "product_url": "https://amazon.com/dp/B08N5WRWNW",
        "product_photo": "https://m.media-amazon.com/...",
        "product_num_ratings": 1234,
        "product_star_rating": "4.5",
        "is_prime": true,
        ...
      }
    ]
  }
}
```

**Alternative Response Paths:**
- Root array: `Array<Product>`
- `data[]`: Array of products
- `products[]`: Array of products
- `results[]`: Array of products

**Current Limitations:**
1. ✅ Supports multiple countries (`country` parameter)
2. ❌ No delivery country filtering (`deliveryCountry:IL`)
3. ❌ Limited currency conversion (returns seller's currency, not ILS)
4. ❌ No Hebrew language support
5. ❌ RapidAPI subscription required (~$30-100/month)
6. ❌ Non-ASCII characters stripped before search (Hebrew queries removed)

**Data Flow:**
1. **Controller** (`MarketplacesController.js`):
   - Receives: `{maker, model, year, subModel?, engine, userQuery}`
   - Detects language: `isEnglish(userQuery)`
   - Translates if needed: `GoogleTranslatorService.translateToEnglish()` or `partsDictionary`
   - Builds `cleanSearch`: `buildCleanSearch({maker, model, year, subModel, userQuery, engine})`
   - Calls: `aggregateMarketplaces({cleanSearch, country, page})`

2. **Manager** (`MarketplacesManager.js`):
   - Receives: `{cleanSearch, country?, page?}`
   - Calls: `AmazonService.search({cleanSearch, country: 'US', page: 1})`
   - Returns raw items from Amazon

3. **Service** (`AmazonService.js`):
   - Normalizes `cleanSearch` (ASCII-only, space-collapsed)
   - Builds query params: `query={cleanSearch}&page={page}&country={country}`
   - Makes HTTP request to RapidAPI
   - Extracts items from response (handles multiple formats)
   - Deduplicates by URL/ASIN/title+price
   - Returns: `{status, raw, items[], telemetry}`

4. **Normalization** (`MarketplacesManager.normalizeProviderItem()`):
   - Maps provider-specific fields to standard format:
     ```javascript
     {
       url: item.product_url || item.url || item.link,
       title: item.product_title || item.title || item.name,
       image: item.product_photo || item.image || item.image_url,
       price: item.product_price || item.price,
       currency: item.currency || 'USD',
       id: item.asin || item.id,
       source: 'amazon'
     }
     ```

**Error Handling:**
- 403 Forbidden → Subscription/key issue
- 404 Not Found → Wrong search path
- 5xx → Upstream error (circuit breaker opens)
- Timeout → 10s default, maps to 503
- Circuit breaker: Opens after repeated failures

---

### 2. eBay Service (`src/services/EbayService.js`)

**Provider:** RapidAPI - Real-Time eBay Data  
**Endpoint:** `https://real-time-ebay-data.p.rapidapi.com/ebay_search`

#### Current Implementation

**Request Structure:**
```javascript
GET /ebay_search?q={cleanSearch}&limit=50&page={page}&tld=com
Headers:
  x-rapidapi-key: {EBAY_RAPIDAPI_KEY}
  x-rapidapi-host: real-time-ebay-data.p.rapidapi.com
  Accept: application/json
  Accept-Language: en-US,en;q=0.9
  Accept-Encoding: identity
  User-Agent: curl/8.4.0
```

**Parameters:**
- `q` (string, required): Search query
- `limit` (number, default: 50): Results limit
- `page` (number, default: 1): Page number
- `tld` (string, default: 'com'): eBay TLD (.com, .co.uk, .de, etc.)

**Response Structure:**
```javascript
{
  "itemSummaries": [
    {
      "itemId": "1234567890",
      "title": "Samsung Galaxy S21 5G Smartphone",
      "price": {
        "value": "699.99",
        "currency": "USD"
      },
      "itemWebUrl": "https://www.ebay.com/itm/1234567890",
      "image": {
        "imageUrl": "https://i.ebayimg.com/..."
      },
      "condition": "Brand New",
      "seller": {
        "username": "seller123"
      }
    }
  ]
}
```

**Current Limitations:**
1. ❌ No delivery country filtering
2. ❌ No ILS currency support (TLD=.com returns USD)
3. ❌ No Hebrew language support
4. ❌ RapidAPI subscription required
5. ⚠️ Rate limiting: 750ms gap between requests, max 1 concurrent
6. ⚠️ Circuit breaker: Disables service for 5 minutes after 3 failures
7. ⚠️ Health checks disabled by default to avoid 429 errors

**Data Flow:**
1. **Controller**: Same as Amazon (builds `cleanSearch`)
2. **Manager**: Calls `EbayService.search({cleanSearch, country: 'US', page: 1})`
3. **Service**:
   - Queues request (soft rate limiter: 750ms gap, concurrency=1)
   - Normalizes `cleanSearch` (trim, space-collapse only)
   - Builds query: `q={cleanSearch}&limit=50&page={page}&tld=com`
   - Makes HTTP request (responseType: 'text', manual JSON parse)
   - Extracts items from `itemSummaries` array
   - Returns: `{status, raw, items[], telemetry}`

4. **Normalization**:
   ```javascript
   {
     url: item.itemWebUrl || item.itemHref,
     title: item.title || 'No title',
     image: item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl,
     price: item.price?.value ? String(item.price.value) : null,
     currency: item.price?.currency || null,
     id: item.itemId || item.legacyItemId,
     source: 'ebay'
   }
   ```

---

## Proposed Migration

### Target APIs

#### 1. Amazon → Rainforest API (via RapidAPI)

**Why Rainforest API:**
- Official Amazon Product Advertising API alternative
- Supports international marketplaces (amazon.co.il not available, but amazon.com/amazon.co.uk work)
- Better structured responses
- More reliable than current Real-Time Amazon Data

**Endpoint:** `https://rainforest-api.p.rapidapi.com/search`  
**Documentation:** https://www.rainforestapi.com/docs/product-data-api/overview

**New Request Structure:**
```javascript
GET /search?query={cleanSearch}&amazon_domain=amazon.com&language=en_US&page={page}
Headers:
  x-rapidapi-key: {RAINFOREST_API_KEY}
  x-rapidapi-host: rainforest-api.p.rapidapi.com
```

**Key Parameters:**
- `query` (string, required): Search query
- `amazon_domain` (string): `amazon.com`, `amazon.co.uk`, `amazon.de`, etc.
- `language` (string): `en_US`, `he_IL`, etc.
- `page` (number): Page number
- `country` (string): Delivery country filter (e.g., `IL` for Israel)

**⚠️ Note:** Amazon does NOT have an `amazon.co.il` domain. For Israel localization:
- Use `amazon.com` with `country=IL` parameter (if supported)
- Or use `amazon.co.uk` (closer to Israel than US)
- **Currency limitation:** Amazon prices are in seller's currency, not ILS
- **Workaround:** Use external currency conversion API (e.g., exchangerate-api.com)

**Response Structure:**
```javascript
{
  "request_info": {
    "success": true,
    "credits_used": 1
  },
  "search_results": [
    {
      "asin": "B08N5WRWNW",
      "title": "Samsung Galaxy S21 5G",
      "link": "https://amazon.com/dp/B08N5WRWNW",
      "image": "https://m.media-amazon.com/...",
      "price": {
        "value": 699.99,
        "currency": "USD",
        "raw": "$699.99"
      },
      "rating": 4.5,
      "ratings_total": 1234,
      "is_prime": true
    }
  ],
  "pagination": {
    "current_page": 1,
    "total_pages": 10
  }
}
```

---

#### 2. eBay → Official eBay Buy Browse API

**Why Official eBay API:**
- Official API with better support
- Supports `deliveryCountry` filtering
- Supports multiple marketplaces (ebay.com, ebay.co.uk, etc.)
- ILS pricing via eBay Motors Israel marketplace

**Endpoint:** `https://api.ebay.com/buy/browse/v1/item_summary/search`  
**Documentation:** https://developer.ebay.com/api-docs/buy/browse/overview.html

**Authentication:**
- **OAuth 2.0 Client Credentials** (Application token)
- Token endpoint: `https://api.ebay.com/identity/v1/oauth2/token`
- Scope: `https://api.ebay.com/oauth/api_scope/buy.item.browse`

**New Request Structure:**
```javascript
GET /buy/browse/v1/item_summary/search?q={cleanSearch}&limit=50&deliveryCountry=IL&filter=buyingOptions:{FIXED_PRICE|AUCTION}
Headers:
  Authorization: Bearer {access_token}
  X-EBAY-C-MARKETPLACE-ID: EBAY_US (or EBAY_GB for Israel)
  Accept-Language: he-IL (for Hebrew responses)
```

**Key Parameters:**
- `q` (string, required): Search query
- `limit` (number, max: 200): Results per page
- `deliveryCountry` (string): ISO 3166-1 alpha-2 country code (e.g., `IL`)
- `filter` (string): Filters (e.g., `buyingOptions:{FIXED_PRICE}`)
- `X-EBAY-C-MARKETPLACE-ID` (header): Target marketplace (`EBAY_US`, `EBAY_GB`, `EBAY_DE`, etc.)
- `Accept-Language` (header): Response language (`he-IL` for Hebrew)

**Response Structure:**
```javascript
{
  "total": 1234,
  "limit": 50,
  "offset": 0,
  "itemSummaries": [
    {
      "itemId": "v1|1234567890|0",
      "title": "Samsung Galaxy S21 5G Smartphone",
      "price": {
        "value": "2500.00",
        "currency": "ILS"
      },
      "itemWebUrl": "https://www.ebay.com/itm/1234567890",
      "image": {
        "imageUrl": "https://i.ebayimg.com/..."
      },
      "condition": "New",
      "seller": {
        "username": "seller123",
        "feedbackPercentage": "99.5"
      },
      "shippingOptions": [
        {
          "shippingCost": {
            "value": "50.00",
            "currency": "ILS"
          },
          "deliveryDate": "2025-01-15"
        }
      ]
    }
  ]
}
```

---

## Implementation Steps

### Phase 1: Setup & Authentication

#### Amazon (Rainforest API)

1. **Subscribe to Rainforest API** on RapidAPI
   - Pricing: ~$50-200/month depending on volume
   - API Key: Store in `RAINFOREST_API_KEY` env var

2. **Update Environment Configuration** (`src/config/env.js`):
   ```javascript
   amazon: {
     enabled: bool(process.env.MARKET_AMAZON_ENABLED, true),
     apiKey: optional(process.env.RAINFOREST_API_KEY, ''),
     host: 'rainforest-api.p.rapidapi.com',
     baseUrl: 'https://rainforest-api.p.rapidapi.com',
     searchPath: '/search',
     // New parameters
     amazonDomain: optional(process.env.AMAZON_DOMAIN, 'amazon.com'),
     language: optional(process.env.AMAZON_LANGUAGE, 'en_US'),
     deliveryCountry: optional(process.env.AMAZON_DELIVERY_COUNTRY, ''), // Empty = no filter
   }
   ```

#### eBay (Official API)

1. **Register eBay Developer Account**
   - Create app at: https://developer.ebay.com/my/keys
   - Get App ID (Client ID) and Cert ID (Client Secret)
   - Store in env: `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`

2. **Implement OAuth Token Management** (`src/services/EbayOAuthService.js` - NEW):
   ```javascript
   /**
    * Manage eBay OAuth 2.0 authentication
    * - Get application token (Client Credentials flow)
    * - Cache token until expiration
    * - Refresh automatically
    */
   export async function getApplicationToken() {
     // Check cached token
     if (cachedToken && cachedToken.expiresAt > Date.now()) {
       return cachedToken.accessToken;
     }

     // Request new token
     const response = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
       method: 'POST',
       headers: {
         'Content-Type': 'application/x-www-form-urlencoded',
         'Authorization': `Basic ${btoa(`${EBAY_CLIENT_ID}:${EBAY_CLIENT_SECRET}`)}`
       },
       body: 'grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope/buy.item.browse'
     });

     const data = await response.json();
     cachedToken = {
       accessToken: data.access_token,
       expiresAt: Date.now() + (data.expires_in * 1000) - 60000 // 1 minute buffer
     };

     return cachedToken.accessToken;
   }
   ```

3. **Update Environment Configuration**:
   ```javascript
   ebay: {
     enabled: bool(process.env.MARKET_EBAY_ENABLED, true),
     clientId: must('EBAY_CLIENT_ID'),
     clientSecret: must('EBAY_CLIENT_SECRET'),
     baseUrl: 'https://api.ebay.com',
     searchPath: '/buy/browse/v1/item_summary/search',
     marketplaceId: optional(process.env.EBAY_MARKETPLACE_ID, 'EBAY_US'),
     deliveryCountry: optional(process.env.EBAY_DELIVERY_COUNTRY, 'IL'),
     language: optional(process.env.EBAY_LANGUAGE, 'he-IL'),
   }
   ```

---

### Phase 2: Update Services

#### Amazon Service Updates (`src/services/AmazonService.js`)

**Changes:**

1. **Update HTTP client configuration**:
   ```javascript
   const baseClient = createHttpClient({
     timeoutMs: amazon.timeoutMs,
     baseURL: amazon.baseUrl, // https://rainforest-api.p.rapidapi.com
     headers: {
       'x-rapidapi-key': amazon.apiKey,
       'x-rapidapi-host': amazon.host, // rainforest-api.p.rapidapi.com
       Accept: 'application/json',
     },
   });
   ```

2. **Update `search()` function parameters**:
   ```javascript
   async function search({ cleanSearch, oemNumbers, country = 'IL', page = 1, correlationId }) {
     // Build new query parameters
     const queryParams = new URLSearchParams();
     queryParams.set('query', cleanSearch);
     queryParams.set('amazon_domain', amazon.amazonDomain); // amazon.com
     queryParams.set('language', amazon.language); // en_US or he_IL
     queryParams.set('page', String(page));
     
     // Add delivery country filter if configured
     if (amazon.deliveryCountry) {
       queryParams.set('country', amazon.deliveryCountry); // IL
     }

     const url = `${amazon.searchPath}?${queryParams.toString()}`;
     const response = await httpClient.get(url);
     const rawData = await parseResponse(response);

     // Extract items from new response format
     const items = rawData.search_results || [];
     
     // ... rest remains similar
   }
   ```

3. **Update item extraction logic**:
   ```javascript
   // Old: data.products[] or root array
   // New: search_results[]
   let items = [];
   if (rawData && Array.isArray(rawData.search_results)) {
     items = rawData.search_results;
   }
   ```

4. **Update normalization** (in `MarketplacesManager.normalizeProviderItem()`):
   ```javascript
   case 'amazon':
     url = item.link || item.url;
     title = item.title || item.name;
     image = item.image || item.image_url;
     price = item.price?.value || item.price; // Handle nested price object
     currency = item.price?.currency || 'USD';
     itemId = item.asin || item.id;
     break;
   ```

---

#### eBay Service Updates (`src/services/EbayService.js`)

**Changes:**

1. **Remove RapidAPI headers, add OAuth**:
   ```javascript
   import { getApplicationToken } from './EbayOAuthService.js';

   async function performEbaySearch(params) {
     const { cleanSearch, country, page, startTime, limit } = params;

     // Get OAuth token
     const accessToken = await getApplicationToken();

     // Build query params
     const queryParams = new URLSearchParams();
     queryParams.set('q', cleanSearch);
     queryParams.set('limit', String(limit ?? 50));
     queryParams.set('offset', String((page - 1) * (limit ?? 50))); // eBay uses offset, not page
     
     // Add delivery country filter
     if (ebay.deliveryCountry) {
       queryParams.set('deliveryCountry', ebay.deliveryCountry); // IL
     }

     const url = `${ebay.searchPath}?${queryParams.toString()}`;

     // Make request with OAuth token
     const response = await httpClient.get(url, {
       headers: {
         'Authorization': `Bearer ${accessToken}`,
         'X-EBAY-C-MARKETPLACE-ID': ebay.marketplaceId, // EBAY_US or EBAY_GB
         'Accept-Language': ebay.language, // he-IL for Hebrew
         'Accept': 'application/json',
       },
     });

     // ... rest similar
   }
   ```

2. **Update item extraction** (already uses `itemSummaries`, minimal changes):
   ```javascript
   // Response format is similar, but with more fields
   // itemSummaries[].price is now guaranteed to be { value, currency }
   ```

3. **Remove soft rate limiter** (official API has better rate limits):
   ```javascript
   // Remove: enqueue(), runJob(), sleep()
   // Official API: 5,000 calls/day, no per-second limit
   ```

4. **Update normalization**:
   ```javascript
   case 'ebay':
     url = item.itemWebUrl || item.url;
     title = item.title || 'No title';
     image = item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl;
     price = item.price?.value ? String(item.price.value) : null;
     currency = item.price?.currency || 'ILS'; // Now returns ILS
     id = item.itemId || item.legacyItemId;
     condition = item.condition || null; // NEW
     seller = item.seller?.username || null; // NEW
     break;
   ```

---

### Phase 3: Hebrew Translation Integration

**Goal:** Translate product titles to Hebrew automatically

**Implementation:**

1. **Create Translation Function** (`src/utils/productTranslator.js` - NEW):
   ```javascript
   import { translateToEnglish } from '../services/GoogleTranslatorService.js';

   /**
    * Translate product title from English to Hebrew
    * Uses Google Cloud Translation API (already integrated)
    * @param {string} englishTitle - Product title in English
    * @returns {Promise<string>} Translated Hebrew title
    */
   export async function translateProductTitleToHebrew(englishTitle) {
     if (!englishTitle || englishTitle.trim().length === 0) {
       return englishTitle;
     }

     try {
       // Use existing Google Translate service (Phase 12)
       // Note: Need to add translateToHebrew() function or reverse translateToEnglish()
       const hebrewTitle = await GoogleTranslatorService.translateToLanguage(
         englishTitle, 
         'he' // Target: Hebrew
       );
       
       return hebrewTitle;
     } catch (error) {
       logger.warn(
         {
           error: error.message,
           title: englishTitle.substring(0, 50),
         },
         'product-translator:translate-to-hebrew:failed'
       );
       
       // Fallback: Return original English title
       return englishTitle;
     }
   }
   ```

2. **Update GoogleTranslatorService** (`src/services/GoogleTranslatorService.js`):
   ```javascript
   /**
    * Translate text to any target language
    * @param {string} text - Text to translate
    * @param {string} targetLanguage - Target language code (e.g., 'he' for Hebrew)
    * @param {Object} options - Translation options
    * @returns {Promise<string>} Translated text
    */
   export async function translateToLanguage(text, targetLanguage, options = {}) {
     // Validation
     if (!text || typeof text !== 'string' || text.trim().length === 0) {
       throw new AppError('VALIDATION_ERROR', 400, 'Translation text cannot be empty', { text });
     }

     if (!isConfigured()) {
       throw new AppError(
         'SERVICE_UNAVAILABLE',
         503,
         'Translation service is not configured or enabled',
         {
           code: 'TRANSLATION_UNAVAILABLE',
           reason: 'Google Translate service is not configured',
           hint: 'Set GOOGLE_TRANSLATE_ENABLED=true and provide credentials',
         }
       );
     }

     try {
       // Call provider with custom target language
       const translatedText = await callGoogleTranslateProvider(text, {
         targetLanguage: targetLanguage,
       });

       return translatedText;
     } catch (error) {
       throw new AppError(
         'SERVICE_UNAVAILABLE',
         503,
         'Translation service failed',
         {
           code: 'TRANSLATION_FAILED',
           originalError: error.message,
         }
       );
     }
   }
   ```

3. **Add Translation to Normalization** (`MarketplacesManager.normalizeProviderItem()`):
   ```javascript
   async function normalizeProviderItemWithTranslation(item, source) {
     const normalized = normalizeProviderItem(item, source);
     
     if (!normalized) {
       return null;
     }

     // Add Hebrew translation if enabled
     if (config.features.enableHebrewTranslation) {
       try {
         normalized.titleHebrew = await translateProductTitleToHebrew(normalized.title);
       } catch (error) {
         // Non-blocking: Keep English title if translation fails
         normalized.titleHebrew = normalized.title;
         logger.warn(
           {
             error: error.message,
             source,
             title: normalized.title.substring(0, 50),
           },
           'marketplaces-manager:normalize:translation-failed'
         );
       }
     }

     return normalized;
   }
   ```

4. **Update Environment Configuration**:
   ```javascript
   features: {
     marketDebug: bool(process.env.MARKET_DEBUG, false),
     enableHebrewTranslation: bool(process.env.ENABLE_HEBREW_TRANSLATION, false),
     // ... rest
   }
   ```

---

### Phase 4: Currency Conversion (Optional)

**Problem:** Amazon prices are in seller's currency (USD, EUR, GBP), not ILS.

**Solution:** Integrate external currency conversion API.

**Recommended API:** ExchangeRate-API (free tier: 1,500 requests/month)  
**Endpoint:** `https://v6.exchangerate-api.com/v6/{API_KEY}/pair/{from}/{to}/{amount}`

**Implementation:**

1. **Create Currency Service** (`src/services/CurrencyConversionService.js` - NEW):
   ```javascript
   /**
    * Convert price from one currency to another
    * @param {number} amount - Amount to convert
    * @param {string} fromCurrency - Source currency (e.g., 'USD')
    * @param {string} toCurrency - Target currency (e.g., 'ILS')
    * @returns {Promise<{convertedAmount: number, rate: number, timestamp: string}>}
    */
   export async function convertCurrency(amount, fromCurrency, toCurrency = 'ILS') {
     // Check cache first (TTL: 1 hour)
     const cacheKey = `${fromCurrency}_${toCurrency}`;
     if (rateCache[cacheKey] && rateCache[cacheKey].expiresAt > Date.now()) {
       const rate = rateCache[cacheKey].rate;
       return {
         convertedAmount: amount * rate,
         rate: rate,
         timestamp: rateCache[cacheKey].timestamp,
       };
     }

     // Fetch latest rate
     const apiKey = process.env.EXCHANGERATE_API_KEY;
     const response = await fetch(
       `https://v6.exchangerate-api.com/v6/${apiKey}/pair/${fromCurrency}/${toCurrency}`
     );
     const data = await response.json();

     // Cache rate
     rateCache[cacheKey] = {
       rate: data.conversion_rate,
       expiresAt: Date.now() + 3600000, // 1 hour
       timestamp: new Date().toISOString(),
     };

     return {
       convertedAmount: amount * data.conversion_rate,
       rate: data.conversion_rate,
       timestamp: data.time_last_update_utc,
     };
   }
   ```

2. **Update Normalization** to include ILS price:
   ```javascript
   async function normalizeProviderItemWithCurrency(item, source) {
     const normalized = await normalizeProviderItemWithTranslation(item, source);

     // Add ILS price if not already in ILS
     if (normalized.price && normalized.currency !== 'ILS') {
       try {
         const priceNum = parseFloat(normalized.price);
         const converted = await convertCurrency(priceNum, normalized.currency, 'ILS');
         
         normalized.priceILS = converted.convertedAmount.toFixed(2);
         normalized.conversionRate = converted.rate;
         normalized.originalPrice = normalized.price;
         normalized.originalCurrency = normalized.currency;
       } catch (error) {
         logger.warn({ error: error.message }, 'currency-conversion:failed');
       }
     }

     return normalized;
   }
   ```

---

### Phase 5: Update Response DTOs

**Current Response Format** (from `MarketplacesManager.aggregateMarketplaces()`):
```javascript
{
  "results": {
    "amazon": [
      {
        "url": "https://amazon.com/dp/B08N5WRWNW",
        "title": "Samsung Galaxy S21 5G",
        "image": "https://m.media-amazon.com/...",
        "price": "699.99",
        "currency": "USD",
        "id": "B08N5WRWNW",
        "source": "amazon"
      }
    ],
    "ebay": [...]
  },
  "errors": {
    "madeinchina": "SERVICE_UNAVAILABLE: Circuit breaker open"
  },
  "cleanSearch": "KIA SPORTAGE 2017 brake pads G4FJ",
  "telemetry": {
    "languageDetected": "non-en",
    "translatedUsed": true,
    "cleanSearch": "KIA SPORTAGE 2017 brake pads G4FJ"
  }
}
```

**New Response Format** (with Hebrew translation and ILS pricing):
```javascript
{
  "results": {
    "amazon": [
      {
        "url": "https://amazon.com/dp/B08N5WRWNW",
        "title": "Samsung Galaxy S21 5G",
        "titleHebrew": "סמסונג גלקסי S21 5G",        // NEW
        "image": "https://m.media-amazon.com/...",
        "price": "699.99",
        "currency": "USD",
        "priceILS": "2450.00",                        // NEW
        "originalPrice": "699.99",                    // NEW
        "originalCurrency": "USD",                    // NEW
        "conversionRate": 3.50,                       // NEW (USD to ILS rate)
        "id": "B08N5WRWNW",
        "source": "amazon",
        "deliveryCountry": "IL"                       // NEW
      }
    ],
    "ebay": [
      {
        "url": "https://www.ebay.com/itm/1234567890",
        "title": "Samsung Galaxy S21 5G Smartphone",
        "titleHebrew": "סמסונג גלקסי S21 5G סמארטפון",  // NEW
        "image": "https://i.ebayimg.com/...",
        "price": "2500.00",
        "currency": "ILS",                            // Already ILS!
        "priceILS": "2500.00",                        // NEW (same as price)
        "id": "v1|1234567890|0",
        "source": "ebay",
        "condition": "New",                           // NEW
        "seller": "seller123",                        // NEW
        "deliveryCountry": "IL"                       // NEW
      }
    ]
  },
  "errors": {},
  "cleanSearch": "KIA SPORTAGE 2017 brake pads G4FJ",
  "telemetry": {
    "languageDetected": "he",                       // NEW (Hebrew detected)
    "translatedUsed": true,
    "cleanSearch": "KIA SPORTAGE 2017 brake pads G4FJ",
    "hebrewTranslationEnabled": true,               // NEW
    "currencyConversionEnabled": true               // NEW
  }
}
```

---

## DTO Field Mapping

### Amazon: Current → New (Rainforest API)

| Current Field (Real-Time Amazon Data) | New Field (Rainforest API) | Notes |
|---------------------------------------|----------------------------|-------|
| `asin` | `asin` | Same |
| `product_title` | `title` | Renamed |
| `product_url` | `link` | Renamed |
| `product_photo` | `image` | Renamed |
| `product_price` | `price.value` | Now nested object |
| `currency` | `price.currency` | Now nested |
| `product_num_ratings` | `ratings_total` | Renamed |
| `product_star_rating` | `rating` | Renamed |
| `is_prime` | `is_prime` | Same |
| ❌ | `price.raw` | **NEW** (formatted string) |

**Normalization Update:**
```javascript
case 'amazon':
  url = item.link || item.product_url; // Support both old and new
  title = item.title || item.product_title;
  image = item.image || item.product_photo;
  price = item.price?.value || item.product_price; // Handle nested price
  currency = item.price?.currency || item.currency || 'USD';
  itemId = item.asin || item.id;
  break;
```

---

### eBay: Current → New (Official Buy Browse API)

| Current Field (RapidAPI) | New Field (Official API) | Notes |
|--------------------------|--------------------------|-------|
| `itemId` | `itemId` | Same (but format changes: `v1\|123\|0`) |
| `title` | `title` | Same |
| `itemWebUrl` | `itemWebUrl` | Same |
| `image.imageUrl` | `image.imageUrl` | Same |
| `price.value` | `price.value` | Same |
| `price.currency` | `price.currency` | Same (now returns ILS) |
| `condition` | `condition` | Same |
| `seller.username` | `seller.username` | Same |
| ❌ | `shippingOptions[]` | **NEW** (shipping cost & date) |
| ❌ | `seller.feedbackPercentage` | **NEW** (seller rating) |

**Normalization Update:**
```javascript
case 'ebay':
  url = item.itemWebUrl || item.url;
  title = item.title || 'No title';
  image = item.image?.imageUrl || item.thumbnailImages?.[0]?.imageUrl;
  price = item.price?.value ? String(item.price.value) : null;
  currency = item.price?.currency || 'ILS'; // Now ILS by default
  id = item.itemId;
  condition = item.condition || null;
  seller = item.seller?.username || null;
  break;
```

---

## Functions to Add or Replace

### New Functions

1. **`EbayOAuthService.js`** (NEW FILE):
   - `getApplicationToken()`: Get/refresh OAuth token
   - `clearTokenCache()`: Clear cached token (for testing)

2. **`CurrencyConversionService.js`** (NEW FILE):
   - `convertCurrency(amount, from, to)`: Convert currency
   - `getCachedRate(from, to)`: Get cached exchange rate
   - `clearRateCache()`: Clear rate cache (for testing)

3. **`productTranslator.js`** (NEW FILE):
   - `translateProductTitleToHebrew(title)`: Translate to Hebrew

4. **`GoogleTranslatorService.js`** (UPDATE):
   - `translateToLanguage(text, targetLang, options)`: **NEW** - Generic translation

### Updated Functions

5. **`AmazonService.js`** (UPDATE):
   - `search()`: Update API endpoint, parameters, response parsing
   - `parseResponse()`: Handle new `search_results[]` format

6. **`EbayService.js`** (UPDATE):
   - `performEbaySearch()`: Remove RapidAPI headers, add OAuth
   - Remove: `enqueue()`, `runJob()`, soft rate limiter (not needed)

7. **`MarketplacesManager.js`** (UPDATE):
   - `normalizeProviderItem()`: Update field mappings for both services
   - **NEW**: `normalizeProviderItemWithTranslation()`: Add Hebrew translation
   - **NEW**: `normalizeProviderItemWithCurrency()`: Add ILS conversion

---

## Environment Variables

### New Variables

```bash
# Amazon (Rainforest API)
RAINFOREST_API_KEY=your_rainforest_api_key_here
AMAZON_DOMAIN=amazon.com                # Or amazon.co.uk
AMAZON_LANGUAGE=en_US                   # Or he_IL for Hebrew
AMAZON_DELIVERY_COUNTRY=IL              # Enable delivery filter

# eBay (Official API)
EBAY_CLIENT_ID=your_ebay_app_id_here
EBAY_CLIENT_SECRET=your_ebay_cert_id_here
EBAY_MARKETPLACE_ID=EBAY_US             # Or EBAY_GB
EBAY_DELIVERY_COUNTRY=IL                # Enable delivery filter
EBAY_LANGUAGE=he-IL                     # Hebrew responses

# Currency Conversion
EXCHANGERATE_API_KEY=your_exchangerate_api_key_here
ENABLE_CURRENCY_CONVERSION=true

# Hebrew Translation
ENABLE_HEBREW_TRANSLATION=true
GOOGLE_TRANSLATE_ENABLED=true           # Already exists (Phase 12)
```

### Updated Variables

```bash
# Remove old RapidAPI keys (keep as fallback during migration)
# MARKET_AMAZON_API_KEY=...              # OLD - Keep for rollback
# EBAY_RAPIDAPI_KEY=...                  # OLD - Keep for rollback

# Update hosts
# AMAZON_RAPIDAPI_HOST=...               # OLD - No longer needed
# EBAY_RAPIDAPI_HOST=...                 # OLD - No longer needed
```

---

## Migration Risks & Mitigation

### Risks

1. **API Cost Increase:**
   - Rainforest API: ~$50-200/month
   - Official eBay: Free (5,000 calls/day)
   - Currency API: Free tier (1,500 calls/month)
   - Google Translate: Already integrated

2. **Rate Limits:**
   - Rainforest: Unknown (depends on plan)
   - eBay: 5,000/day (lower than RapidAPI)

3. **Response Format Changes:**
   - Breaking changes for frontend if DTO structure changes

4. **Authentication Complexity:**
   - eBay OAuth requires token management
   - Token refresh logic needed

5. **Translation Performance:**
   - Hebrew translation adds latency (~265ms per product)
   - 10 products = ~2.5s additional latency

6. **Currency Conversion Accuracy:**
   - Exchange rates may not match real-time market rates
   - Cache TTL (1 hour) may lead to stale rates

### Mitigation

1. **Feature Flags:**
   - Use env vars to toggle new APIs vs old
   - Gradual rollout per marketplace

2. **Backward Compatibility:**
   - Keep old DTO fields during transition
   - Add new fields (`titleHebrew`, `priceILS`) as optional

3. **Caching:**
   - Cache OAuth tokens (eBay)
   - Cache exchange rates (1-hour TTL)
   - Consider caching translations (Hebrew titles)

4. **Async Translation:**
   - Make Hebrew translation non-blocking
   - Return English title immediately if translation fails

5. **Monitoring:**
   - Track API errors by provider
   - Alert on OAuth failures
   - Monitor translation service availability

6. **Rollback Plan:**
   - Keep old RapidAPI credentials
   - Feature flag to switch back to old APIs

---

## Testing Plan

### Unit Tests

1. **`EbayOAuthService.test.js`**:
   - Token retrieval
   - Token caching
   - Token expiration handling

2. **`CurrencyConversionService.test.js`**:
   - Currency conversion
   - Rate caching
   - Error handling

3. **`productTranslator.test.js`**:
   - Hebrew translation
   - Fallback to English
   - Empty string handling

4. **`GoogleTranslatorService.test.js`** (UPDATE):
   - Add tests for `translateToLanguage(text, 'he')`

### Integration Tests

5. **`AmazonService.integration.test.js`** (UPDATE):
   - Test new Rainforest API endpoint
   - Verify response parsing
   - Test delivery country filter

6. **`EbayService.integration.test.js`** (UPDATE):
   - Test OAuth authentication
   - Test delivery country filter
   - Verify ILS pricing

7. **`MarketplacesManager.integration.test.js`** (UPDATE):
   - Test Hebrew translation integration
   - Test currency conversion
   - Verify new DTO structure

### E2E Tests

8. **`marketplaces.e2e.test.js`** (UPDATE):
   - End-to-end flow with real APIs
   - Verify Hebrew titles in response
   - Verify ILS prices in response

---

## Timeline Estimate

| Phase | Tasks | Estimated Time |
|-------|-------|----------------|
| **Phase 1: Setup & Auth** | Subscribe to APIs, configure env, implement OAuth | 1-2 days |
| **Phase 2: Update Services** | Update Amazon & eBay services | 2-3 days |
| **Phase 3: Hebrew Translation** | Integrate translation, update DTOs | 1-2 days |
| **Phase 4: Currency Conversion** | Implement currency service (optional) | 1 day |
| **Phase 5: Update Response DTOs** | Update normalization, add new fields | 1 day |
| **Testing & QA** | Unit, integration, E2E tests | 2-3 days |
| **Deployment & Monitoring** | Deploy, monitor, rollback if needed | 1 day |
| **TOTAL** | | **9-13 days** |

---

## Summary Table: API Endpoints

### Current APIs (RapidAPI)

| Marketplace | Provider | Endpoint | Method | Request Parameters | Response Structure | Limitations |
|-------------|----------|----------|--------|-------------------|-------------------|-------------|
| **Amazon** | Real-Time Amazon Data | `/search` | GET | `query`, `page`, `country`, `sort_by`, `product_condition` | `{ data: { products: [...] } }` or `Array<Product>` | ❌ No deliveryCountry filter<br>❌ No ILS pricing<br>❌ No Hebrew<br>❌ Non-ASCII stripped |
| **eBay** | Real-Time eBay Data | `/ebay_search` | GET | `q`, `limit`, `page`, `tld` | `{ itemSummaries: [...] }` | ❌ No deliveryCountry filter<br>❌ No ILS pricing (TLD=com)<br>❌ No Hebrew<br>⚠️ Rate limits (750ms gap) |

---

### Proposed APIs (Official/Better)

| Marketplace | Provider | Endpoint | Method | Request Parameters | Response Structure | Benefits |
|-------------|----------|----------|--------|-------------------|-------------------|----------|
| **Amazon** | Rainforest API | `/search` | GET | `query`, `amazon_domain`, `language`, `page`, `country` | `{ search_results: [...], pagination: {...} }` | ✅ Delivery country filter<br>✅ Better structured<br>✅ More reliable<br>⚠️ Still no ILS (needs conversion) |
| **eBay** | Official Buy Browse API | `/buy/browse/v1/item_summary/search` | GET | `q`, `limit`, `offset`, `deliveryCountry`, `filter`<br>**Headers:** `X-EBAY-C-MARKETPLACE-ID`, `Accept-Language`, `Authorization` | `{ itemSummaries: [...], total, limit, offset }` | ✅ `deliveryCountry:IL` filter<br>✅ ILS pricing<br>✅ Hebrew via `Accept-Language: he-IL`<br>✅ Official API<br>✅ Better rate limits (5K/day) |

---

### Authentication

| Marketplace | Current Auth | New Auth | Implementation |
|-------------|-------------|----------|----------------|
| **Amazon** | RapidAPI Key (Header: `x-rapidapi-key`) | RapidAPI Key (Header: `x-rapidapi-key`) | Same (just different API on RapidAPI) |
| **eBay** | RapidAPI Key (Header: `x-rapidapi-key`) | OAuth 2.0 Client Credentials (Header: `Authorization: Bearer {token}`) | **NEW:** Token management service required |

---

### Response Field Mapping

| Field (Normalized DTO) | Amazon Current | Amazon New (Rainforest) | eBay Current | eBay New (Official) |
|------------------------|----------------|------------------------|--------------|---------------------|
| `url` | `product_url` | `link` | `itemWebUrl` | `itemWebUrl` |
| `title` | `product_title` | `title` | `title` | `title` |
| `image` | `product_photo` | `image` | `image.imageUrl` | `image.imageUrl` |
| `price` | `product_price` | `price.value` | `price.value` | `price.value` |
| `currency` | `currency` | `price.currency` | `price.currency` | `price.currency` (now ILS) |
| `id` | `asin` | `asin` | `itemId` | `itemId` |
| **`titleHebrew`** | ❌ N/A | ✅ **NEW** | ❌ N/A | ✅ **NEW** (via translation) |
| **`priceILS`** | ❌ N/A | ✅ **NEW** (via conversion) | ❌ N/A | ✅ **NEW** (native or conversion) |
| **`condition`** | ❌ N/A | ⚠️ Maybe | `condition` | `condition` |
| **`seller`** | ❌ N/A | ❌ N/A | `seller.username` | `seller.username` |

---

## Next Steps

1. **Review this plan** with the development team
2. **Approve API subscriptions** (Rainforest API, ExchangeRate-API)
3. **Create eBay developer account** and get OAuth credentials
4. **Set up staging environment** with new env vars
5. **Implement Phase 1** (Setup & Authentication)
6. **Test in staging** before production rollout
7. **Plan gradual rollout** (enable per marketplace with feature flags)

---

**End of API Integration Plan**

For questions or clarifications, please contact the backend team.

