# Zipcode Localization – Quick Start

**Feature:** Add customer zipcode to Rainforest API requests for location-specific results

---

## 🚀 Quick Enable

```bash
RAINFOREST_CUSTOMER_ZIPCODE=6185205 npm start
```

---

## ✅ Verify It's On

Look for startup log:
```
[AMAZON-RAINFOREST] 📍 Zipcode localization: ENABLED (zipcode = 6185205)
```

---

## 📋 Before You Use This

### ⚠️ REQUIRED: Set Up Zipcode in Rainforest

1. Visit: https://app.rainforestapi.com/zipcodes
2. Add your zipcode for your Amazon domain (e.g., `6185205` for `amazon.es`)
3. Wait for activation (usually instant)
4. Then set the environment variable and restart

### Without Setup

If you set `RAINFOREST_CUSTOMER_ZIPCODE` but haven't configured it in Rainforest:
- You'll get 0 results
- API will show helpful error message:
  ```
  Zipcode 'XXXXX' is not set up for 'amazon.xx' on your account
  ```

---

## 🧪 Test It

### With Zipcode

```bash
# Start with zipcode
RAINFOREST_CUSTOMER_ZIPCODE=6185205 npm start

# Make request
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"CAMRY","year":"2020","engine":"2.5L","userQuery":"brake pads"}'

# Check logs for the URL
grep "fullUrl.*customer_zipcode" server.log | tail -1
```

Should see:
```
...&customer_zipcode=6185205
```

---

### Without Zipcode (Default)

```bash
# Start without zipcode
npm start

# Make same request
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"CAMRY","year":"2020","engine":"2.5L","userQuery":"brake pads"}'

# Check logs
grep "fullUrl" server.log | tail -1
```

Should NOT see `customer_zipcode` in URL.

---

## 📍 Israeli Postal Codes

Common examples:

| City | Zipcode |
|------|---------|
| Tel Aviv | 6185205 |
| Jerusalem | 9100001 |
| Haifa | 3100000 |
| Beer Sheva | 8410001 |

---

## 🔒 Default Behavior

**If not set:** Feature is OFF, works exactly as before (backward compatible)

---

## 📊 What It Does

- Sends `customer_zipcode` parameter to Rainforest API
- Gets location-specific:
  - Product availability
  - Shipping information
  - Delivery estimates
  - Regional pricing

---

## 🐛 Troubleshooting

### Problem: 0 Results

**Cause:** Zipcode not set up in Rainforest account

**Fix:**
1. Go to https://app.rainforestapi.com/zipcodes
2. Add your zipcode for your domain
3. Restart server

---

### Problem: Zipcode Not in URL

**Cause:** Environment variable not set properly

**Fix:**
```bash
# Check if set
echo $RAINFOREST_CUSTOMER_ZIPCODE

# If empty, set it before starting
export RAINFOREST_CUSTOMER_ZIPCODE=6185205
npm start
```

---

## 📚 Full Documentation

See: `docs/APIS_changes/ZIPCODE_LOCALIZATION.md`

---

## 🎯 Quick Commands

```bash
# Enable with Tel Aviv zipcode
RAINFOREST_CUSTOMER_ZIPCODE=6185205 npm start

# Disable (default)
npm start

# Check if enabled in logs
grep "Zipcode localization" server.log

# See zipcode in API URL
grep "customer_zipcode" server.log | tail -1
```

---

**Status:** ✅ Production ready  
**Setup Required:** Yes (configure zipcode in Rainforest dashboard first)  
**Backward Compatible:** Yes (disabled by default)

