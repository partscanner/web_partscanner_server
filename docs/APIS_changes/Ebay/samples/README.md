# eBay API Smoke Test Samples

This directory contains sample responses from manual smoke tests of the eBay Official API integration.

## Directory Structure

```
samples/
├── README.md (this file)
├── high-match-query.json          # High match rate query (early stop expected)
├── low-match-query.json           # Low match rate query (exhaust list)
├── niche-query.json               # Niche/specialized part query
└── smoke-test-commands.md         # curl commands for manual testing
```

## Sample Metadata

Each JSON file should include:
- Request timestamp
- Request parameters (maker, model, year, engine, userQuery)
- Response status code
- Number of items returned
- Telemetry data
- First 3 items (full detail)

## Privacy Note

All samples have been sanitized:
- API keys redacted
- Personal identifiable information removed
- Seller usernames anonymized where appropriate

