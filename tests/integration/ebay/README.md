# eBay Official API Integration Tests

This directory contains comprehensive integration tests for the **Official eBay Developer Program APIs**, including OAuth 2.0 Client Credentials flow and Buy/Browse API access.

## 🎯 Test Coverage

### OAuth 2.0 Client Credentials Flow
- Token minting with production credentials
- Basic Auth header construction
- Scope validation and token caching
- Error handling for credential issues

### Buy/Browse API Integration  
- Item search with proper headers
- Localization support (Israel context)
- Delivery country filtering
- Response structure validation

### Israel Shipping Analysis
- Non-invasive shipping capability confirmation
- Item details fetching for shipping regions
- Shipping decision logic validation

### Route Integration
- `/api/marketplaces` endpoint stability
- eBay service error handling
- API contract validation

## 🔧 Required Environment Variables

Add these to your `.env` file for live testing:

```bash
# eBay Official API Credentials (Production)
EBAY_CLIENT_ID=<your-production-app-id>
EBAY_CLIENT_SECRET=<your-production-cert-id>

# eBay API Configuration
EBAY_MARKETPLACE_ID=EBAY_US
EBAY_DELIVERY_COUNTRY=IL
EBAY_LANGUAGE=he-IL

# Network Configuration
EBAY_TIMEOUT_MS=15000
EBAY_RETRIES=2
EBAY_TARGET_ITEMS=15
EBAY_MAX_CONCURRENT=10

# Feature Flag
MARKET_EBAY_ENABLED=true
```

## 🚀 Running eBay Tests

### Run All eBay Tests with Report Generation
```bash
# Complete eBay test suite with automatic failure analysis
npm run test:ebay:ci
```

### Run eBay Tests Only (JSON Output)
```bash
# Generate JSON results for eBay tests only
npm run test:ebay:json
```

### Run Specific eBay Test File
```bash
# Run individual test file
NODE_OPTIONS=--experimental-vm-modules npx jest tests/integration/ebay/ebay-official-api.test.js --runInBand --verbose
```

### Generate eBay Test Report Manually
```bash
# Generate report from existing results
node ./scripts/jest-report-ebay-to-md.js
```

## 📄 Generated Reports

### Success Report
When all tests pass: `./tmp/jest-results-ebay.md` with:
- ✅ Test execution summary
- 🔧 Environment configuration status  
- 📊 Performance metrics
- 🎉 Success confirmation

### Failure Report
When tests fail: `./tmp/jest-results-ebay.md` with:
- ❌ Detailed failure analysis
- 🔐 OAuth/credential diagnostics
- 🏪 Browse API error categorization
- 🛠️ Troubleshooting guide with specific eBay solutions

## 🛡️ Security & Privacy

- **Credentials**: Always masked in logs (show only last 4 characters)
- **Tokens**: Never logged in full, only masked references
- **Network**: No sensitive data in network logs or reports

## 🧪 Test Architecture

### ESM-Compatible
- Uses `import` syntax throughout
- Imports `{ jest }` from `@jest/globals`
- No CommonJS `require()` usage

### Non-Invasive
- Tests only read/query APIs, no mutations
- Safe for production credential testing
- Graceful degradation when credentials unavailable

### Official API Only
- Direct integration with `api.ebay.com`
- No RapidAPI or third-party proxies
- Follows eBay Developer Program specifications exactly

## 🚨 Common Issues & Solutions

### OAuth Failures (`invalid_client`)
- **Cause**: Credentials not activated for production
- **Solution**: Contact eBay Developer Support for credential activation

### Browse API 403 Errors
- **Cause**: Missing Browse API scope permissions
- **Solution**: Update app permissions in eBay Developer Account

### Network Timeouts
- **Cause**: Slow connectivity to eBay APIs
- **Solution**: Increase `EBAY_TIMEOUT_MS` in environment

### Missing Test Results
- **Cause**: Jest JSON output not generated
- **Solution**: Run `npm run test:ebay:json` before report generation

## 📚 References

- [eBay Developer Program](https://developer.ebay.com/)
- [OAuth 2.0 Client Credentials](https://developer.ebay.com/api-docs/static/oauth-client-credentials-grant.html)
- [Buy Browse API](https://developer.ebay.com/api-docs/buy/browse/overview.html)
- [eBay API Headers](https://developer.ebay.com/api-docs/static/rest-request-components.html#headers)
