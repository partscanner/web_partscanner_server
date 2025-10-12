# Phase 1 – Service Commenting & Environment Setup

**Date:** October 12, 2025  
**Purpose:** Comment all existing marketplace service implementations and add new environment variables for the Rainforest and eBay API integrations.

## Summary

This phase prepares the codebase for API migration by:
1. Fully commenting out existing Amazon and eBay RapidAPI service implementations
2. Adding temporary stub exports to maintain backward compatibility during migration
3. Documenting new environment variables required for Rainforest API and Official eBay API

All original code is preserved for rollback capability. No managers or controllers were modified, ensuring system stability during the migration.

## Files Affected

### Modified Files
- `src/services/AmazonService.js` - Original RapidAPI implementation fully commented
- `src/services/EbayService.js` - Original RapidAPI implementation fully commented

### Configuration Files
- `.env` - Requires manual creation/update (see Environment Variables section below)

### Documentation Files
- `docs/APIS_changes/PHASE_1_setup.md` - This file

## Actions Performed

1. ✅ **Commented Amazon Service**
   - Added clear header indicating backup code
   - Commented 100% of original Amazon RapidAPI service code (677 lines)
   - Preserved all imports, exports, and function signatures
   - Added temporary stub exports that throw `SERVICE_UNAVAILABLE` errors during migration
   - Functions maintained: `search()`, `details()`, `health()`

2. ✅ **Commented eBay Service**
   - Added clear header indicating backup code
   - Commented 100% of original eBay RapidAPI service code (641 lines)
   - Preserved all imports, exports, and function signatures
   - Added temporary stub exports that throw `SERVICE_UNAVAILABLE` errors during migration
   - Functions maintained: `search()`, `details()`, `health()`

3. ✅ **Documented Environment Variables**
   - Created comprehensive `.env` template with all required variables
   - Preserved all existing RapidAPI configuration variables
   - Added new Rainforest API variables for Amazon integration
   - Added new Official eBay API variables for eBay integration
   - Documented variable purposes and default values

4. ✅ **Maintained Backward Compatibility**
   - No changes to controllers (`MarketplacesController.js`)
   - No changes to managers (`MarketplacesManager.js`)
   - Service file names remain unchanged
   - Export signatures remain unchanged
   - Import statements in managers continue to work

5. ✅ **Created Documentation**
   - Generated this phase documentation file
   - Included rollback instructions
   - Documented all changes for audit trail

## Environment Variables

### Setup Instructions

Create or update the `.env` file in the project root with the following configuration. The file is protected by `.gitignore` for security.

**Note:** Fill in the API keys for the services you want to enable. Leave them empty to disable services.

```bash
# =============================
# Node Environment
# =============================
NODE_ENV=development
PORT=3001

# =============================
# CORS Configuration
# =============================
ALLOWED_ORIGINS=http://localhost:5173

# =============================
# Feature Flags
# =============================
MARKET_DEBUG=false
OEM_SEARCH_ENABLED=false
QUERY_NORMALIZER_ENABLED=true
EBAY_HEALTHCHECK_ENABLED=false

# =============================
# Amazon (RapidAPI - Legacy - Currently Disabled)
# =============================
MARKET_AMAZON_ENABLED=true
MARKET_AMAZON_API_KEY=
AMAZON_RAPIDAPI_HOST=real-time-amazon-data.p.rapidapi.com
AMAZON_RAPIDAPI_BASE_URL=https://real-time-amazon-data.p.rapidapi.com
AMAZON_TIMEOUT_MS=10000
AMAZON_RETRIES=2
AMAZON_SEARCH_PATH=/search
AMAZON_QUERY_PARAM=query
AMAZON_COUNTRY_PARAM=country
AMAZON_PAGE_PARAM=page
AMAZON_SORT_PARAM=sort
AMAZON_CONDITION_PARAM=condition
AMAZON_SORT_DEFAULT=RELEVANCE
AMAZON_CONDITION_DEFAULT=ALL

# =============================
# Amazon (Rainforest API - New Integration)
# Phase 3 will implement this integration
# =============================
RAINFOREST_API_KEY=
AMAZON_DOMAIN=amazon.com
AMAZON_LANGUAGE=en_US
AMAZON_DELIVERY_COUNTRY=IL
CUSTOMER_LOCATION=Israel
CURRENCY=ILS

# =============================
# eBay (RapidAPI - Legacy - Currently Disabled)
# =============================
MARKET_EBAY_ENABLED=true
EBAY_RAPIDAPI_KEY=
EBAY_RAPIDAPI_HOST=real-time-ebay-data.p.rapidapi.com
EBAY_RAPIDAPI_BASE_URL=https://real-time-ebay-data.p.rapidapi.com
EBAY_TIMEOUT_MS=10000
EBAY_RATELIMIT_MIN_GAP_MS=750
EBAY_MAX_CONCURRENCY=1
EBAY_SEARCH_PATH=/ebay_search
EBAY_SEARCH_QUERY_PARAM=q
EBAY_SEARCH_LIMIT_PARAM=limit

# =============================
# eBay (Official API - New Integration)
# Phase 4 will implement this integration
# =============================
EBAY_CLIENT_ID=
EBAY_CLIENT_SECRET=
EBAY_MARKETPLACE_ID=EBAY_US
EBAY_DELIVERY_COUNTRY=IL
EBAY_LANGUAGE=he-IL

# =============================
# Temu (RapidAPI - Disabled by Default)
# =============================
MARKET_TEMU_ENABLED=false
TEMU_RAPIDAPI_KEY=
TEMU_RAPIDAPI_HOST=temu.p.rapidapi.com
TEMU_RAPIDAPI_BASE_URL=https://temu.p.rapidapi.com
TEMU_TIMEOUT_MS=10000
TEMU_RETRIES=2

# =============================
# AliExpress (RapidAPI - Disabled by Default)
# =============================
MARKET_ALI_EXPRESS_ENABLED=false
MARKET_ALI_EXPRESS_API_KEY=
ALI_EXPRESS_RAPIDAPI_HOST=aliexpress-datahub.p.rapidapi.com
ALI_EXPRESS_RAPIDAPI_BASE_URL=https://aliexpress-datahub.p.rapidapi.com
ALI_EXPRESS_TIMEOUT_MS=10000
ALI_EXPRESS_RETRIES=2

# =============================
# Made-in-China (RapidAPI)
# =============================
MARKET_MADE_IN_CHINA_ENABLED=true
MARKET_MADE_IN_CHINA_API_KEY=
MADE_IN_CHINA_RAPIDAPI_HOST=made-in-china-ecommerce.p.rapidapi.com
MADE_IN_CHINA_RAPIDAPI_BASE_URL=https://made-in-china-ecommerce.p.rapidapi.com
MADE_IN_CHINA_TIMEOUT_MS=10000
MADE_IN_CHINA_RETRIES=2
MIC_SEARCH_PATH=/api/v1/made-in-china/search
MIC_QUERY_PARAM=search
MIC_COUNTRY_PARAM=country
MIC_SORT_PARAM=sort
MIC_CATEGORY_PARAM=category
MIC_COUNTRY_DEFAULT=us
MIC_SORT_DEFAULT=relevance
MIC_CATEGORY_DEFAULT=auto
```

