# Telemetry & KPIs - OpenAI Integration Observability

## Overview

**Goal**: Measure quality of OEM resolution (Stage 1) and precision of listings vetting (Stage 2), with resilience monitoring of OpenAI transport layer.

This document defines the comprehensive metrics and dimensions for monitoring the OpenAI-powered automotive parts matching system across three key areas:
1. **Stage 1 (resolveOEM)**: OEM part number extraction and confidence scoring
2. **Stage 2 (vetListings)**: Marketplace item compatibility assessment
3. **OpenAI Transport**: API resilience, circuit breaker states, and error rates

## Stage 1 (resolveOEM) - OEM Resolution

### Core Metrics

| Metric | Type | Description | Usage |
|--------|------|-------------|--------|
| `oem_attempted` | counter | OEM detection attempts | Track usage volume |
| `oem_detected` | counter | Successful OEM detections | Calculate detection rate |
| `oem_confidence` | histogram | Confidence scores (0.00-1.00) | Quality distribution |
| `oem_confidence_bucket` | counter | Bucketed confidence levels | Quick quality assessment |
| `oem_latency_ms` | histogram | End-to-end resolution latency | Performance monitoring |
| `oem_cache_hit` | counter | Cache hits vs misses | Cache efficiency |
| `oem_with_vin` | counter | Requests with VIN context | VIN usage patterns |
| `oem_used_web_search` | counter | Web search tool usage | Feature adoption |

### Confidence Buckets
- `none`: confidence = 0.00 (no detection)
- `low`: confidence 0.01-0.59 (uncertain)  
- `medium`: confidence 0.60-0.89 (good)
- `high`: confidence 0.90-1.00 (excellent)

### Dimensions
- `make`: Vehicle make (normalized, e.g., "honda", "bmw", "ford")
- `model`: Vehicle model (normalized, e.g., "civic", "x3", "f150")  
- `year`: Vehicle year (e.g., "2018", "2020", "unknown")
- `prompt_version`: Prompt template version (e.g., "oem-v1.0", "oem-v1.1")
- `schema_version`: Response schema version (e.g., "v1", "v2")

### Example Log Entry
```json
{
  "oem_detection_attempted": true,
  "oem_detected": false,
  "confidence": 0.65,
  "confidence_bucket": "medium", 
  "with_vin": true,
  "cache_hit": false,
  "used_web_search": false,
  "latency_ms": 1247,
  "make": "honda",
  "model": "civic", 
  "year": "2018",
  "prompt_version": "oem-v1.0",
  "schema_version": "v1",
  "correlationId": "req-123-456"
}
```

## Stage 2 (vetListings) - Compatibility Vetting

### Core Metrics

| Metric | Type | Description | Usage |
|--------|------|-------------|--------|
| `vet_reviewed_count` | counter | Total items processed | Processing volume |
| `vet_match_count` | counter | Items marked as matches | Match volume |
| `vet_match_rate` | gauge | Percentage of positive matches | Quality indicator |
| `vet_avg_confidence` | gauge | Average confidence of matches | Precision measure |
| `vet_bucket_*` | counter | Per-bucket match counts | Confidence distribution |
| `vet_latency_ms` | histogram | Vetting operation latency | Performance monitoring |
| `vet_cache_hit` | counter | Cache hits vs misses | Cache efficiency |
| `vet_with_vin` | counter | Vetting with VIN context | VIN impact measurement |

### Vetting Confidence Buckets
- `very_low`: confidence 0.00-0.09
- `low`: confidence 0.10-0.39
- `medium`: confidence 0.40-0.69  
- `high`: confidence 0.70-0.89
- `very_high`: confidence 0.90-1.00

### Dimensions
- `provider`: Marketplace source ("amazon", "ebay", "temu")
- `prompt_version`: Vetting prompt version (e.g., "vet-v1.0")
- `schema_version`: Vetting schema version (e.g., "v1")

### Example Log Entry
```json
{
  "reviewed_count": 12,
  "match_count": 3,
  "match_rate": 0.25,
  "avg_confidence": 0.78,
  "confidence_buckets": {
    "very_low": 4,
    "low": 3, 
    "medium": 2,
    "high": 2,
    "very_high": 1
  },
  "latency_ms": 2100,
  "cache_hit": false,
  "with_vin": true,
  "provider": "amazon",
  "prompt_version": "vet-v1.0",
  "schema_version": "v1",
  "correlationId": "req-789-012"
}
```

## OpenAI Transport Layer

### Core Metrics

