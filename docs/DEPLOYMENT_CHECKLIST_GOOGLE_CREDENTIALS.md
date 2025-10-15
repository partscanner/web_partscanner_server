# Deployment Checklist: Google Credentials Inline JSON

## ✅ Changes Summary

**Branch**: `feat/google-credentials-inline-json`  
**Commit**: `783b8aa`

### Files Modified
- ✅ `src/services/GoogleTranslatorService.js` - Main translation service
- ✅ `src/utils/translation.js` - Translation utilities
- ✅ `src/services/EbayService.official.js` - eBay Hebrew translation
- ✅ `docs/GOOGLE_CREDENTIALS_JSON.md` - Comprehensive documentation

### Test Status
- ✅ All 25 tests pass in `GoogleTranslatorService.test.js`
- ✅ Backward compatibility verified
- ✅ No linter errors

---

## 🚀 Render Deployment Steps

### Step 1: Prepare Credentials

1. **Get your service account JSON** (if you don't have it already):
   ```bash
   # Option A: From GCP Console
   # 1. Go to IAM & Admin → Service Accounts
   # 2. Find your service account
   # 3. Click "Keys" → "Add Key" → "Create new key" → JSON
   # 4. Download the JSON file
   
   # Option B: Convert existing file to single line
   cat /path/to/service-account-key.json | jq -c .
   ```

2. **Copy the entire JSON output** (it should be one long line)

### Step 2: Update Render Environment Variables

1. **Log into Render** and go to your service

2. **Navigate to Environment** tab

3. **Update/Add these variables**:

   | Variable | Value | Notes |
   |----------|-------|-------|
   | `GOOGLE_TRANSLATE_ENABLED` | `true` | Enable translation |
   | `GOOGLE_TRANSLATE_PROJECT_ID` | `your-project-id` | From GCP console |
   | `GOOGLE_APPLICATION_CREDENTIALS` | `{"type":"service_account",...}` | **Paste entire JSON as one line** |

   **Important**: 
   - The JSON should be on one line (jq -c does this automatically)
   - Do NOT wrap it in extra quotes
   - Render will handle any necessary escaping

4. **Save** the environment variables

### Step 3: Deploy

1. **Merge to main** (or deploy branch):
   ```bash
   git checkout main
   git merge feat/google-credentials-inline-json
   git push origin main
   ```

2. **Or push branch directly** to trigger deployment:
   ```bash
   git push origin feat/google-credentials-inline-json
   ```

3. **Monitor deployment logs** in Render dashboard

### Step 4: Verify

Once deployed, test the translation endpoint:

```bash
curl -X POST https://your-app.onrender.com/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "KIA",
    "model": "SPORTAGE",
    "year": "2017",
    "engine": "G4FJ",
    "userQuery": "בלמים"
  }'
```

**Expected**: Hebrew query should be translated to "brakes" and results returned.

---

## 🔍 Verification Checklist

After deployment, check:

- [ ] Service starts without errors
- [ ] Logs show: `google-translator:using-inline-json-credentials`
- [ ] `/api/marketplaces` accepts Hebrew queries
- [ ] Translation to English works (check telemetry.translatedUsed = true)
- [ ] Amazon/eBay results include Hebrew titles (titleHebrew field)

---

## 🔧 Troubleshooting

### Issue: "google-translator:unavailable"

**Symptom**: Logs show translation service not configured

**Solution**:
```bash
# Verify env vars in Render dashboard
1. Check GOOGLE_TRANSLATE_ENABLED=true
2. Check GOOGLE_TRANSLATE_PROJECT_ID is set
3. Check GOOGLE_APPLICATION_CREDENTIALS contains valid JSON
4. Try: echo $GOOGLE_APPLICATION_CREDENTIALS | jq . (in Render shell)
```

### Issue: "Method doesn't allow unregistered callers"

**Symptom**: 403 error from Google Cloud

**Solution**:
1. Verify the JSON is correctly formatted (no extra escaping)
2. Ensure Cloud Translation API is enabled in GCP
3. Check service account has "Cloud Translation API User" role
4. Verify project ID matches the one in the JSON

### Issue: "Unexpected token" or JSON parse error

**Symptom**: Error parsing credentials

**Solution**:
1. Ensure the JSON is on one line (use `jq -c .`)
2. Check for any newlines in the private_key field (should be `\n`, not actual newlines)
3. Verify no extra quotes around the JSON in Render
4. Try setting the variable via Render CLI instead of web UI

---

## 🔄 Rollback Plan

If something goes wrong:

### Option 1: Use file path (if possible in Render)
```bash
# Upload service account JSON file to Render
# Update env var to file path
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

### Option 2: Disable translation temporarily
```bash
GOOGLE_TRANSLATE_ENABLED=false
```

### Option 3: Revert code
```bash
git revert 783b8aa
git push origin main
```

---

## 📋 Post-Deployment Tasks

After successful deployment:

- [ ] Update team documentation with new credential format
- [ ] Archive old credential file securely
- [ ] Set calendar reminder to rotate credentials (every 90 days)
- [ ] Monitor Google Cloud Translation API quota usage
- [ ] Consider setting up alerts for quota limits

---

## 🔐 Security Reminders

- ✅ Never commit credentials to git
- ✅ Use Render's environment variable encryption
- ✅ Rotate service account keys regularly
- ✅ Use least-privilege IAM roles
- ✅ Monitor API usage for anomalies

---

## 📞 Support

If you encounter issues:

1. Check Render logs: `Logs` tab in dashboard
2. Check application logs: Look for `google-translator:*` messages
3. Review documentation: `docs/GOOGLE_CREDENTIALS_JSON.md`
4. Test locally first with same JSON format

---

## ✅ Final Checklist

Before marking as complete:

- [ ] Code merged to main branch
- [ ] Render environment variables updated
- [ ] Deployment successful (no errors in logs)
- [ ] Translation endpoint tested with Hebrew input
- [ ] Results include Hebrew titles
- [ ] Team notified of new credential format
- [ ] Documentation updated

---

**Status**: Ready for deployment 🚀

**Next Steps**: Follow Step 1-4 above to deploy to Render.

