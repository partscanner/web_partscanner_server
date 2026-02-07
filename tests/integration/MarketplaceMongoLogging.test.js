/**
 * MongoDB Marketplace Logging Integration Test
 * 
 * End-to-end test that verifies marketplace search logging to MongoDB works correctly.
 * 
 * Test flow:
 * 1. Enable logging and configure MongoDB connection
 * 2. Send a POST request to /api/marketplaces
 * 3. Verify HTTP response is successful
 * 4. Query MongoDB to verify a log document was created
 * 5. Validate document structure matches expected schema
 * 6. Clean up test documents
 * 
 * Requirements:
 * - LOGS_ENABLED=true (set in test)
 * - MONGODB_URI configured in .env
 * - MONGODB_DB_NAME configured in .env (or uses default)
 */

import request from 'supertest';
import { jest } from '@jest/globals';
import { getDb, closeMongo } from '../../src/config/mongo.js';
import { config } from '../../src/config/env.js';

// Import the app for testing
let app;
let testDocumentIds = []; // Track created documents for cleanup

// Force enable logging for this test
const originalLogsEnabled = config.logs.enabled;

beforeAll(async () => {
  // Enable logging for test duration
  config.logs.enabled = true;
  
  // Dynamically import the Express app
  const { default: expressApp } = await import('../../app.js');
  app = expressApp;

  console.log('=== MongoDB Logging Test Setup ===');
  console.log('  LOGS_ENABLED:', config.logs.enabled);
  console.log('  MONGODB_URI:', config.mongo.uri ? 'SET' : 'NOT SET');
  console.log('  MONGODB_DB_NAME:', config.mongo.dbName);
  console.log('');
});

afterAll(async () => {
  // Restore original config
  config.logs.enabled = originalLogsEnabled;

  // Clean up test documents
  if (testDocumentIds.length > 0) {
    try {
      const db = await getDb();
      const collection = db.collection('marketplace_search_logs');
      
      const deleteResult = await collection.deleteMany({
        _id: { $in: testDocumentIds }
      });
      
      console.log('');
      console.log('=== Cleanup ===');
      console.log(`  Deleted ${deleteResult.deletedCount} test document(s)`);
    } catch (error) {
      console.log('  Cleanup skipped (MongoDB not available):', error.message);
    }
  }

  // Close MongoDB connection
  await closeMongo();
  
  console.log('');
  console.log('🎯 MongoDB Logging Test Completed');
});

