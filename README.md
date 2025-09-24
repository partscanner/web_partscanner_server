# carParts — Backend

## Overview

Intelligent automotive parts search platform with AI-powered OEM resolution and marketplace vetting.

**Flow:**
1) **Vehicle resolve** (GOV IL) — Optional Israeli license plate → vehicle details
2) **Stage 1 (OpenAI)** — Extract OEM number + clean English search phrase  
3) **Marketplaces** (Amazon/eBay/Temu/AliExpress) — Search with clean phrase
4) **Stage 2 (OpenAI)** — Vet listings, filter fakes/toys/replicas  
5) **Unified results** — Return ranked, verified parts to frontend

## Architecture

**Layers:** Routes → Controllers → Managers → Services → Integrations → Prompts → Schemas → Utils

**Manager-First (OpenAI):** Strategy/guardrails in `OpenAIManager`; `OpenAIService` is transport-only.

**CommonJS codebase** — All modules use `require()` and `module.exports`.

## Key Endpoints

### Vehicle Lookup (GOV IL)
```http
GET /api/gov/vehicle/{carNumber}

→ 200 OK
{
  "licenseNumber": "1234567",
  "manufacturer": "TOYOTA",
  "model": "COROLLA", 
  "year": 2016,
  "color": "WHITE",
  "vin": "JTDBU4EE9B9123456",
  "engine": "2ZR-FE"
}

→ 404 Not Found
{
  "error": "Vehicle not found"
}
```

### OEM Resolution
```http
POST /api/oem/extract
Content-Type: application/json

{
  "vehicle": { "make": "Honda", "model": "Civic", "year": 2018 },
  "userQuery": "brake pads front",
  "locale": "en-US"
}

→ 200 OK
{
  "partNumber": "45022-S9A-000",
  "cleanSearch": "Honda Civic 2018 brake pads front OEM 45022-S9A-000",
  "translated": "",
  "confidence": 0.92
}
```

### Marketplace Search (+ Optional Vetting)
```http
GET /api/amazon/search?searchClean=Honda%20Civic%202018%20brake%20pads&make=Honda&model=Civic&year=2018&page=1

→ 200 OK
[
  {
    "title": "Genuine Honda Brake Pads 45022-S9A-000",
    "priceValue": 89.99,
    "currency": "USD",
    "link": "https://amazon.com/dp/B001EXAMPLE",
    "source": "amazon",
    "isMatch": true,
    "confidence": 0.95,
    "matchedOEM": "45022-S9A-000"
  }
]
```

### AliExpress Search
```http
GET /api/aliexpress/search?searchClean=Honda%20Civic%202018%20brake%20pads&make=Honda&model=Civic&year=2018&page=1

→ 200 OK
[
  {
    "title": "Honda Civic Brake Pads Set 45022-S9A-000 Front Disc",
    "priceValue": 67.50,
    "currency": "USD",
    "link": "https://aliexpress.com/item/1234567890",
    "source": "aliexpress",
    "isMatch": true,
    "confidence": 0.92,
    "matchedOEM": "45022-S9A-000"
  }
]
```

### Health Check
```http
GET /health

→ 200 OK
{
  "ok": true,
  "services": { "amazon": "enabled", "ebay": "enabled", "temu": "enabled", "aliexpress": "enabled", "gov": "enabled" },
  "timestamp": "2025-09-19T08:00:00.000Z"
}
```

## Environment & Flags

**OpenAI Control:**
- `OPENAI_ENABLED` — Enable Stage 1 OEM resolution (default: true)
- `OPENAI_VETTING_ENABLED` — Enable Stage 2 vetting (default: true)  
- `OPENAI_MODE` — `mock|live|recorded` (default: mock in dev/CI)

**Marketplace Control:**
- `MARKET_AMAZON_ENABLED`, `MARKET_EBAY_ENABLED`, `MARKET_TEMU_ENABLED`, `MARKET_ALI_EXPRESS_ENABLED`

**GOV IL Vehicle Control:**
- `GOV_API_ENABLED` — Enable Israeli vehicle lookup (default: true)
- `GOV_API_BASE_URL` — GOV data API endpoint (default: https://data.gov.il/api/3/action/datastore_search)
- `GOV_RESOURCE_ID` — GOV dataset resource ID (default: 053cea08-09bc-40ec-8f7a-156f0677aff3)

**API Keys Required:**
- `OPENAI_API_KEY`, `AMAZON_RAPIDAPI_KEY`, `EBAY_RAPIDAPI_KEY`, `TEMU_RAPIDAPI_KEY`, `MARKET_ALI_EXPRESS_API_KEY`
- Logs automatically redact secrets/keys

## Security & Privacy

**VIN Handling:**
- VIN is optional input; **never logged or returned** in responses
- Internally hashed only (SHA256 truncated to 16 chars) when needed
- Raw VIN never appears in logs, prompts, or API responses

**Structured Logging:**
- All requests have correlation IDs for tracing
- Automatic secret/PII redaction in all log output
- Request/response boundaries logged with latency metrics

## Testing & Smoke

```bash
# Unit + Integration tests
npm test

# E2E scenarios with fixtures  
npm run test:e2e

# Coverage analysis
npm run test:coverage

# System smoke tests (all endpoints)
node scripts/smoke-e2e.js
```

**Test Strategy:**
- **Deterministic** — Fixtures enable repeatable testing without external API calls
- **VIN Privacy** — All tests verify raw VIN never exposed
- **Manager-First** — OpenAI logic tested at Manager boundary with mocked Service transport

## Rollout (flags-first)

**Phase 1:** Start with `OPENAI_ENABLED=true`, `OPENAI_VETTING_ENABLED=false`
- Validate Stage 1 OEM resolution accuracy and latency
- Monitor confidence distribution and cache hit rates

**Phase 2:** Enable vetting per provider: `OPENAI_VETTING_ENABLED=true`
- Gradually enable by marketplace (Amazon → eBay → Temu)
- Monitor precision/recall on `isMatch` predictions
- Track toy/replica filtering effectiveness

**KPIs:** OEM accuracy ≥95%, vetting precision ≥90%, p95 latency <2s
