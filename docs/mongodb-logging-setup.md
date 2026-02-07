# MongoDB Logging Setup

This document describes the MongoDB-based marketplace search logging implementation that replaces the previous Firebase logging system.

## Overview

All `/api/marketplaces` requests and responses are logged to MongoDB Atlas for analytics, debugging, and business intelligence purposes.

**Key Features:**
- **Fire-and-forget**: Logging never blocks the API response
- **Privacy-first**: No VIN numbers, no raw IPs, only anonymized data
- **Provider-agnostic**: Dynamic schema supports any marketplace provider
- **Graceful degradation**: Application works even if MongoDB is unavailable

## Environment Variables

Add the following environment variables to your `.env` file:

```bash
# MongoDB Configuration
MONGODB_URI="mongodb+srv://username:${MONGODB_PASSWORD}@cluster.mongodb.net/partscanner_logs?retryWrites=true&w=majority"
MONGODB_PASSWORD="your_secure_password"
MONGODB_DB_NAME="partscanner_logs"

# Logging Toggle (must be "true" to enable)
LOGS_ENABLED=true
```

### Variable Details

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `MONGODB_URI` | Yes* | - | Full MongoDB Atlas connection string |
| `MONGODB_PASSWORD` | Yes* | - | MongoDB user password (embedded in URI) |
| `MONGODB_DB_NAME` | No | `partscanner_logs` | Database name for logs |
| `LOGS_ENABLED` | No | `false` | Must be `"true"` to enable logging |

*Required only when `LOGS_ENABLED=true`

## MongoDB Atlas Setup

