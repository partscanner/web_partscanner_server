# Environment Configuration for OpenAI Timeout Issues

## Current Timeout Problem

The OpenAI API is timing out with these settings:
- Default timeout: 10000ms (10 seconds) - **TOO SHORT**
- Model: `gpt-5` - **DOESN'T SUPPORT TEMPERATURE**
- Web search: enabled - **CONFLICTS WITH JSON MODE**

## Fixed Configuration

### OpenAI Settings
```bash
# Essential OpenAI Configuration
OPENAI_API_KEY=your_openai_api_key_here
OPENAI_ENABLED=true
OPENAI_MODE=mock

# Model and Performance (CRITICAL)
OPENAI_MODEL=gpt-4o
OPENAI_TIMEOUT_MS=30000
OPENAI_RETRIES=3

# Features
OPENAI_VETTING_ENABLED=true
OPENAI_USE_WEB_SEARCH=false

# Circuit Breaker
OPENAI_CB_FAILURE_THRESHOLD=5
OPENAI_CB_COOLDOWN_MS=30000
```

### GOV API Settings
```bash
GOV_API_ENABLED=true
GOV_API_BASE_URL=https://data.gov.il/api/3/action/datastore_search
GOV_RESOURCE_ID=053cea08-09bc-40ec-8f7a-156f0677aff3
GOV_API_TIMEOUT_MS=10000
```

### Marketplace APIs
```bash
AMAZON_RAPIDAPI_KEY=your_amazon_key
EBAY_RAPIDAPI_KEY=your_ebay_key
TEMU_RAPIDAPI_KEY=your_temu_key
MARKET_EBAY_API_KEY=your_ebay_key
MARKET_TEMU_API_KEY=your_temu_key
```

## Error Code Classification

| Error Type | Code | HTTP Status | Description |
|------------|------|-------------|-------------|
| Timeout | `UPSTREAM_TIMEOUT` | 503 | Request timeout (30s+) |
| Rate Limit | `UPSTREAM_RATE_LIMITED` | 429 | Too many requests |
| Auth | `OPENAI_AUTH_FAILED` | 401 | Invalid API key |
| Network | `UPSTREAM_NETWORK_ERROR` | 503 | Connection failed |
| Server | `UPSTREAM_SERVER_ERROR` | 500 | OpenAI server error |
| Client | `OPENAI_ERROR` | 400 | Invalid request format |

## Testing

```bash
# Test with proper timeout
OPENAI_TIMEOUT_MS=30000 npm start

# Test timeout in mock mode
curl -X POST http://localhost:3001/api/oem/extract \
  -H "Content-Type: application/json" \
  -d '{
    "manufacturer": "ALFA ROMEO",
    "model": "159", 
    "year": 2009,
    "engine": "939A5000",
    "vin": "ZAR93900007252501",
    "userQuery": "פילטרים"
  }'
```

## Fixes Applied

1. ✅ **Timeout increased**: 10s → 30s default
2. ✅ **Model updated**: `gpt-5` → `gpt-4o` 
3. ✅ **Web search disabled**: Conflicts with JSON mode
4. ✅ **Enhanced error logging**: Detailed timing and retry info
5. ✅ **Error classification**: Specific error codes for different failure types
6. ✅ **VIN masking**: Privacy protection maintained in logs
