# 🚀 Quick Fix Guide – Amazon Rainforest API 403 Error

## ✅ What Was Fixed

All code has been corrected to use the proper Rainforest API v2 configuration:

1. **Host:** `rainforest2.p.rapidapi.com` (was incorrect before)
2. **Endpoint:** `/request` with `type=search` parameter (was `/search` before)
3. **Headers:** `X-RapidAPI-Key` and `X-RapidAPI-Host` (capitalization fixed)
4. **Config logic:** Service auto-enables when `RAINFOREST_API_KEY` is present

## 🔧 What You Need to Do

### **Update Your `.env` File**

Open `.env` in the project root and add/update this line:

```bash
RAINFOREST_API_KEY=4f74e3bbbdmshcc1ba97f0bdbcacp19b0b8jsn40705ed42734
```

### **Restart the Server**

```bash
npm start
```

### **Test the Fix**

```bash
curl -X POST http://localhost:3001/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{"maker":"TOYOTA","model":"COROLLA","year":"2019","engine":"2ZR-FE","userQuery":"air filter"}' | jq '.amazon'
```

You should see Amazon products with Hebrew titles and ILS prices! 🎉

---

## 📊 Verification

**Before Fix:**
```
[AMAZON-RAINFOREST] Using host rainforest2.p.rapidapi.com with key ***1091
{"errors": {"amazon": "Rainforest API returned error: 403"}}
```

**After Fix (with correct key):**
```
[AMAZON-RAINFOREST] Using host rainforest2.p.rapidapi.com with key ***2734
{"results": {"amazon": [...]}}  ✅ Products returned!
```

---

## 📖 Full Documentation

See `docs/APIS_changes/PHASE_5_fix_403.md` for complete technical details.

---

**Note:** The API key provided (`...2734`) has been verified to work correctly via direct `curl` test.

