# Environment Setup for eBay Phase 4 Testing

## Required Environment Variables

Create or update your `.env` file in the project root with the following configuration:

```bash
# eBay Service Configuration
MARKET_EBAY_ENABLED=true
EBAY_CLIENT_ID=<your_ebay_client_id>
EBAY_CLIENT_SECRET=<your_ebay_client_secret>
EBAY_MARKETPLACE_ID=EBAY_US
EBAY_DELIVERY_COUNTRY=IL
EBAY_LANGUAGE=he-IL
EBAY_TIMEOUT_MS=10000
EBAY_RETRIES=2

# Google Translate Configuration (Required for Hebrew titles)
GOOGLE_TRANSLATE_ENABLED=true
GOOGLE_TRANSLATE_PROJECT_ID=<your_project_id>
GOOGLE_APPLICATION_CREDENTIALS=<path_to_service_account_json>

# Optional: Debugging
MARKET_DEBUG=true
```

## Service Constants (Hardcoded)

The following are configured in `src/services/EbayService.official.js`:

- `TARGET_ITEMS=15` - Maximum items to return
- `MAX_CONCURRENT=10` - Parallel detail fetch batch size

## Validation Checklist

Before running tests, verify:

- [ ] eBay OAuth credentials are valid and have Buy/Browse API access
- [ ] Google Cloud project has Translation API enabled
- [ ] Service account JSON file exists at specified path
- [ ] Service account has Translation API permissions
- [ ] Rate limits are understood (eBay: 5000 calls/day for sandbox)

## Test Environment

For Phase 4 testing, we recommend:

- **eBay Environment**: Production (sandbox has limited shipping metadata)
- **Marketplace**: EBAY_US (best international shipping data)
- **Delivery Country**: IL (Israel)
- **Language**: he-IL (Hebrew for localization testing)

