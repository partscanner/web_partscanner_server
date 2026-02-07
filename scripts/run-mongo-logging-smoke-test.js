/**
 * MongoDB Logging Smoke Test
 * 
 * Sends 15 real API requests to /api/marketplaces using popular Israeli cars
 * and common car parts, then verifies that 15 log documents were created in MongoDB.
 * 
 * Usage:
 *   node scripts/run-mongo-logging-smoke-test.js
 * 
 * Requirements:
 *   - Dev server running on http://localhost:3001
 *   - LOGS_ENABLED=true
 *   - MongoDB configured and accessible
 */

import fetch from 'node-fetch';
import { getDb, closeMongo } from '../src/config/mongo.js';
import { config } from '../src/config/env.js';

// 15 popular car models in Israel
const cars = [
  { maker: 'Toyota',  model: 'Corolla' },
  { maker: 'Hyundai', model: 'i10' },
  { maker: 'Hyundai', model: 'i20' },
  { maker: 'Kia',     model: 'Picanto' },
  { maker: 'Kia',     model: 'Sportage' },
  { maker: 'Hyundai', model: 'Tucson' },
  { maker: 'Mazda',   model: '3' },
  { maker: 'Suzuki',  model: 'Alto' },
  { maker: 'Mitsubishi', model: 'Outlander' },
  { maker: 'Skoda',   model: 'Octavia' },
  { maker: 'Seat',    model: 'Ibiza' },
  { maker: 'Renault', model: 'Clio' },
  { maker: 'Nissan',  model: 'Micra' },
  { maker: 'Toyota',  model: 'Yaris' },
  { maker: 'Hyundai', model: 'Elantra' }
];

// 15 common car parts
const parts = [
  'front brake pads',
  'rear brake pads',
  'engine oil filter',
  'air filter',
  'cabin filter',
  'spark plugs',
  'front shock absorbers',
  'rear shock absorbers',
  'starter battery',
  'alternator',
  'radiator',
  'front bumper',
  'headlight left',
  'headlight right',
  'wiper blades front'
];

const API_URL = 'http://localhost:3001/api/marketplaces';
const DELAY_MS = 400; // 400ms delay between requests
const TEST_YEAR = 2018;

/**
 * Send a single marketplace search request
 */
async function sendSearchRequest(index, car, part) {
  const payload = {
    maker: car.maker,
    model: car.model,
    year: TEST_YEAR,
    userQuery: part,
    language: 'en'
  };

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (response.ok) {
      // Count total results across all providers
      let totalResults = 0;
      if (data.results) {
        for (const [provider, items] of Object.entries(data.results)) {
          if (Array.isArray(items)) {
            totalResults += items.length;
          }
        }
      }

      console.log(
        `[${(index + 1).toString().padStart(2, ' ')}] ${car.maker} ${car.model} – "${part}" => ` +
        `status ${response.status}, results: ${totalResults}, cleanSearch: "${data.cleanSearch || 'N/A'}"`
      );

      return {
        success: true,
        index,
        car,
        part,
        status: response.status,
        totalResults,
        cleanSearch: data.cleanSearch,
      };
    } else {
      console.log(
        `[${(index + 1).toString().padStart(2, ' ')}] ${car.maker} ${car.model} – "${part}" => ` +
        `status ${response.status}, error: ${data.error?.message || data.message || 'Unknown error'}`
      );

      return {
        success: false,
        index,
        car,
        part,
        status: response.status,
        error: data.error?.message || data.message || 'Unknown error',
      };
    }
  } catch (error) {
    console.log(
      `[${(index + 1).toString().padStart(2, ' ')}] ${car.maker} ${car.model} – "${part}" => ` +
      `ERROR: ${error.message}`
    );

    return {
      success: false,
      index,
      car,
      part,
      error: error.message,
    };
  }
}

/**
 * Wait for specified milliseconds
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Send all 15 search requests sequentially
 */
async function sendAllRequests() {
  console.log('=== MongoDB Logging Smoke Test ===\n');
  console.log(`Sending 15 requests to ${API_URL}`);
  console.log(`Delay between requests: ${DELAY_MS}ms\n`);

  const results = [];
  const startTime = Date.now();

  for (let i = 0; i < 15; i++) {
    const result = await sendSearchRequest(i, cars[i], parts[i]);
    results.push(result);

    // Add delay between requests (except after the last one)
    if (i < 14) {
      await delay(DELAY_MS);
    }
  }

  const totalTime = Date.now() - startTime;

  console.log(`\n✓ All 15 requests completed in ${(totalTime / 1000).toFixed(1)}s\n`);

  return results;
}

/**
 * Query MongoDB for log documents created by this test
 */
