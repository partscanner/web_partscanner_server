# Amazon & AliExpress Zero Results Diagnosis

**Goal**: Identify why Amazon and AliExpress return 200 OK with zero items while Temu/eBay return items.

**Analysis Date**: 2025-09-23  
**Debug Mode**: Enable with `MARKET_DEBUG=true` for detailed logging  
**Scope**: Amazon and AliExpress services only

---

## Current OEM Orchestration Status ✅

**OEM is already optional** - marketplace searches proceed even when `partNumber === null`:

- **OEMManager.resolveOEM()** returns fallback `cleanSearch` when OEM extraction fails and `flagsConfig.isOemRequired === false`
- **applyOemGuardrails()** creates meaningful search terms from vehicle + userQuery even without OEM part numbers
- **All marketplace controllers** accept and process `searchClean` regardless of OEM presence

**No marketplace gating detected** - each provider (Amazon/eBay/Temu/AliExpress) processes searches independently.

---

## Service Comparison

| Provider | Endpoint | Search Param | Country Param | Response Path Used |
|----------|----------|--------------|---------------|-------------------|
| **Amazon** | `/search` | `query: searchClean` | `country: country` | `data[]` ➔ `products[]` ➔ `results[]` |
| **AliExpress** | `/item_search` | `keywords: searchClean` | `region: country.toUpperCase()` | `data[]` ➔ `results[]` ➔ `items[]` ➔ `products[]` |
| **eBay** | `/search` | `query: searchClean` | `country: country` | Dynamic extraction |
| **Temu** | `/search` | `query: searchClean` | `country: country` | Dynamic extraction |

---

## Debug Logging Added (MARKET_DEBUG=true)

### Amazon Service Debug Points:
```javascript
// Environment & Config
env: {
  hasApiKey: Boolean(amazonConfig.apiKey),
  keyMask: amazonConfig.apiKey ? `***${amazonConfig.apiKey.slice(-4)}` : 'MISSING',
  baseURL: amazonConfig.baseURL,  // https://real-time-amazon-data.p.rapidapi.com
  host: amazonConfig.host         // real-time-amazon-data.p.rapidapi.com
}

// Request Details
request: {
  endpoint: "/search?query=...",
  params: { query, page, country, sort_by: 'RELEVANCE', product_condition: 'ALL' }
}

// Response Analysis
response: {
  status: 200,
  isArray: false,
  topLevelKeys: [...],
  hasData: Boolean(rawData.data),
  hasProducts: Boolean(rawData.products), 
  hasResults: Boolean(rawData.results)
}

// Extraction Results
extraction: {
  path: "data|products|results|none",
  itemCount: 0,
  firstItemTitle: "...",
  sampleFields: [...]
}
```

### AliExpress Service Debug Points:
```javascript
// Environment & Config
env: {
  hasApiKey: Boolean(aliexpressConfig.apiKey),
  keyMask: aliexpressConfig.apiKey ? `***${aliexpressConfig.apiKey.slice(-4)}` : 'MISSING',
  baseURL: aliexpressConfig.baseURL,  // https://aliexpress-datahub.p.rapidapi.com
  host: aliexpressConfig.host         // aliexpress-datahub.p.rapidapi.com
}

// Request Details  
request: {
  endpoint: "/item_search?keywords=...",
  params: { keywords, page, region: country.toUpperCase(), sort: 'relevance', minPrice: '1' }
}

// Response Analysis
response: {
  status: 200,
  isArray: false,
  topLevelKeys: [...],
  hasData: Boolean(rawData.data),
  hasResults: Boolean(rawData.results),
  hasItems: Boolean(rawData.items),
  hasProducts: Boolean(rawData.products)
}

// Extraction Results
extraction: {
  path: "data|results|items|products|none",
  itemCount: 0,
  firstItemTitle: "...",
  sampleFields: [...]
}
```

---

## Likely Root Causes

### 1. **API Key Issues** 🔑
- **Amazon**: Missing or invalid `MARKET_AMAZON_API_KEY`
- **AliExpress**: Missing or invalid `MARKET_ALI_EXPRESS_API_KEY`
- **Check**: Debug logs show `hasApiKey: false` or wrong `keyMask`

### 2. **Wrong RapidAPI Service** 🎯
- **Amazon**: Using wrong RapidAPI service (should be `real-time-amazon-data.p.rapidapi.com`)
- **AliExpress**: Using wrong service (should be `aliexpress-datahub.p.rapidapi.com`)
- **Check**: Debug logs show different `host` than expected

### 3. **Incorrect Response Path** 📊
- **Amazon**: Expecting `data.products[]` but API returns different structure
- **AliExpress**: Expecting `results.items[]` but API returns different structure  
- **Check**: Debug logs show `extraction.path: "none"` and `topLevelKeys` reveal actual structure

### 4. **Parameter Mismatch** ⚙️
- **Amazon**: API expects different parameter names than `query/page/country`
- **AliExpress**: API expects different parameters than `keywords/page/region`
- **Check**: Debug logs show request params vs actual API requirements

### 5. **Geographic Restrictions** 🌍
- **Amazon**: API doesn't support requested `country` codes
- **AliExpress**: API doesn't support requested `region` codes
- **Check**: Debug response shows error messages about unsupported regions

---

## Minimal Fix List

### If API Key Issues:
```bash
# Add missing environment variables
MARKET_AMAZON_API_KEY=your_rapidapi_key_here
MARKET_ALI_EXPRESS_API_KEY=your_rapidapi_key_here
```

### If Wrong Response Path:
```javascript
// Amazon: Update extraction logic based on actual API structure
// Current attempts: data[] → products[] → results[]
// May need: data.items[] or response.searchResults[]

// AliExpress: Update extraction logic based on actual API structure  
// Current attempts: data[] → results[] → items[] → products[]
// May need: result.resultList[] or response.products[]
```

### If Parameter Mismatch:
```javascript
// Amazon: Check if API expects 'q' instead of 'query'
// AliExpress: Check if API expects 'q' instead of 'keywords'
// Country: Check if API expects 'locale' instead of 'country'/'region'
```

### If Geographic Issues:
```javascript
// Amazon: Try only 'US' country parameter
// AliExpress: Try only 'US' region parameter
```

---

## Testing Commands

### Enable Debug Mode:
```bash
export MARKET_DEBUG=true
```

### Test Individual Providers:
```bash
# Amazon
curl "http://localhost:3001/api/amazon/search?searchClean=brake%20pads&page=1&country=US"

# AliExpress  
curl "http://localhost:3001/api/aliexpress/search?searchClean=brake%20pads&page=1&country=US"

# Working providers for comparison
curl "http://localhost:3001/api/ebay/search?searchClean=brake%20pads&page=1&country=US"
curl "http://localhost:3001/api/temu/search?searchClean=brake%20pads&page=1&country=US"
```

### Debug Log Analysis:
```bash
# Look for these log patterns:
grep "amazon-service:debug" logs/app.log
grep "aliexpress-service:debug" logs/app.log

# Key indicators:
# - hasApiKey: false = Missing API key
# - extraction.path: "none" = Wrong response structure  
# - itemCount: 0 = API returns empty results
# - status: 401/403 = Authentication issues
# - status: 400 = Bad request parameters
```

---

## Next Steps

1. **Enable MARKET_DEBUG=true** and run test searches
2. **Check debug logs** for API key presence and response structures  
3. **Compare working vs non-working** provider configurations
4. **Apply targeted fixes** based on debug log analysis
5. **Verify fix** with debug mode disabled

**Privacy Note**: Debug logs mask API keys (`***1234`) and sanitize search terms (ASCII only). VIN is never logged.
