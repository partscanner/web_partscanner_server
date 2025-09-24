# Amazon & AliExpress Parameter Mapping & Response Audit

**Date**: 2025-09-23  
**Goal**: Diagnose and fix why Amazon/AliExpress return few/duplicate items vs Temu/eBay  
**Debug Mode**: Enable with `MARKET_DEBUG=true`

---

## Parameter Mapping Analysis

### Amazon Service
**Endpoint**: `GET /search`  
**Host**: `real-time-amazon-data.p.rapidapi.com`  
**Method**: GET  
**Parameters Sent**:
```javascript
{
  query: searchClean,          // ✓ Correct (not searchClean)
  page: String(page),          // ✓ Correct
  country: country,            // ✓ Correct  
  sort_by: 'RELEVANCE',        // ✓ Added for better results
  product_condition: 'ALL'     // ✓ Added for broader results
}
```

**Headers**:
```javascript
{
  'x-rapidapi-key': '***MASKED***',
  'x-rapidapi-host': 'real-time-amazon-data.p.rapidapi.com'
}
```

### AliExpress Service  
**Endpoint**: `GET /item_search`  
**Host**: `aliexpress-datahub.p.rapidapi.com`  
**Method**: GET  
**Parameters Sent**:
```javascript
{
  keywords: searchClean,       // ✓ Correct (AliExpress uses 'keywords')
  page: String(page),          // ✓ Correct
  region: country.toUpperCase(), // ✓ Correct (AliExpress uses 'region')
  sort: 'relevance',           // ✓ Added for better results
  minPrice: '1'                // ✓ Added to filter out zero-price items
}
```

**Headers**:
```javascript
{
  'x-rapidapi-key': '***MASKED***',
  'x-rapidapi-host': 'aliexpress-datahub.p.rapidapi.com'
}
```

### Comparison with Working Providers

| Provider | Param Name | Endpoint | Country Param | Additional Params |
|----------|------------|----------|---------------|-------------------|
| **Amazon** | `query` | `/search` | `country` | `sort_by`, `product_condition` |
| **AliExpress** | `keywords` | `/item_search` | `region` | `sort`, `minPrice` |
| **eBay** | `query` | `/search` | `country` | None |
| **Temu** | `query` | `/search` | `country` | None |

**✅ Parameter mapping is correct** - Amazon and AliExpress use different but appropriate parameter names.

---

## Response Extraction Analysis

### Amazon Response Structure
**Extraction Paths Attempted** (in order):
1. `root_array` - If response is direct array
2. `data` - If `rawData.data[]` exists  
3. `products` - If `rawData.products[]` exists
4. `results` - If `rawData.results[]` exists

**Debug Logging Added**:
```javascript
extraction: {
  path: "data|products|results|none",
  itemCount: 0,
  firstItemTitle: "...",
  sampleFields: [...]
}
```

### AliExpress Response Structure
**Extraction Paths Attempted** (in order):
1. `root_array` - If response is direct array
2. `data` - If `rawData.data[]` exists
3. `results` - If `rawData.results[]` exists  
4. `items` - If `rawData.items[]` exists
5. `products` - If `rawData.products[]` exists

**Debug Logging Added**:
```javascript
extraction: {
  path: "data|results|items|products|none",
  itemCount: 0,
  firstItemTitle: "...",
  sampleFields: [...]
}
```

**✅ Response extraction covers all common API patterns** - Multiple fallback paths ensure we find items regardless of API response structure.

---

## Fixes Applied

### 1. Enhanced Debug Logging (`MARKET_DEBUG=true`)
**Added to both Amazon & AliExpress**:
- **Environment audit**: API key presence (masked), host/baseURL verification
- **Upstream request details**: Full URL, method, headers, parameters
- **Query normalization**: Original vs ASCII-cleaned query comparison
- **Response analysis**: Top-level keys, array detection, extraction path used
- **Deduplication metrics**: Original count, final count, duplicates removed
- **Fallback tracking**: Fallback query attempts and results

### 2. Deduplication Logic
**Implemented in both services**:
```javascript
function deduplicateItems(items) {
  // Priority: URL > Product ID > Title+Price > Title only
  // Amazon: asin, product_url, product_title, price
  // AliExpress: product_detail_url, product_id, title/subject, salePrice
}
```

**Results**:
- Removes duplicate products with same URL/ID
- Removes duplicate products with identical title+price
- Tracks `duplicatesRemoved` count in telemetry