1. **Create Atlas Cluster** (if not exists)
   - Go to [MongoDB Atlas](https://cloud.mongodb.com/)
   - Create a new cluster or use existing
   - Note the connection string

2. **Create Database User**
   ```
   Username: partscannerril_db_user
   Password: <secure-password>
   Role: readWrite on partscanner_logs database
   ```

3. **Configure Network Access**
   - Add your server's IP address to IP Whitelist
   - Or use `0.0.0.0/0` for development (less secure)

4. **Get Connection String**
   - Click "Connect" → "Connect your application"
   - Copy the connection string
   - Replace `<password>` with your password
   - Set as `MONGODB_URI` in `.env`

## Collection Schema

**Collection Name:** `marketplace_search_logs`

**Document Structure:**
```javascript
{
  // Timestamp
  createdAt: Date,
  durationMs: Number,
  status: 'success' | 'partial' | 'error',

  // Search Request
  request: {
    maker: String | null,
    model: String | null,
    year: Number | null,
    subModel: String | null,
    engine: String | null,
    userQuery: String,          // User's original query
    language: String,            // 'en' | 'non-en' | 'other'
    cleanSearch: String,         // Canonical search string
  },

  // Provider Statistics
  providers: {
    [providerId]: {
      enabled: Boolean,
      itemCount: Number,
      errorCode: String | null,
      errorMessage: String | null,
      latencyMs: Number | null,
    }
  },

  // Search Results (capped)
  results: [{
    providerId: String,
    originProviderId: String | null,
    marketplaceItemId: String | null,
    title: String,              // Max 500 chars
    price: Number | null,
    currency: String | null,
    url: String,                // Max 1000 chars
    imageUrl: String | null,
    condition: String | null,
    deliveryText: String | null,
  }],

  // Metadata
  meta: {
    userLanguage: String,
    frontendVersion: String | null,
    ipHash: String | null,      // Never raw IP
  }
}
```

## Implementation Files

### Core Files
- **`src/config/mongo.js`** - MongoDB connection management (singleton pattern)
- **`src/services/MongoMarketplaceLogService.js`** - Logging service with privacy checks
- **`src/config/env.js`** - MongoDB configuration parsing
- **`src/controllers/MarketplacesController.js`** - Integration point

### Test & Scripts
- **`scripts/test-mongo-logger.js`** - Test script for MongoDB logger

## Usage Example

The logger is automatically called by `MarketplacesController` on every search request:

```javascript
import { logMarketplaceSearchMongo } from '../services/MongoMarketplaceLogService.js';

// Fire-and-forget logging (never blocks response)
logMarketplaceSearchMongo({
  request: {
    maker: 'KIA',
    model: 'SPORTAGE',
    year: 2017,
    userQuery: 'brake pads',
    cleanSearch: 'KIA SPORTAGE 2017 brake pads G4FJ',
    language: 'en',
  },
  providers: {
    amazon: { enabled: true, itemCount: 10, errorCode: null, errorMessage: null, latencyMs: 1523 },
    ebay: { enabled: true, itemCount: 8, errorCode: null, errorMessage: null, latencyMs: 1842 },
  },
  results: [ /* normalized items */ ],
  meta: {
    userLanguage: 'en',
    frontendVersion: '1.2.3',
    ipHash: null,
  },
  durationMs: 2145,
  status: 'success',
}).catch(err => {
  // Errors are caught and logged, never thrown
  logger.warn({ error: err.message }, 'mongo-log:unexpected-error');
});
```

## Privacy & Security

### VIN Detection
- Automatic detection of 17-character VIN patterns
- Logs containing VINs are **blocked** and never written
- Log message: `mongo-log:blocked:vin-detected`

### IP Anonymization
- Raw IP addresses are **never stored**
- Only hashed IPs (if implemented) are allowed
- Field: `meta.ipHash` (currently null)

### String Capping
- `title`: Max 500 characters
- `url`: Max 1000 characters
- Prevents excessive document sizes

## Testing

### Run Test Script
```bash
node scripts/test-mongo-logger.js
```

### Expected Output
```
=== MongoDB Logger Test ===

Test 1: Configuration Check
  LOGS_ENABLED: true
  MONGODB_URI: SET
  MONGODB_DB_NAME: partscanner_logs
  MongoDB Enabled: true

Test 2: MongoDB Health Check
  Health Status: ✅ Available

Test 3: Valid Log Entry
  ✅ Valid log entry processed

Test 4: VIN Detection (should be blocked)
  ✅ VIN entry blocked

Test 5: Missing Required Fields (should skip gracefully)
  ✅ Missing fields handled gracefully

Test 6: Logging Behavior
  ✅ Logging is enabled and MongoDB is configured
```

### Manual Verification
1. Start the server: `npm start`
2. Make a search request to `/api/marketplaces`
3. Check MongoDB Atlas → Database → Collections → `marketplace_search_logs`
4. Verify a new document was created with correct structure

## Troubleshooting

### Logging Disabled
**Symptom:** No logs written to MongoDB  
**Causes:**
- `LOGS_ENABLED` not set to `"true"` (must be exact string)
- `MONGODB_URI` not configured
- MongoDB connection failed

**Check logs for:**
```
mongo-log:skipped:logs-disabled
mongo-log:skipped:not-configured
```

### Connection Errors
**Symptom:** Log messages show `mongo:connection-failed`  
**Solutions:**
1. Verify `MONGODB_URI` is correct
2. Check MongoDB Atlas IP whitelist
3. Verify database user credentials
4. Test connection with `node scripts/test-mongo-logger.js`

### Write Errors
**Symptom:** Log messages show `mongo-log:error`  
**Solutions:**
1. Check database user has `readWrite` role
2. Verify database name matches `MONGODB_DB_NAME`
3. Check MongoDB Atlas cluster is running

## Migration from Firebase

The previous Firebase logging system is **deprecated** but files are kept for reference:
- `src/config/firebase.js` (not used)
- `src/services/FirebaseSearchLogService.js` (replaced by `MongoMarketplaceLogService.js`)

**What Changed:**
- ✅ Same schema structure (compatible queries)
- ✅ Same privacy rules (VIN blocking, IP hashing)
- ✅ Same fire-and-forget behavior
- ✅ Better connection management (singleton pattern)
- ✅ Native MongoDB driver (no Firestore SDK)

## Production Checklist

Before deploying to production:

- [ ] MongoDB Atlas cluster is production-ready (M10+ recommended)
- [ ] Database user has strong password
- [ ] IP whitelist is configured (not `0.0.0.0/0`)
- [ ] `LOGS_ENABLED=true` in production `.env`
- [ ] Test logging with `scripts/test-mongo-logger.js`
- [ ] Verify `/api/marketplaces` endpoint still responds quickly
- [ ] Set up MongoDB Atlas monitoring alerts
- [ ] Configure MongoDB Atlas backup schedule

## Performance

- **Connection Pooling:** Min 2, Max 10 connections
- **Lazy Initialization:** Connects only when first log is written
- **Connection Reuse:** Single client shared across all requests
- **No Blocking:** Fire-and-forget, never waits for write confirmation
- **Timeout:** 5s server selection, 45s socket timeout

## Monitoring

### Key Log Messages
- `mongo:connected` - Initial connection established
- `mongo-log:success` - Log written successfully
- `mongo-log:error` - Write failed (investigate)
- `mongo-log:blocked:vin-detected` - VIN detected (expected)
- `mongo-log:skipped:logs-disabled` - Logging disabled (expected in dev)

### MongoDB Atlas Metrics
- **Operations:** Monitor `insert` operations on `marketplace_search_logs`
- **Storage:** Track collection size growth
- **Performance:** Monitor query execution time
- **Alerts:** Set up alerts for connection failures

## Support

For issues or questions:
1. Check server logs for `mongo-log:*` messages
2. Run test script: `node scripts/test-mongo-logger.js`
3. Verify MongoDB Atlas cluster status
4. Review this documentation for configuration errors










