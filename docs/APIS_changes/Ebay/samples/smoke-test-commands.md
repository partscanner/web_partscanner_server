# Manual Smoke Test Commands

## Prerequisites

1. Ensure server is running: `npm start`
2. Set environment variables (see `docs/APIS_changes/Ebay/environment-setup.md`)
3. Verify eBay service is enabled: `MARKET_EBAY_ENABLED=true`

## Test Commands

### Test 1: High Match Query (Early Stop Expected)

**Query**: Common brake pads for popular vehicle

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "HONDA",
    "model": "CIVIC",
    "year": "2018",
    "engine": "R18Z1",
    "userQuery": "brake pads"
  }' | jq '.' > docs/APIS_changes/Ebay/samples/high-match-query.json
```

**Expected Results**:
- Status: 200
- Items: Exactly 15 (early stop)
- Telemetry: `stoppedEarly: true`
- All items: `shipsToIsrael: true`
- Hebrew titles present
- Prices in ILS

---

### Test 2: Low Match Query (Exhaust List)

**Query**: Less common part

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "MAZDA",
    "model": "RX-7",
    "year": "1993",
    "engine": "13B-REW",
    "userQuery": "turbocharger"
  }' | jq '.' > docs/APIS_changes/Ebay/samples/low-match-query.json
```

**Expected Results**:
- Status: 200
- Items: < 15 (list exhausted)
- Telemetry: `stoppedEarly: false`
- Discard reasons populated
- Detail calls: ~50 (all available from search)

---

### Test 3: Niche Query (Vintage/Rare Part)

**Query**: Rare vintage carburetor

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "FORD",
    "model": "MUSTANG",
    "year": "1965",
    "engine": "289",
    "userQuery": "holley carburetor"
  }' | jq '.' > docs/APIS_changes/Ebay/samples/niche-query.json
```

**Expected Results**:
- Status: 200
- Items: Variable (likely < 10)
- Telemetry: `stoppedEarly: false`
- High discard rate (limited IL shipping for vintage parts)
- `discardReasons` showing distribution

---

## Validation Checklist

For each response, verify:

### DTO Structure
- [ ] `results.ebay` exists
- [ ] `results.ebay.items` is an array
- [ ] `results.ebay.items.length` ≤ 15

### Item Fields
- [ ] Each item has `id`, `source`, `url`, `title`
- [ ] Each item has `titleHebrew` (if translation enabled)
- [ ] Each item has `price`, `currency`, `priceILS`
- [ ] Each item has `shipsToIsrael: true`
- [ ] Each item has `shippingStatus` (readable message)
- [ ] Each item has `shippingDetails.filterReason`
- [ ] Each item has `deliveryCountry: "IL"`

### Telemetry
- [ ] `telemetry.detailCallsMade` > 0
- [ ] `telemetry.itemsConfirmed` === items.length
- [ ] `telemetry.itemsDiscarded` + itemsConfirmed === detailCallsMade
- [ ] `telemetry.stoppedEarly` is boolean
- [ ] If `stoppedEarly: true` → `itemsConfirmed: 15`
- [ ] `telemetry.filterEfficiency` is percentage string
- [ ] `telemetry.discardReasons` is object with reason counts

### Currency Conversion
- [ ] If item.currency === "USD": `priceILS ≈ price * 3.4`
- [ ] If item.currency === "ILS": `priceILS === price`

### Hebrew Translation
- [ ] `titleHebrew` is non-empty
- [ ] `titleHebrew` contains Hebrew characters (if translation succeeded)
- [ ] Original `title` remains in English

---

## Alternative: HTTPie Commands

If using HTTPie instead of curl:

```bash
# Test 1
http POST localhost:3001/api/marketplaces \
  maker=HONDA model=CIVIC year=2018 engine=R18Z1 userQuery="brake pads"

# Test 2
http POST localhost:3001/api/marketplaces \
  maker=MAZDA model=RX-7 year=1993 engine=13B-REW userQuery="turbocharger"

# Test 3
http POST localhost:3001/api/marketplaces \
  maker=FORD model=MUSTANG year=1965 engine=289 userQuery="holley carburetor"
```

---

## Troubleshooting

### Empty Results

If `results.ebay.items` is empty but no error:
1. Check `telemetry.discardReasons` — high discard rate expected for IL shipping
2. Verify `EBAY_DELIVERY_COUNTRY=IL` is set
3. Check eBay marketplace has items for that query

### HTTP 503

If service returns 503:
1. Verify eBay credentials: `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`
2. Check OAuth token generation in logs
3. Verify eBay API quota not exceeded

### Missing Hebrew Titles

If `titleHebrew` equals `title`:
1. Check `GOOGLE_TRANSLATE_ENABLED=true`
2. Verify `GOOGLE_APPLICATION_CREDENTIALS` path
3. Check Google Translate API quota
4. Review service logs for translation failures

---

## Sample Output Structure

```json
{
  "status": 200,
  "cleanSearch": "HONDA CIVIC 2018 brake pads R18Z1",
  "results": {
    "ebay": {
      "items": [
        {
          "id": "123456789",
          "source": "ebay",
          "url": "https://www.ebay.com/itm/123456789",
          "title": "Front Brake Pads for Honda Civic 2016-2020",
          "titleHebrew": "רפידות בלם קדמיות להונדה סיוויק 2016-2020",
          "price": 45.99,
          "currency": "USD",
          "priceILS": 156.37,
          "deliveryCountry": "IL",
          "shipsToIsrael": true,
          "shippingStatus": "Confirmed shipping to Israel",
          "shippingDetails": {
            "regionIncluded": ["Worldwide"],
            "regionExcluded": [],
            "filterReason": "WORLDWIDE_SHIPPING"
          },
          "image": "https://i.ebayimg.com/images/...",
          "condition": "New",
          "seller": "auto_parts_pro",
          "fetchedAt": "2025-10-13T10:30:00.000Z",
          "normalizedAt": "2025-10-13T10:30:00.100Z"
        }
      ],
      "telemetry": {
        "detailCallsMade": 18,
        "itemsConfirmed": 15,
        "itemsDiscarded": 3,
        "stoppedEarly": true,
        "filterEfficiency": "83%",
        "discardReasons": {
          "LIMITED_SHIPPING_NO_ISRAEL": 2,
          "FETCH_FAILED": 1
        },
        "searchLatencyMs": 1234,
        "detailsFetchLatencyMs": 5678,
        "normalizationLatencyMs": 89,
        "latencyMs": 7001,
        "phase": 4,
        "service": "ebay_official_api"
      }
    }
  },
  "errors": {},
  "telemetry": {
    "languageDetected": "en",
    "translatedUsed": false,
    "cleanSearch": "HONDA CIVIC 2018 brake pads R18Z1"
  }
}
```