| Metric | Type | Description | Usage |
|--------|------|-------------|--------|
| `openai_cb_state` | gauge/event | Circuit breaker state | Transport health |
| `openai_timeouts` | counter | Request timeout events | Reliability measure |
| `openai_429_rate` | counter | Rate limiting events | Quota monitoring |
| `openai_5xx_rate` | counter | Server error responses | Service stability |
| `openai_attempt_latency_ms` | histogram | Per-attempt latency | Performance tracking |

### Circuit Breaker States
- `closed`: Normal operation, requests flowing
- `open`: Failing fast due to upstream issues  
- `half_open`: Testing for service recovery

### Dimensions
- `base_url`: OpenAI API endpoint (e.g., "api.openai.com")
- `model`: AI model used (e.g., "gpt-4", "gpt-3.5-turbo")

### Example Log Entry
```json
{
  "cb_state": "closed",
  "attempt_count": 1,
  "latency_ms": 850,
  "status_code": 200,
  "base_url": "api.openai.com", 
  "model": "gpt-4",
  "correlationId": "req-345-678"
}
```

## Marketplace Integration Metrics

### Search Performance

| Metric | Type | Description | Usage |
|--------|------|-------------|--------|
| `market_items_found` | counter | Items returned from APIs | Volume tracking |
| `market_search_latency_ms` | histogram | API response times | Performance monitoring |
| `market_cache_hit` | counter | Search cache efficiency | Cache performance |
| `market_cb_state` | gauge | Circuit breaker per provider | Provider health |

### Vetting Integration

| Metric | Type | Description | Usage |
|--------|------|-------------|--------|
| `market_vetting_attempted` | counter | Vetting operations started | Feature usage |
| `market_vetting_skipped` | counter | Vetting skipped (flags/context) | Configuration impact |
| `market_vetting_failed` | counter | Vetting errors/fallbacks | Error rate monitoring |

### Dimensions
- `provider`: Marketplace ("amazon", "ebay", "temu")
- `country`: Search country code (e.g., "US", "UK")
- `page`: Page number requested

## Redaction Policy

### Never Log (Privacy & Security)
- ✅ **Raw VIN**: Never log `vehicle.vin` or any VIN string
- ✅ **API Keys**: Never log `Authorization`, `X-RapidAPI-Key`, `apiKey`
- ✅ **User Queries**: Redact specific part search terms (log length only)
- ✅ **Personal Data**: No user IDs, IP addresses, or identifiable information

### Safe to Log
- ✅ **VIN Hash**: `vin_hash` computed values for cache keys
- ✅ **VIN Flags**: `with_vin`, `hasVin` boolean indicators
- ✅ **Vehicle Context**: Normalized `make`, `model`, `year` (common values only)
- ✅ **Correlation IDs**: Request tracing identifiers
- ✅ **Technical Metrics**: Latencies, counts, confidence scores, error codes

### Header Redaction
```javascript
// ✅ SAFE: Log header keys and redacted values
logger.info({
  headers: {
    'authorization': '[REDACTED]',
    'x-rapidapi-key': '[REDACTED]',
    'content-type': 'application/json',
    'x-correlation-id': req.headers['x-correlation-id']
  }
}, 'request-headers');

// ❌ FORBIDDEN: Raw sensitive headers
// logger.info({ headers: req.headers }, 'headers');
```

## Implementation Guidelines

### Structured Logging Format
All telemetry uses structured JSON logging via `utils/logger.js`:

```javascript
logger.info({
  // Metrics (numbers/booleans)
  metric_name: value,
  
  // Dimensions (strings)
  dimension_name: "normalized_value",
  
  // Context (safe identifiers)
  correlationId: req.headers['x-correlation-id'],
  
  // Redacted fields
  sensitive_field: '[REDACTED]'
}, 'telemetry-category:operation');
```

### Aggregation & Alerting
- **Counters**: Sum over time windows for rates
- **Histograms**: P50/P95/P99 percentiles for latencies  
- **Gauges**: Current values for states and ratios
- **Dimensions**: Group by for segmented analysis

### Business Intelligence Integration
- Metrics exported to monitoring systems (Prometheus, DataDog, etc.)
- Dashboards for OEM detection quality and marketplace performance
- Alerts for degraded confidence, high error rates, circuit breaker opens
- A/B testing support through prompt/schema version dimensions

### Performance Considerations
- **Async Logging**: Non-blocking telemetry collection
- **Sampling**: High-frequency events may be sampled at scale
- **Buffer Management**: Prevent memory leaks in logging pipeline
- **Circuit Breakers**: Telemetry system failures don't break main flows