async function verifyMongoLogs() {
  console.log('=== Verifying MongoDB Logs ===\n');

  if (!config.logs.enabled) {
    console.log('⚠️  LOGS_ENABLED=false - MongoDB logging disabled');
    return [];
  }

  if (!config.mongo.uri) {
    console.log('⚠️  MONGODB_URI not configured - cannot verify logs');
    return [];
  }

  try {
    const db = await getDb();
    const collection = db.collection('marketplace_search_logs');

    // Query for documents created in the last 10 minutes with our test queries
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

    const logDocs = await collection
      .find({
        createdAt: { $gte: tenMinutesAgo },
        'request.userQuery': { $in: parts }
      })
      .sort({ createdAt: -1 })
      .toArray();

    console.log(`Found ${logDocs.length} log document(s) from the last 10 minutes:\n`);

    // Print compact table
    for (const doc of logDocs) {
      const maker = doc.request.maker || 'Unknown';
      const model = doc.request.model || 'Unknown';
      const part = doc.request.userQuery || 'N/A';
      const status = doc.status || 'unknown';

      // Count items per provider
      const providerStats = [];
      if (doc.providers) {
        for (const [providerId, providerData] of Object.entries(doc.providers)) {
          if (providerData.enabled && providerData.itemCount > 0) {
            providerStats.push(`${providerId}=${providerData.itemCount}`);
          }
        }
      }

      const providerSummary = providerStats.length > 0 
        ? providerStats.join(', ') 
        : 'no results';

      const carModel = `${maker} ${model}`.padEnd(20);
      const partName = `"${part}"`.padEnd(30);

      console.log(`${carModel} | ${partName} | status: ${status} | providers: ${providerSummary}`);
    }

    return logDocs;
  } catch (error) {
    console.log(`\n❌ Error querying MongoDB: ${error.message}\n`);
    return [];
  }
}

/**
 * Print final summary
 */
function printSummary(requestResults, logDocs) {
  console.log('\n=== Final Summary ===\n');

  // HTTP requests summary
  const successfulRequests = requestResults.filter(r => r.success).length;
  const failedRequests = requestResults.filter(r => !r.success);

  console.log(`Total HTTP requests sent: 15`);
  console.log(`Successful: ${successfulRequests}`);
  console.log(`Failed: ${failedRequests.length}`);

  if (failedRequests.length > 0) {
    console.log('\nFailed requests:');
    for (const req of failedRequests) {
      console.log(`  - [${req.index + 1}] ${req.car.maker} ${req.car.model} – "${req.part}": ${req.error || `HTTP ${req.status}`}`);
    }
  }

  // MongoDB logs summary
  console.log(`\nTotal MongoDB log documents found for this test: ${logDocs.length}`);

  if (logDocs.length === 15) {
    console.log('✅ All 15 searches were logged to MongoDB successfully!');
  } else if (logDocs.length > 15) {
    console.log(`⚠️  Found more than 15 documents - may include logs from other concurrent requests`);
  } else {
    console.log(`⚠️  Expected 15 documents but found ${logDocs.length}`);
    console.log('   Note: Logging is fire-and-forget, documents may still be writing');
  }

  // Anomalies
  const anomalies = [];
  
  // Check for requests with zero results
  const zeroResultRequests = requestResults.filter(r => r.success && r.totalResults === 0);
  if (zeroResultRequests.length > 0) {
    anomalies.push(`${zeroResultRequests.length} request(s) returned zero results from all providers`);
  }

  // Check provider failures from logs
  if (logDocs.length > 0) {
    const failedProviders = new Set();
    for (const doc of logDocs) {
      if (doc.providers) {
        for (const [providerId, providerData] of Object.entries(doc.providers)) {
          if (providerData.enabled && providerData.errorCode) {
            failedProviders.add(providerId);
          }
        }
      }
    }
    
    if (failedProviders.size > 0) {
      anomalies.push(`Provider failures detected: ${Array.from(failedProviders).join(', ')}`);
    }
  }

  if (anomalies.length > 0) {
    console.log('\nAnomalies detected:');
    for (const anomaly of anomalies) {
      console.log(`  ⚠️  ${anomaly}`);
    }
  } else {
    console.log('\n✓ No anomalies detected');
  }

  console.log('\n=== Test Complete ===\n');
}

/**
 * Main function
 */
async function main() {
  try {
    // Send all 15 requests
    const requestResults = await sendAllRequests();

    // Wait a bit for MongoDB writes to complete (fire-and-forget)
    console.log('Waiting 2 seconds for MongoDB writes to complete...\n');
    await delay(2000);

    // Verify MongoDB logs
    const logDocs = await verifyMongoLogs();

    // Print summary
    printSummary(requestResults, logDocs);

    // Close MongoDB connection
    await closeMongo();

    // Exit successfully
    process.exit(0);
  } catch (error) {
    console.error('\n❌ Fatal error:', error.message);
    console.error(error.stack);
    
    await closeMongo();
    process.exit(1);
  }
}

// Run the test
main();










