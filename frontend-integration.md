# Frontend Integration — carParts Backend

## Base URL & Port
- **Base URL**: `http://localhost:${PORT}` (PORT from env; default **3001**)
- **API Mounts**:
  - `/api/oem`
  - `/api/marketplaces` (**NEW: Aggregated Search**)
  - `/api/amazon`
  - `/api/ebay`
  - `/api/temu`
  - `/api/aliexpress`
  - `/api/gov`
  - `/health`

## 1. POST /api/oem/extract

**Request Body (JSON):**
```json
{
  "manufacturer": "Kia",
  "model": "Sportage", 
  "year": 2017,
  "engine": "2.0 CRDi",
  "vin": "KNAFX4A61F5123456",
  "userQuery": "turbo core"
}
```

**Response (200 OK):**
```json
{
  "partNumber": "28231-2F000",
  "cleanSearch": "Kia Sportage 2017 turbo core OEM 28231-2F000",
  "translated": "טורבו קוֹר — turbo core",
  "confidence": 0.93
}
```

**Field Details:**
- `manufacturer` (required): Vehicle manufacturer name
- `model` (required): Vehicle model name  
- `year` (required): Vehicle year (1990-2027)
- `engine` (optional): Engine specification (≤100 chars)
- `vin` (optional): 12-17 chars, no I/O/Q, improves accuracy
- `userQuery` (required): Part search query (2-200 chars)

**Notes:**
- VIN improves accuracy but **never** included in responses
- Hebrew queries auto-detected; `translated` field populated
- `partNumber` is `null` for unknown/invalid parts

---

## 2. POST /api/marketplaces (Aggregated Search) ⭐ NEW

**Request Body (JSON):**
```json
{
  "maker": "KIA",
  "model": "SPORTAGE", 
  "year": 2017,
  "engine": "G4FJ",
  "userQuery": "oil pump"
}
```

**Response (200 OK):**
```json
{
  "cleanSearch": "KIA SPORTAGE 2017 oil pump G4FJ",
  "translated": "oil pump",
  "results": {
    "amazon": [
      {
        "url": "https://amazon.com/dp/B08EXAMPLE",
        "title": "Kia Sportage 2017 Oil Pump Genuine OEM",
        "image": "https://example.com/image.jpg",
        "price": 124.99,
        "currency": "USD",
        "source": "amazon"
      }
    ],
    "ebay": [
      {
        "url": "https://ebay.com/itm/123456789",
        "title": "OEM Oil Pump Kia Sportage 2017-2019", 
        "image": "https://example.com/image2.jpg",
        "price": 98.50,
        "currency": "USD",
        "source": "ebay"
      }
    ],
    "temu": [],
    "aliexpress": [],
    "madeinchina": [
      {
        "url": "https://madeinchina.com/product/example",
        "title": "Kia Sportage Oil Pump Assembly 2017",
        "image": "https://example.com/image3.jpg", 
        "price": 75.00,
        "currency": "USD",
        "source": "madeinchina"
      }
    ]
  }
}
```

**Field Details:**
- `maker` (required): Vehicle manufacturer (max 50 chars)
- `model` (required): Vehicle model (max 50 chars)
- `year` (required): Vehicle year (1990-2027)
- `userQuery` (required): Part search query (2-200 chars, Hebrew OK)
- `subModel` (optional): Sub-model specification (max 50 chars)
- `engine` (optional): Engine code (max 100 chars)

**Response Structure:**
- `cleanSearch`: AI-generated marketplace-optimized search query
- `translated`: English translation if userQuery was Hebrew
- `results`: Object with arrays per provider (max 10 items each)
  - `amazon[]`: Amazon marketplace results
  - `ebay[]`: eBay marketplace results  
  - `temu[]`: Temu marketplace results
  - `aliexpress[]`: AliExpress marketplace results
  - `madeinchina[]`: Made-in-China marketplace results

**Item Structure (All providers):**
- `url` (string): Direct product URL (**required**)
- `title` (string): Product title
- `image` (string|null): Product image URL
- `price` (number|null): Numeric price value
- `currency` (string): Currency code (USD, EUR, etc.)
- `source` (string): Provider name
- `raw` (object|undefined): Optional raw provider data

**Privacy & Security:**
- **VIN is explicitly NOT accepted** - removed for privacy protection
- All searches use clean, anonymized vehicle data only
- No personal identifiers processed or stored

