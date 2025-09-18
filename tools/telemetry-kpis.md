# Amazon Module - Telemetry & KPIs

## OEM Detection Metrics

### Core KPIs
- `oem_detection_attempted`: boolean - Whether OEM detection was attempted for the search
- `oem_detected`: string[] - Array of detected OEM part numbers  
- `confidence_bucket`: enum - Classification of detection confidence
  - `"low"`: confidence < 0.4
  - `"medium"`: confidence 0.4-0.8  
  - `"high"`: confidence > 0.8

### Vehicle Context
- `make`: string - Vehicle manufacturer
- `model`: string - Vehicle model
- `year`: string - Vehicle year

## Marketplace Performance

### Search Metrics
- `items_found`: number - Total items returned from Amazon API
- `items_vetted`: number - Items processed by OpenAI Stage 2
- `items_matched`: number - Items marked as compatible matches
- `search_latency_ms`: number - Total search operation latency

### Cache Performance  
- `cache_hit`: boolean - Whether search was served from cache
- `cache_key`: string - Cache key used (for debugging)
- `cache_ttl`: number - Cache TTL in seconds

### Circuit Breaker State
- `cb_state`: enum - Circuit breaker state for Amazon API
  - `"closed"`: Normal operation
  - `"open"`: Failing fast due to upstream issues
  - `"half_open"`: Testing for recovery

## Error Tracking

### Error Categories
- `upstream_error`: Amazon API returned error
- `validation_error`: Invalid input parameters  
- `openai_error`: Stage 2 vetting failed
- `timeout_error`: Request timeout exceeded
- `cb_open_error`: Circuit breaker prevented call

### Request Tracing
- `req_id`: string - Correlation ID for request tracing
- `user_agent`: string - Client user agent (if available)
- `ip_address`: string - Client IP (if available, redacted for privacy)

## Usage Patterns

### Search Query Analysis
- `search_clean_length`: number - Length of processed search query
- `search_contains_oem`: boolean - Whether search contained OEM patterns  
- `search_language`: enum - Detected language (`"en"`, `"he"`, `"mixed"`)

### Pagination Behavior
- `page_requested`: number - Page number requested (1-5)
- `total_pages_available`: number - Total pages available from API

## Implementation Notes

- All metrics logged as structured JSON via `utils/logger.js`
- PII/secrets redacted according to `tools/backendArquitectureRules.txt`
- Correlation IDs enable end-to-end request tracing
- KPIs aggregated for business intelligence and system monitoring