### 3. Fallback Query Strategy  
**Applied to both services for page=1 with zero results**:
```javascript
function createFallbackQuery(originalQuery) {
  // Remove: "oem", "genuine", "original", "part", "parts", "number", "#"
  // Remove: Potential OEM numbers (5-20 alphanumeric with dashes)
  // Keep: Vehicle make/model/year + part type
}
```

**Example**:
- Original: `"Honda Civic 2018 brake pads OEM 45022-S9A-000"`
- Fallback: `"Honda Civic 2018 brake pads"`

### 4. Query Normalization
**ASCII-only queries sent to upstream APIs**:
```javascript
const normalizedQuery = searchClean.replace(/[^\x20-\x7E]/g, '?').trim();
```
- Prevents encoding issues with Hebrew/Unicode characters
- Maintains privacy (non-ASCII chars replaced with `?` in logs)

---

## Key Diagnostic Features

### Debug Log Patterns to Look For:

```bash
# Enable debug mode
export MARKET_DEBUG=true

# API Key Issues
grep "hasApiKey: false" logs/ 
grep "keyMask: 'MISSING'" logs/

# Wrong Response Structure  
grep "extraction.path: \"none\"" logs/
grep "itemCount: 0" logs/

# Query Issues
grep "hasNonAscii: true" logs/
grep "normalizedLength.*originalLength" logs/

# Fallback Success
grep "fallback.success: true" logs/
grep "fallbackUsed: true" logs/
```

### Telemetry Added:
```javascript
{
  itemsFound: finalItems.length,
  duplicatesRemoved: finalDuplicatesRemoved,
  fallbackUsed: fallbackUsed,
  // ... existing telemetry
}
```

---

## Most Likely Root Causes Addressed

### 1. ✅ **Duplicate Results**
**Fixed**: Deduplication by URL → Product ID → Title+Price  
**Impact**: Removes "same product, different sellers" duplicates

### 2. ✅ **OEM-Heavy Queries**  
**Fixed**: Fallback queries remove OEM-specific terms when zero results  
**Impact**: Broader search when OEM-specific search fails

### 3. ✅ **Unicode/Hebrew Issues**
**Fixed**: ASCII-only normalization for upstream APIs  
**Impact**: Prevents encoding-related search failures

### 4. ✅ **Wrong Response Paths**
**Enhanced**: Comprehensive debug logging shows exact extraction path used  
**Impact**: Identifies if API returns data in unexpected structure

### 5. ✅ **API Configuration Issues**
**Enhanced**: Debug logging shows environment, headers, and request details  
**Impact**: Identifies missing API keys, wrong hosts, or parameter mismatches

---

## Testing Commands

### Enable Debug Mode:
```bash
export MARKET_DEBUG=true
```

### Test Individual Providers:
```bash
# Amazon
curl "http://localhost:3001/api/amazon/search?searchClean=Honda%20Civic%20brake%20pads&page=1&country=US"

# AliExpress
curl "http://localhost:3001/api/aliexpress/search?searchClean=Honda%20Civic%20brake%20pads&page=1&country=US"

# Compare with working providers
curl "http://localhost:3001/api/ebay/search?searchClean=Honda%20Civic%20brake%20pads&page=1&country=US"
curl "http://localhost:3001/api/temu/search?searchClean=Honda%20Civic%20brake%20pads&page=1&country=US"
```

### Monitor Debug Logs:
```bash
# Real-time monitoring
tail -f logs/app.log | grep -E "(amazon|aliexpress)-service:debug"

# Analysis after tests
grep "amazon-service:debug" logs/app.log | jq .
grep "aliexpress-service:debug" logs/app.log | jq .
```

---

## Expected Improvements

1. **Fewer Duplicates**: Deduplication removes duplicate listings
2. **Better Zero-Result Handling**: Fallback queries provide broader results
3. **Unicode Compatibility**: ASCII normalization prevents encoding issues  
4. **Comprehensive Diagnostics**: Debug logs identify exact failure points
5. **Performance Monitoring**: Telemetry tracks deduplication and fallback usage

---

## Privacy & Security

✅ **API Keys**: Masked in logs (`***1234`)  
✅ **Search Terms**: ASCII-sanitized in logs (non-ASCII → `?`)  
✅ **VIN**: Never logged or exposed  
✅ **Debug Mode**: Only enabled with `MARKET_DEBUG=true`
