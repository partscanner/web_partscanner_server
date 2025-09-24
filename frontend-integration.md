# Frontend Integration — carParts Backend

## Base URL & Port
- **Base URL**: `http://localhost:${PORT}` (PORT from env; default **3001**)
- **API Mounts**:
  - `/api/oem`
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

## 2. GET /api/gov/vehicle/{carNumber}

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

## 3. GET /api/{amazon|ebay|temu|aliexpress}/search

**Query Parameters:**
- `searchClean` (required): Clean search phrase from Stage 1
- `oemNumbers[]` (optional): Array of OEM numbers for matching  
- `page` (optional): Page number 1-5, default 1
- `country` (optional): Country code (US/UK/CA/DE), default US
- **Vehicle context (optional, enables vetting):**
  - `make`, `model`, `year`, `engine`, `vin`

**Response (200 OK) - Array:**
```json
[
  {
    "title": "Genuine Kia Turbo Core 28231-2F000 for Sportage",
    "priceValue": 245.99,
    "currency": "USD", 
    "image": "https://example.com/image.jpg",
    "link": "https://amazon.com/dp/B001EXAMPLE",
    "source": "amazon",
    "priceDisplay": "$245.99",
    "sellerName": "Kia OEM Parts",
    "sellerRating": 4.8,
    "condition": "new",
    "shippingCost": 12.50,
    "deliveryEstimate": "2-3 business days",
    "isMatch": true,
    "confidence": 0.95,
    "matchedOEM": "28231-2F000"
  }
]
```

**DTO Fields (All Nullable):**
| Field | Type | Description |
|-------|------|-------------|
| `title` | `string\|null` | Product title |
| `priceValue` | `number\|null` | Numeric price for sorting |
| `currency` | `string\|null` | Currency code (USD, EUR, etc.) |
| `image` | `string\|null` | Product image URL |
| `link` | `string\|null` | Product page URL |
| `source` | `string` | Provider name (amazon/ebay/temu/aliexpress) |
| `priceDisplay` | `string\|null` | Formatted price string |
| `sellerName` | `string\|null` | Seller/store name |
| `sellerRating` | `number\|null` | Seller rating (0.0-5.0) |
| `condition` | `string\|null` | Item condition (new/used/refurbished) |
| `shippingCost` | `number\|null` | Numeric shipping cost |
| `deliveryEstimate` | `string\|null` | Estimated delivery time |
| `isMatch` | `boolean\|null` | AI vetting result |
| `confidence` | `number\|null` | Match confidence (0.00-1.00) |
| `matchedOEM` | `string\|null` | OEM found in title/description |

**Notes:**
- **DTO is identical across all providers** (amazon/ebay/temu/aliexpress)
- If vetting OFF or no vehicle context: `isMatch/confidence/matchedOEM` are `null`
- `priceValue` is numeric for client-side sorting; `priceDisplay` for UI display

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

### Marketplace Search (with Vetting)
```bash
curl "http://localhost:3001/api/amazon/search?searchClean=Honda%20Civic%202018%20brake%20pads&make=Honda&model=Civic&year=2018&page=1"
```

### Marketplace Search (no Vetting)
```bash  
curl "http://localhost:3001/api/ebay/search?searchClean=brake%20pads%20ceramic&page=1"
```

### AliExpress Search (with Vetting)
```bash
curl "http://localhost:3001/api/aliexpress/search?searchClean=Honda%20Civic%202018%20brake%20pads%20OEM&oemNumbers[]=45022-S9A-000&make=Honda&model=Civic&year=2018&page=1&country=US"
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
