# AliExpress Provider Integration

## Overview

The AliExpress marketplace provider integration uses the `aliexpress-datahub` RapidAPI service to search for automotive parts. This provider follows the same architecture pattern as Amazon, eBay, and Temu providers.

## Configuration

### Environment Variables

**Required:**
```bash
MARKET_ALI_EXPRESS_API_KEY=your_rapidapi_key_here
```

**Optional (with defaults):**
```bash
MARKET_ALI_EXPRESS_ENABLED=true
ALI_EXPRESS_RAPIDAPI_HOST=aliexpress-datahub.p.rapidapi.com
ALI_EXPRESS_RAPIDAPI_BASE_URL=https://aliexpress-datahub.p.rapidapi.com
ALI_EXPRESS_TIMEOUT_MS=10000
ALI_EXPRESS_RETRIES=2
ALI_EXPRESS_BASE_DELAY_MS=200
```

### Headers

The service sends the following headers with each request:
```http
x-rapidapi-key: ${MARKET_ALI_EXPRESS_API_KEY}
x-rapidapi-host: aliexpress-datahub.p.rapidapi.com
Accept: application/json
Accept-Language: en-US,en;q=0.9
```

## API Endpoints

### Search Endpoint

**URL:** `GET /api/aliexpress/search`

**Query Parameters:**
- `searchClean` (required): Clean search query (2-200 chars)
- `oemNumbers[]` (optional): Array of OEM part numbers
- `country` (optional): Country code - supports US, UK, CA, DE, AU, FR, ES, IT, NL, RU (default: US)
- `page` (optional): Page number 1-5 (default: 1)
- Vehicle context (optional for vetting): `make`, `model`, `year`, `engine`, `vin`

**AliExpress API Mapping:**
The search parameters are mapped to AliExpress DataHub API as:
```javascript
{
  keywords: searchClean,
  page: page,
  region: country.toUpperCase(),
  sort: 'relevance',
  minPrice: '1'
}
```

### Details Endpoint (Stub)

**URL:** `GET /api/aliexpress/details`

Currently returns 503 Service Unavailable. Implementation planned for future requirements.

## DTO Mapping

Raw AliExpress API responses are normalized to the unified marketplace DTO:

### Input Fields (AliExpress API)
- `title` or `product_title` or `subject` → `title`
- `salePrice` or `app_sale_price` → price parsing
- `product_main_image_url` or `image_url` → `image`
- `product_detail_url` or `detail_url` → `link`
- `store_name` or `shop_name` → `sellerName`
- `shop_score` or `seller_rating` → `sellerRating`
- `shipping` or `logistics_fee` → `shippingCost`
- `delivery` or `logistics_desc` → `deliveryEstimate`

### Output DTO
```typescript
{
  title: string | null,
  priceValue: number | null,
  currency: string | null,
  image: string | null,
  link: string | null,
  source: "aliexpress",
  priceDisplay: string | null,
  sellerName: string | null,
  sellerRating: number | null,
  condition: "new" | null,  // AliExpress items typically new
  shippingCost: number | null,
  deliveryEstimate: string | null,
  isMatch: boolean | null,     // From OpenAI vetting
  confidence: number | null,   // From OpenAI vetting
  matchedOEM: string | null    // From OpenAI vetting
}
```

## Error Handling

The service follows the standard error handling pattern:

- **Service Disabled:** Returns 503 with `MARKET_ALI_EXPRESS_ENABLED=false`
- **API Timeouts:** Maps to `UPSTREAM_ERROR` 503
- **4xx Errors:** Maps to `BAD_REQUEST` 400
- **5xx Errors:** Maps to `UPSTREAM_ERROR` 500
- **Circuit Breaker:** Returns 503 when circuit breaker is open
- **Network Errors:** Maps to `UPSTREAM_ERROR` 503

## Rate Limits & Performance

- **Timeout:** 10 seconds (configurable via `ALI_EXPRESS_TIMEOUT_MS`)
- **Retries:** 2 attempts with exponential backoff (configurable via `ALI_EXPRESS_RETRIES`)
- **Circuit Breaker:** Keyed by hostname, protects against cascading failures
- **Typical Response Time:** 1-3 seconds
- **Rate Limits:** Follow RapidAPI limits for the `aliexpress-datahub` service

## Supported Countries

AliExpress provider supports these country codes:
- US (United States)
- UK (United Kingdom)  
- CA (Canada)
- DE (Germany)
- AU (Australia)
- FR (France)
- ES (Spain)
- IT (Italy)
- NL (Netherlands)
- RU (Russia)

## Integration with OpenAI Vetting

When vehicle context is provided and OpenAI vetting is enabled, AliExpress results are included in the Stage 2 vetting process alongside results from Amazon, eBay, and Temu. The provider order is: `['amazon', 'ebay', 'temu', 'aliexpress']`.

## Health Check

The provider participates in the global `/health` endpoint:

```json
{
  "ok": true,
  "services": {
    "aliexpress": "enabled",
    // ... other providers
  },
  "timestamp": "2025-09-19T12:00:00.000Z"
}
```

## Testing

### Unit Tests
- `tests/aliexpress/AliExpressController.search.contract.test.js`
- `tests/aliexpress/validation.schemas.test.js`

### Test Fixtures
- `tests/fixtures/marketplaces/aliexpress/scenario-a-honda-civic-brake-pads.json`
- `tests/fixtures/marketplaces/aliexpress/scenario-b-kia-sportage-turbo.json`

### Smoke Testing
```bash
curl "http://localhost:3001/api/aliexpress/search?searchClean=brake%20pads&page=1"
```

## Security Notes

- API keys are automatically redacted from all logs
- VIN data is never logged or exposed in responses
- All requests include correlation IDs for tracing
- Circuit breaker prevents cascading failures