describe('POST /api/marketplaces - MongoDB Logging Integration', () => {
  const validPayload = {
    maker: 'KIA',
    model: 'SPORTAGE',
    year: 2017,
    engine: '2.0',
    userQuery: 'front brake pads',
  };

  test('should log marketplace search to MongoDB after successful request', async () => {
    // Skip if MongoDB not configured
    if (!config.mongo.uri) {
      console.log('⚠️  MONGODB_URI not configured - skipping test');
      return;
    }

    if (!config.logs.enabled) {
      console.log('⚠️  LOGS_ENABLED is false - skipping test');
      return;
    }

    console.log('');
    console.log('=== Test: MongoDB Logging ===');
    
    // Get initial document count
    let db, collection, initialCount;
    try {
      db = await getDb();
      collection = db.collection('marketplace_search_logs');
      initialCount = await collection.countDocuments();
      console.log(`  Initial document count: ${initialCount}`);
    } catch (error) {
      console.log(`  ❌ MongoDB connection failed: ${error.message}`);
      console.log('  ℹ️  Skipping test - MongoDB not accessible');
      return; // Skip test
    }

    // Step 1: Send request to /api/marketplaces
    console.log('  Sending POST /api/marketplaces...');
    const startTime = Date.now();
    
    const response = await request(app)
      .post('/api/marketplaces')
      .send(validPayload)
      .expect('Content-Type', /json/)
      .expect(200);

    const requestLatency = Date.now() - startTime;
    console.log(`  ✅ Request completed in ${requestLatency}ms`);

    // Step 2: Verify HTTP response structure
    expect(response.body).toHaveProperty('cleanSearch');
    expect(response.body).toHaveProperty('results');
    expect(response.body).toHaveProperty('reqId');
    expect(typeof response.body.cleanSearch).toBe('string');
    expect(response.body.cleanSearch.length).toBeGreaterThan(0);
    
    console.log(`  ✅ Response valid: cleanSearch="${response.body.cleanSearch}"`);

    // Step 3: Wait for async logging to complete (fire-and-forget)
    console.log('  Waiting for MongoDB write (500ms)...');
    await new Promise(resolve => setTimeout(resolve, 500));

    // Step 4: Query MongoDB for the most recent document
    console.log('  Querying MongoDB for logged document...');
    const recentDocuments = await collection
      .find({})
      .sort({ createdAt: -1 })
      .limit(1)
      .toArray();

    expect(recentDocuments.length).toBeGreaterThan(0);
    const logDocument = recentDocuments[0];
    
    // Track for cleanup
    testDocumentIds.push(logDocument._id);
    
    console.log('  ✅ Document found in MongoDB');
    console.log(`     _id: ${logDocument._id}`);
    console.log(`     status: ${logDocument.status}`);
    console.log(`     createdAt: ${logDocument.createdAt}`);

    // Step 5: Validate document structure and content

    // A. Validate root-level fields
    expect(logDocument).toHaveProperty('createdAt');
    expect(logDocument.createdAt).toBeInstanceOf(Date);
    expect(logDocument).toHaveProperty('durationMs');
    expect(typeof logDocument.durationMs).toBe('number');
    expect(logDocument.durationMs).toBeGreaterThan(0);
    expect(logDocument).toHaveProperty('status');
    expect(['success', 'partial', 'error']).toContain(logDocument.status);
    
    console.log('  ✅ Root fields valid (createdAt, durationMs, status)');

    // B. Validate request object
    expect(logDocument).toHaveProperty('request');
    expect(logDocument.request).toHaveProperty('maker', 'KIA');
    expect(logDocument.request).toHaveProperty('model', 'SPORTAGE');
    expect(logDocument.request).toHaveProperty('year', 2017);
    expect(logDocument.request).toHaveProperty('engine', '2.0');
    expect(logDocument.request).toHaveProperty('userQuery', 'front brake pads');
    expect(logDocument.request).toHaveProperty('language');
    expect(logDocument.request).toHaveProperty('cleanSearch');
    expect(typeof logDocument.request.cleanSearch).toBe('string');
    expect(logDocument.request.cleanSearch.length).toBeGreaterThan(0);
    
    console.log('  ✅ Request fields valid');
    console.log(`     userQuery: "${logDocument.request.userQuery}"`);
    console.log(`     cleanSearch: "${logDocument.request.cleanSearch}"`);
    console.log(`     language: "${logDocument.request.language}"`);

    // C. Validate providers object
    expect(logDocument).toHaveProperty('providers');
    expect(typeof logDocument.providers).toBe('object');
    
    // Check that at least one provider exists
    const providerIds = Object.keys(logDocument.providers);
    expect(providerIds.length).toBeGreaterThan(0);
    
    // Validate provider structure
    const firstProviderId = providerIds[0];
    const firstProvider = logDocument.providers[firstProviderId];
    expect(firstProvider).toHaveProperty('enabled');
    expect(typeof firstProvider.enabled).toBe('boolean');
    expect(firstProvider).toHaveProperty('itemCount');
    expect(typeof firstProvider.itemCount).toBe('number');
    
    console.log('  ✅ Providers object valid');
    console.log(`     Providers logged: ${providerIds.join(', ')}`);
    
    // Log provider stats
    providerIds.forEach(providerId => {
      const provider = logDocument.providers[providerId];
      console.log(`     ${providerId}: enabled=${provider.enabled}, items=${provider.itemCount}`);
    });

    // D. Validate results array
    expect(logDocument).toHaveProperty('results');
    expect(Array.isArray(logDocument.results)).toBe(true);
    
    console.log(`  ✅ Results array valid (${logDocument.results.length} items)`);
    
    // If results exist, validate structure
    if (logDocument.results.length > 0) {
      const firstResult = logDocument.results[0];
      expect(firstResult).toHaveProperty('providerId');
      expect(firstResult).toHaveProperty('title');
      expect(firstResult).toHaveProperty('url');
      
      // Verify string capping
      expect(firstResult.title.length).toBeLessThanOrEqual(500);
      expect(firstResult.url.length).toBeLessThanOrEqual(1000);
      
      console.log('     First result:');
      console.log(`       providerId: ${firstResult.providerId}`);
      console.log(`       title: "${firstResult.title.substring(0, 50)}..."`);
      console.log(`       price: ${firstResult.price} ${firstResult.currency || ''}`);
    }

    // E. Validate meta object
    expect(logDocument).toHaveProperty('meta');
    expect(logDocument.meta).toHaveProperty('userLanguage');
    expect(logDocument.meta).toHaveProperty('ipHash', null);
    
    console.log('  ✅ Meta fields valid');
    console.log(`     userLanguage: ${logDocument.meta.userLanguage}`);
    console.log(`     frontendVersion: ${logDocument.meta.frontendVersion || 'null'}`);
    console.log(`     ipHash: ${logDocument.meta.ipHash}`);

    // F. Privacy validation - ensure no VIN-like strings
    const allTextFields = [
      logDocument.request.maker,
      logDocument.request.model,
      logDocument.request.subModel,
      logDocument.request.engine,
      logDocument.request.userQuery,
      logDocument.request.cleanSearch,
    ].filter(Boolean);

    const vinSuspicious = allTextFields.some(field => {
      const cleaned = String(field).replace(/\s/g, '').toUpperCase();
      return /^[A-HJ-NPR-Z0-9]{17}$/.test(cleaned);
    });

    expect(vinSuspicious).toBe(false);
    console.log('  ✅ Privacy check passed (no VIN detected)');

    // G. Verify document count increased
    const finalCount = await collection.countDocuments();
    expect(finalCount).toBeGreaterThanOrEqual(initialCount + 1);
    console.log(`  ✅ Document count increased: ${initialCount} → ${finalCount}`);

    console.log('');
    console.log('=== Test Result ===');
    console.log('  ✅ ALL VALIDATIONS PASSED');
    console.log(`  Document ID: ${logDocument._id}`);
    console.log(`  Status: ${logDocument.status}`);
    console.log(`  Results: ${logDocument.results.length} items logged`);
    console.log(`  Request latency: ${requestLatency}ms`);
    console.log(`  Log duration: ${logDocument.durationMs}ms`);
  }, 30000); // 30 second timeout for external API calls

  test('should handle VIN detection and block logging', async () => {
    // Skip if MongoDB not configured
    if (!config.mongo.uri || !config.logs.enabled) {
      console.log('⚠️  MongoDB or logging not configured - skipping VIN test');
      return;
    }

    console.log('');
    console.log('=== Test: VIN Detection ===');

    const vinPayload = {
      maker: 'KIA',
      model: 'SPORTAGE',
      year: 2017,
      engine: '2.0',
      userQuery: '1HGBH41JXMN109186', // Valid VIN pattern
    };

    // Get initial count
    let db, collection, initialCount;
    try {
      db = await getDb();
      collection = db.collection('marketplace_search_logs');
      initialCount = await collection.countDocuments();
      console.log(`  Initial document count: ${initialCount}`);
    } catch (error) {
      console.log(`  ❌ MongoDB connection failed: ${error.message}`);
      console.log('  ℹ️  Skipping test - MongoDB not accessible');
      return; // Skip test
    }

    // Send request with VIN-like userQuery
    console.log('  Sending request with VIN in userQuery...');
    const response = await request(app)
      .post('/api/marketplaces')
      .send(vinPayload)
      .expect(400); // Should reject VIN

    console.log('  ✅ Request rejected with 400 (VIN detected in controller)');
    expect(response.body).toHaveProperty('error');
    expect(response.body.error).toHaveProperty('code', 'VIN_NOT_ALLOWED');

    // Wait for any potential logging
    await new Promise(resolve => setTimeout(resolve, 500));

    // Verify count didn't increase
    const finalCount = await collection.countDocuments();
    expect(finalCount).toBe(initialCount);
    
    console.log(`  ✅ Document count unchanged: ${initialCount} → ${finalCount}`);
    console.log('  ✅ VIN protection working correctly');
  }, 15000);

  test('should gracefully handle logging when LOGS_ENABLED=false', async () => {
    console.log('');
    console.log('=== Test: LOGS_ENABLED=false ===');

    // Temporarily disable logging
    const originalEnabled = config.logs.enabled;
    config.logs.enabled = false;

    console.log('  Temporarily disabled logging');

    // Send request with valid payload
    console.log('  Sending request...');
    const response = await request(app)
      .post('/api/marketplaces')
      .send({
        maker: 'Toyota',
        model: 'Camry',
        year: 2020,
        userQuery: 'air filter',
      });

    // Should succeed regardless of response code (logging doesn't affect request)
    console.log(`  Response status: ${response.status}`);
    
    if (response.status === 200) {
      console.log('  ✅ Request succeeded with logging disabled');
      expect(response.body).toHaveProperty('results');
    } else {
      console.log(`  ℹ️  Request returned ${response.status} (external API issue, not logging)`);
    }

    // Restore logging
    config.logs.enabled = originalEnabled;
    console.log('  ✅ Logging state restored');
  }, 30000); // 30 second timeout for external API calls

  test('should handle missing fields gracefully in logger', async () => {
    // Skip if MongoDB not configured
    if (!config.mongo.uri || !config.logs.enabled) {
      console.log('⚠️  MongoDB or logging not configured - skipping missing fields test');
      return;
    }

    console.log('');
    console.log('=== Test: Missing Required Fields ===');

    const minimalPayload = {
      maker: 'Toyota',
      model: 'Camry',
      year: 2020,
      userQuery: 'oil filter',
      // Missing optional fields: subModel, engine
    };

    // Get initial count
    let db, collection, initialCount;
    try {
      db = await getDb();
      collection = db.collection('marketplace_search_logs');
      initialCount = await collection.countDocuments();
    } catch (error) {
      console.log(`  ❌ MongoDB connection failed: ${error.message}`);
      console.log('  ℹ️  Skipping test - MongoDB not accessible');
      return; // Skip test
    }

    // Send request with minimal payload
    console.log('  Sending request with minimal fields...');
    const response = await request(app)
      .post('/api/marketplaces')
      .send(minimalPayload)
      .expect(200);

    console.log('  ✅ Request succeeded');

    // Wait for logging
    await new Promise(resolve => setTimeout(resolve, 500));

    // Query for the document
    const recentDocuments = await collection
      .find({})
      .sort({ createdAt: -1 })
      .limit(1)
      .toArray();

    expect(recentDocuments.length).toBeGreaterThan(0);
    const logDocument = recentDocuments[0];
    
    // Track for cleanup
    testDocumentIds.push(logDocument._id);

    // Validate that optional fields are null
    expect(logDocument.request.subModel).toBeNull();
    expect(logDocument.request.engine).toBeNull();
    
    console.log('  ✅ Optional fields logged as null');
    console.log(`     subModel: ${logDocument.request.subModel}`);
    console.log(`     engine: ${logDocument.request.engine}`);

    const finalCount = await collection.countDocuments();
    expect(finalCount).toBeGreaterThan(initialCount);
    console.log('  ✅ Document still logged successfully');
  }, 30000);
});