**Provider Control (Environment Flags):**
- `MARKET_AMAZON_ENABLED=true|false` (default: true)
- `MARKET_EBAY_ENABLED=true|false` (default: true)  
- `MARKET_TEMU_ENABLED=true|false` (default: false)
- `MARKET_ALI_EXPRESS_ENABLED=true|false` (default: false)
- `MARKET_MADE_IN_CHINA_ENABLED=true|false` (default: true)
- `OEM_SEARCH_ENABLED=false` (OEM extraction disabled for clean search only)

**Notes:**
- Disabled providers return empty arrays `[]`
- Hebrew queries auto-translated to English
- Uses OpenAI for intelligent search term generation
- Runs marketplace queries in parallel for speed
- No VIN processing - privacy-first design

---

## 3. GET /api/gov/vehicle/{carNumber}

**Path Parameters:**
- `carNumber` (required): Israeli vehicle license number (7-8 digits)

**Response (200 OK):**
```json
{
  "licenseNumber": "1234567",
  "manufacturer": "TOYOTA",
  "model": "COROLLA",
  "year": 2016,
  "color": "WHITE",
  "vin": "JTDBU4EE9B9123456",
  "engine": "2ZR-FE"
}
```

**Response (404 Not Found):**
```json
{
  "error": "Vehicle not found"
}
```

**Field Details:**
- `licenseNumber` (string): Original license number
- `manufacturer` (string): Vehicle manufacturer name
- `model` (string): Vehicle model name
- `year` (number): Vehicle manufacture year
- `color` (string): Vehicle color (may be in Hebrew)
- `vin` (string): Vehicle identification number
- `engine` (string): Engine specification/code

**Notes:**
- License number must be 7-8 digits only
- Data sourced from Israeli Government open data
- All fields are nullable if data not available
- Color may be returned in Hebrew from source data

---

## 4) GET /health

**Response (200 OK):**
```json
{
  "ok": true,
  "services": {
    "amazon": "enabled",
    "ebay": "enabled", 
    "temu": "disabled",
    "aliexpress": "enabled",
    "gov": "enabled"
  },
  "timestamp": "2025-09-19T12:00:00.000Z"
}
```

**Notes:** Returns service availability without secrets or detailed diagnostics.

---

## Flags & Visible Behavior

| Flag State | OEM Extract Behavior | Marketplace Vetting Behavior |
|------------|---------------------|------------------------------|
| `OPENAI_ENABLED=false` | Fallback response: `partNumber: null, confidence: 0.00` | Vetting fields remain `null` |
| `OPENAI_VETTING_ENABLED=false` | Normal OEM resolution | Vetting fields remain `null` |
| No vehicle context in search | N/A | Vetting skipped, fields `null` |

**Flag Combinations:**
- **Both ON + Vehicle context**: Full AI pipeline (Stage 1 + Stage 2)
- **OEM ON, Vetting OFF**: OEM resolution only, no marketplace filtering
- **Both OFF**: Deterministic fallbacks, no AI calls

---

## Examples

### Vehicle Lookup
```bash
curl "http://localhost:3001/api/gov/vehicle/1234567"
```

### OEM Extraction
```bash
curl -X POST http://localhost:3001/api/oem/extract \
  -H "Content-Type: application/json" \
  -d '{
    "manufacturer": "Honda",
    "model": "Civic", 
    "year": 2018,
    "userQuery": "brake pads front"
  }'
```

### Aggregated Marketplace Search ⭐ NEW
```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "KIA",
    "model": "SPORTAGE",
    "year": 2017,
    "engine": "G4FJ", 
    "userQuery": "oil pump"
  }'

# Expected Response:
{
  "cleanSearch": "KIA SPORTAGE 2017 oil pump G4FJ",
  "translated": "oil pump",
  "results": {
    "amazon": [],
    "ebay": [],
    "temu": [],
    "aliexpress": [],
    "madeinchina": []
  },
  "errors": {
    "temu": "disabled",
    "aliexpress": "disabled"
  },
  "reqId": "uuid-string"
}
```


### Health Check
```bash
curl http://localhost:3001/health
```

---

## Error Responses

**Validation Error (400):**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request parameters",
    "details": {
      "errors": [
        {
          "field": "manufacturer", 
          "message": "Required",
          "received": "undefined"
        }
      ]
    },
    "timestamp": "2025-09-19T12:00:00.000Z"
  }
}
```

**Service Unavailable (503):**
```json
{
  "error": {
    "code": "UPSTREAM_ERROR", 
    "message": "Amazon API request failed",
    "timestamp": "2025-09-19T12:00:00.000Z"
  }
}
```

**Rate Limited (429):**
```json
{
  "error": {
    "code": "UPSTREAM_RATE_LIMITED",
    "message": "API rate limit exceeded",
    "timestamp": "2025-09-19T12:00:00.000Z"
  }
}
```