### New Environment Variables

#### Rainforest API (Amazon Replacement)

| Variable | Purpose | Default | Required |
|----------|---------|---------|----------|
| `RAINFOREST_API_KEY` | Rainforest API authentication key | - | Yes (Phase 3) |
| `AMAZON_DOMAIN` | Target Amazon domain | `amazon.com` | No |
| `AMAZON_LANGUAGE` | Language/locale for results | `en_US` | No |
| `AMAZON_DELIVERY_COUNTRY` | Delivery destination country | `IL` | No |
| `CUSTOMER_LOCATION` | Customer location for shipping | `Israel` | No |
| `CURRENCY` | Preferred currency for pricing | `ILS` | No |

#### Official eBay API (eBay Replacement)

| Variable | Purpose | Default | Required |
|----------|---------|---------|----------|
| `EBAY_CLIENT_ID` | eBay OAuth App ID | - | Yes (Phase 4) |
| `EBAY_CLIENT_SECRET` | eBay OAuth App Secret | - | Yes (Phase 4) |
| `EBAY_MARKETPLACE_ID` | Target eBay marketplace | `EBAY_US` | No |
| `EBAY_DELIVERY_COUNTRY` | Delivery destination country | `IL` | No |
| `EBAY_LANGUAGE` | Language for item titles/descriptions | `he-IL` | No |

## Current Service State

Both Amazon and eBay services are currently **non-functional** by design during Phase 1. 

### Behavior
- Calling `AmazonService.search()` → Returns `503 SERVICE_UNAVAILABLE` with message: "Amazon service temporarily disabled during API migration"
- Calling `EbayService.search()` → Returns `503 SERVICE_UNAVAILABLE` with message: "eBay service temporarily disabled during API migration"
- Health checks return migration status: `{ status: 'migration_in_progress', message: '...' }`

### Impact
- Controllers and managers remain unchanged and will compile successfully
- Actual API calls will fail gracefully with clear error messages
- Other marketplaces (Made-in-China, etc.) continue to function normally

## Rollback Instructions

### To Restore Original Amazon Service

1. Open `src/services/AmazonService.js`
2. Uncomment lines 3-678 (all code between the first and last comment blocks)
3. Remove the temporary stub exports at the end (lines 680-703)
4. Restart the server

### To Restore Original eBay Service

1. Open `src/services/EbayService.js`
2. Uncomment lines 3-642 (all code between the first and last comment blocks)
3. Remove the temporary stub exports at the end (lines 644-667)
4. Restart the server

### Quick Rollback via Git

```bash
# Restore both service files from the pre_api_migration tag
git checkout pre_api_migration -- src/services/AmazonService.js src/services/EbayService.js

# Or restore entire repository state
git checkout pre_api_migration
```

## Testing & Verification

### Verify Files Compile

```bash
# Check for syntax errors
npm run lint

# Or start the server (services will be unavailable but should not crash)
npm start
```

### Expected Console Output

During server startup, you should see:
```
MARKET_AMAZON_API_KEY not set - Amazon service disabled
EBAY_RAPIDAPI_KEY not set - eBay service disabled
```

This is expected behavior during migration.

## Notes

- ✅ This phase ensures a clean starting point for the new integrations without risk to production stability
- ✅ Rollback is fully possible by uncommenting the existing service code
- ✅ No functional changes to managers, controllers, or other services
- ✅ All function names and exports remain unchanged for backward compatibility
- ⚠️ The `.env` file must be created manually (it is protected by `.gitignore`)
- ⚠️ API keys should be kept secure and never committed to version control

## Next Step

Proceed to **Phase 2 – Create New Service Files**.

Phase 2 will:
- Create `AmazonService.rainforest.js` with Rainforest API scaffolding
- Create `EbayService.official.js` with Official eBay API scaffolding
- Update imports in `MarketplacesManager.js` to use new services (with old imports commented)
- Maintain full backward compatibility with existing architecture

