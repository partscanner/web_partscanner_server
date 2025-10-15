# Google Cloud Credentials - JSON Format Support

## Overview

As of this update, the application now supports **inline JSON credentials** for Google Cloud Translation API, in addition to the traditional file path method. This is particularly useful for deployment platforms like Render, Heroku, Railway, etc., where providing credential files can be challenging.

## Environment Variable: `GOOGLE_APPLICATION_CREDENTIALS`

### New Behavior (Backward Compatible)

The `GOOGLE_APPLICATION_CREDENTIALS` environment variable can now contain **either**:

1. **Inline JSON** (new): The entire service account key JSON, serialized in one line
2. **File path** (legacy): Path to the service account JSON file

The system automatically detects which format is being used:
- If the value can be parsed as JSON → treated as inline credentials
- If JSON parsing fails → treated as file path (legacy behavior)

### Example: Inline JSON Format

```bash
# Export the entire JSON as a single-line string
export GOOGLE_APPLICATION_CREDENTIALS='{"type":"service_account","project_id":"your-project","private_key_id":"...","private_key":"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n","client_email":"...","client_id":"...","auth_uri":"https://accounts.google.com/o/oauth2/auth","token_uri":"https://oauth2.googleapis.com/token","auth_provider_x509_cert_url":"https://www.googleapis.com/oauth2/v1/certs","client_x509_cert_url":"..."}'
```

### Example: File Path Format (Legacy)

```bash
# Traditional file path (still supported)
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account-key.json
```

## Files Updated

The following files now support both credential formats:

1. **`src/services/GoogleTranslatorService.js`**
   - Main translation service
   - Used by `/api/marketplaces` endpoint

2. **`src/utils/translation.js`**
   - Translation utility functions
   - `translateText()`, `batchTranslate()`, and related functions

3. **`src/services/EbayService.official.js`**
   - eBay-specific translation for Hebrew titles
   - Uses same credential logic

## Implementation Details

All three files use the same pattern for credential initialization:

```javascript
const translateConfig = {
  projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
};

const credsEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (credsEnv) {
  try {
    // Attempt to parse as JSON (for inline credentials)
    const credentials = JSON.parse(credsEnv);
    translateConfig.credentials = credentials;
  } catch (parseError) {
    // Not JSON, treat as file path (backward compatibility)
    translateConfig.keyFilename = credsEnv;
  }
}

const translate = new Translate(translateConfig);
```

## Deployment to Render

When deploying to Render (or similar platforms):

1. **Copy your service account JSON**:
   ```bash
   cat /path/to/service-account-key.json | jq -c .
   ```
   
2. **Set the environment variable in Render**:
   - Go to your service → Environment
   - Add `GOOGLE_APPLICATION_CREDENTIALS`
   - Paste the entire JSON as a single line (no newlines except in the private key)

3. **Required environment variables**:
   ```bash
   GOOGLE_TRANSLATE_ENABLED=true
   GOOGLE_TRANSLATE_PROJECT_ID=your-project-id
   GOOGLE_APPLICATION_CREDENTIALS={"type":"service_account",...}
   ```

## Backward Compatibility

✅ **No breaking changes**: Existing deployments using file paths will continue to work unchanged.

If you're currently using:
```bash
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

This will continue to work exactly as before. No action required.

## Testing

All existing tests pass with this change. The mock provider system used in tests is unaffected.

Run the test suite:
```bash
npm test -- tests/services/GoogleTranslatorService.test.js
```

## Security Notes

⚠️ **Important**: When using inline JSON credentials:
- Never commit the JSON to version control
- Use environment variable management tools provided by your deployment platform
- Rotate credentials regularly
- Use the principle of least privilege (service account with minimal required permissions)

## Troubleshooting

### Issue: "Method doesn't allow unregistered callers"

This means the credentials are not being parsed correctly or are invalid.

**Solution**:
1. Verify the JSON is valid: `echo $GOOGLE_APPLICATION_CREDENTIALS | jq .`
2. Ensure no extra quotes or escaping issues
3. Check that `GOOGLE_TRANSLATE_PROJECT_ID` matches the project in the JSON
4. Verify the service account has "Cloud Translation API User" role

### Issue: Translation not working after deployment

**Checklist**:
- [ ] `GOOGLE_TRANSLATE_ENABLED=true`
- [ ] `GOOGLE_TRANSLATE_PROJECT_ID` is set
- [ ] `GOOGLE_APPLICATION_CREDENTIALS` contains valid JSON or file path
- [ ] Google Cloud Translation API is enabled in your GCP project
- [ ] Service account has appropriate IAM permissions

## Migration Guide

### From file path to inline JSON:

1. **Read your current credential file**:
   ```bash
   cat /path/to/service-account-key.json | jq -c .
   ```

2. **Copy the output** (entire JSON on one line)

3. **Update your environment**:
   ```bash
   # Remove old file path
   unset GOOGLE_APPLICATION_CREDENTIALS
   
   # Set new inline JSON
   export GOOGLE_APPLICATION_CREDENTIALS='{"type":"service_account",...}'
   ```

4. **Verify it works**:
   ```bash
   npm test -- tests/services/GoogleTranslatorService.test.js
   ```

## Related Files

- `src/services/GoogleTranslatorService.js` - Main translation service
- `src/utils/translation.js` - Translation utilities
- `src/services/EbayService.official.js` - eBay Hebrew translation
- `tests/services/GoogleTranslatorService.test.js` - Test suite

## Change History

- **2025-10-15**: Added support for inline JSON credentials while maintaining backward compatibility with file paths

