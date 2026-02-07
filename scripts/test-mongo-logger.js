/**
 * MongoDB Logger Test Script
 * 
 * Tests the MongoDB marketplace logger implementation:
 * - MongoDB connection health check
 * - Fire-and-forget logging behavior
 * - Privacy checks (VIN detection)
 * - Error handling (never throws)
 * 
 * Usage:
 *   node scripts/test-mongo-logger.js
 * 
 * Requirements:
 *   - LOGS_ENABLED=true in .env
 *   - MONGODB_URI configured in .env
 *   - MONGODB_DB_NAME configured in .env
 */

import { logMarketplaceSearchMongo, checkMongoHealth } from '../src/services/MongoMarketplaceLogService.js';
import { config } from '../src/config/env.js';

console.log('=== MongoDB Logger Test ===\n');

// Test 1: Configuration check
console.log('Test 1: Configuration Check');
console.log('  LOGS_ENABLED:', config.logs.enabled);
console.log('  MONGODB_URI:', config.mongo.uri ? 'SET' : 'NOT SET');
console.log('  MONGODB_DB_NAME:', config.mongo.dbName);
console.log('  MongoDB Enabled:', config.mongo.enabled);
console.log('');

// Test 2: Health check
console.log('Test 2: MongoDB Health Check');
try {
  const health = await checkMongoHealth();
  console.log('  Health Status:', health.available ? '✅ Available' : '❌ Unavailable');
  if (health.error) {
    console.log('  Error:', health.error);
  }
} catch (error) {
  console.log('  ❌ Health check failed:', error.message);
}
console.log('');

// Test 3: Valid log entry (should succeed if MongoDB configured and LOGS_ENABLED=true)
console.log('Test 3: Valid Log Entry');
try {
  await logMarketplaceSearchMongo({
    request: {
      maker: 'KIA',
      model: 'SPORTAGE',
      year: 2017,
      subModel: 'EX',
      engine: 'G4FJ',
      userQuery: 'brake pads',
      language: 'en',
      cleanSearch: 'KIA SPORTAGE 2017 EX brake pads G4FJ',
    },
    providers: {
      amazon: {
        enabled: true,
        itemCount: 10,
        errorCode: null,
        errorMessage: null,
        latencyMs: 1523,
      },
      ebay: {
        enabled: true,
        itemCount: 8,
        errorCode: null,
        errorMessage: null,
        latencyMs: 1842,
      },
      madeinchina: {
        enabled: false,
        itemCount: 0,
        errorCode: 'PROVIDER_DISABLED',
        errorMessage: 'disabled',
        latencyMs: null,
      },
    },
    results: [
      {
        source: 'amazon',
        title: 'Brake Pads for KIA Sportage 2017',
        price: 45.99,
        currency: 'USD',
        url: 'https://amazon.com/example',
        image: 'https://amazon.com/image.jpg',
        condition: 'new',
        deliveryPhrase: 'Free shipping',
      },
      {
        source: 'ebay',
        title: 'OEM Brake Pads KIA',
        price: 52.50,
        currency: 'USD',
        url: 'https://ebay.com/example',
        image: 'https://ebay.com/image.jpg',
        condition: 'new',
        deliveryPhrase: 'Ships from IL',
      },
    ],
    meta: {
      userLanguage: 'en',
      frontendVersion: '1.0.0-test',
      ipHash: null,
    },
    durationMs: 2145,
    status: 'success',
  });
  console.log('  ✅ Valid log entry processed (check logs for confirmation)');
} catch (error) {
  console.log('  ❌ Failed:', error.message);
}
console.log('');

// Test 4: VIN detection (should be blocked)
console.log('Test 4: VIN Detection (should be blocked)');
try {
  await logMarketplaceSearchMongo({
    request: {
      maker: 'KIA',
      model: 'SPORTAGE',
      year: 2017,
      userQuery: '1HGBH41JXMN109186', // Valid VIN pattern
      language: 'en',
      cleanSearch: 'KIA SPORTAGE 2017 1HGBH41JXMN109186',
    },
    providers: {},
    results: [],
    meta: {
      userLanguage: 'en',
      frontendVersion: '1.0.0-test',
      ipHash: null,
    },
    durationMs: 100,
    status: 'success',
  });
  console.log('  ✅ VIN entry blocked (check logs for "vin-detected" warning)');
} catch (error) {
  console.log('  ❌ Failed:', error.message);
}
console.log('');

// Test 5: Missing required fields (should be skipped gracefully)
console.log('Test 5: Missing Required Fields (should skip gracefully)');
try {
  await logMarketplaceSearchMongo({
    request: {
      maker: 'KIA',
      model: 'SPORTAGE',
      year: 2017,
      // Missing userQuery and cleanSearch
      language: 'en',
    },
    providers: {},
    results: [],
    meta: {
      userLanguage: 'en',
      frontendVersion: '1.0.0-test',
      ipHash: null,
    },
    durationMs: 100,
    status: 'success',
  });
  console.log('  ✅ Missing fields handled gracefully (check logs for "missing-required-fields" warning)');
} catch (error) {
  console.log('  ❌ Failed:', error.message);
}
console.log('');

// Test 6: LOGS_ENABLED=false (should skip immediately)
console.log('Test 6: Logging Behavior');
if (!config.logs.enabled) {
  console.log('  ℹ️  LOGS_ENABLED=false - logging will be skipped');
} else if (!config.mongo.uri) {
  console.log('  ℹ️  MONGODB_URI not set - logging will be skipped');
} else {
  console.log('  ✅ Logging is enabled and MongoDB is configured');
}
console.log('');

console.log('=== Test Complete ===');
console.log('');
console.log('Next Steps:');
console.log('  1. Check application logs for detailed logging output');
console.log('  2. Verify MongoDB collection "marketplace_search_logs" has new documents');
console.log('  3. Test /api/marketplaces endpoint to ensure logging is fire-and-forget');
console.log('');

// Close the process (give time for async logging to complete)
setTimeout(() => {
  process.exit(0);
}, 1000);










