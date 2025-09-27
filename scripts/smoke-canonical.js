#!/usr/bin/env node
/**
 * Canonical CleanSearch Format Smoke Test
 * 
 * Tests the new canonical cleanSearch format with structured parts:
 * "Maker, Model, Year, Submodel, Engine name, userQuery"
 * 
 * Usage: node scripts/smoke-canonical.js
 * Requirements: Backend running on http://localhost:3001
 * 
 * @module scripts/smoke-canonical
 */

const path = require('path');
const { createHttpClient } = require('../src/utils/http');

// Load environment configuration
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Test configuration
const BASE_URL = 'http://localhost:3001';
const ENDPOINT = '/api/marketplaces';

/**
 * Test cases for canonical cleanSearch format
 */
const testCases = [
  {
    name: 'Structured parts (expect KIA, SPORTAGE, 2017, -, G4FJ, oil pump)',
    body: {
      "maker": "KIA",
      "model": "SPORTAGE", 
      "year": "2017",
      "submodel": "-",
      "engineName": "G4FJ",
      "userQuery": "oil pump",
      "translated": "KIA SPORTAGE 2017 oil pump G4FJ"
    },
    expectedCanonical: "KIA, SPORTAGE, 2017, -, G4FJ, oil pump"
  },
  {
    name: 'Hebrew free text (expect ALFA ROMEO, 159, 2009, -, 939A5000, filters)',
    body: {
      "cleanSearch": "ALFA ROMEO 159 2009 פילטרים 939A5000",
      "translated": "ALFA ROMEO 159 2009 filters 939A5000"
    },
    expectedCanonical: "ALFA ROMEO, 159, 2009, -, 939A5000, filters"
  },
  {
    name: 'Free text automotive (expect TOYOTA, COROLLA, 2016, -, 2ZR-FE, brake pads)',
    body: {
      "translated": "TOYOTA COROLLA 2016 brake pads 2ZR-FE"
    },
    expectedCanonical: "TOYOTA, COROLLA, 2016, -, 2ZR-FE, brake pads"
  }
];

/**
 * Create HTTP client for testing
 */
const httpClient = createHttpClient({
  timeoutMs: 30000,
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  }
});

/**
 * Perform marketplace search test
 * @param {Object} testCase - Test case configuration
 * @returns {Promise<Object>} Test result
 */
async function testCanonicalSearch(testCase) {
  console.log(`\\n🧪 Testing: ${testCase.name}`);
  console.log('=' .repeat(80));
  
  try {
    const startTime = Date.now();
    
    // Log the request body
    console.log('📤 Request Body:', JSON.stringify(testCase.body, null, 2));
    console.log(`🎯 Expected Canonical: "${testCase.expectedCanonical}"`);
    
    // Make the POST request
    const response = await httpClient.post(ENDPOINT, testCase.body);
    const latency = Date.now() - startTime;
    
    // Handle response data (httpClient may return data directly or in response.data)
    const responseData = response.data || response;
    
    console.log(`\\n📊 Response Status: ${response.status}`);
    console.log(`⏱️ Latency: ${latency}ms`);
    console.log(`🔍 Canonical cleanSearch: "${responseData.cleanSearch}"`);
    console.log(`🎯 Matches Expected: ${responseData.cleanSearch === testCase.expectedCanonical ? '✅' : '❌'}`);
    
    if (responseData.parts) {
      console.log(`🧩 Extracted Parts:`, JSON.stringify(responseData.parts, null, 2));
    }
    
    // Analyze results by provider
    const results = responseData.results || {};
    const errors = responseData.errors || {};
    
    console.log('\\n📦 Provider Results:');
    
    ['amazon', 'ebay', 'madeinchina'].forEach(provider => {
      const providerResults = results[provider] || [];
      const providerError = errors[provider];
      
      if (providerError && providerError !== 'disabled') {
        console.log(`   ❌ ${provider}: ERROR - ${providerError}`);
      } else if (providerError === 'disabled') {
        console.log(`   ⏸️ ${provider}: DISABLED`);
      } else {
        console.log(`   📈 ${provider}: ${providerResults.length} items`);
        
        // Show first item details if available
        if (providerResults.length > 0) {
          const firstItem = providerResults[0];
          const title = firstItem.title || firstItem.name || 'No title';
          const id = firstItem.asin || firstItem.itemId || firstItem.id || firstItem.product_id || 'No ID';
          const price = firstItem.price || firstItem.product_price || 'No price';
          console.log(`      🏷️ Sample: "${title.substring(0, 50)}${title.length > 50 ? '...' : ''}"`);
          console.log(`      🆔 ID: ${id}`);
          console.log(`      💰 Price: ${price}`);
        }
      }
    });
    
    // Calculate total items
    const totalItems = Object.values(results)
      .reduce((total, providerResults) => total + (Array.isArray(providerResults) ? providerResults.length : 0), 0);
    
    console.log(`\\n📊 Summary: ${totalItems} total items across all providers`);
    console.log(`🎯 Canonical format working: ${responseData.cleanSearch === testCase.expectedCanonical ? '✅' : '❌'}`);
    
    return {
      testCase: testCase.name,
      success: response.status === 200,
      status: response.status,
      canonicalCleanSearch: responseData.cleanSearch,
      expectedCanonical: testCase.expectedCanonical,
      canonicalMatches: responseData.cleanSearch === testCase.expectedCanonical,
      extractedParts: responseData.parts,
      totalItems,
      providerCounts: {
        amazon: (results.amazon || []).length,
        ebay: (results.ebay || []).length,
        madeinchina: (results.madeinchina || []).length
      },
      errors: Object.keys(errors).filter(k => errors[k] !== 'disabled').length > 0 ? errors : null,
      latency
    };

  } catch (error) {
    console.log(`\\n❌ Test Failed: ${error.message}`);
    console.log(`📊 Status: ${error.status || error.response?.status || 'Network Error'}`);
    
    if (error.response?.data) {
      console.log('🔧 Error Details:', JSON.stringify(error.response.data, null, 2));
    }
    
    return {
      testCase: testCase.name,
      success: false,
      status: error.status || error.response?.status || 0,
      error: error.message,
      latency: 0
    };
  }
}

/**
 * Main test execution
 */
async function main() {
  console.log('🎯 Canonical CleanSearch Format Smoke Test');
  console.log('=' .repeat(80));
  console.log(`📡 Testing endpoint: ${BASE_URL}${ENDPOINT}`);
  console.log(`⏰ Started at: ${new Date().toISOString()}`);
  console.log(`🎨 Expected format: "Maker, Model, Year, Submodel, Engine name, userQuery"`);
  
  const results = [];
  let successCount = 0;
  let canonicalMatchCount = 0;

  // Run all test cases
  for (const testCase of testCases) {
    const result = await testCanonicalSearch(testCase);
    results.push(result);
    
    if (result.success) {
      successCount++;
    }
    
    if (result.canonicalMatches) {
      canonicalMatchCount++;
    }
    
    // Wait between tests to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  // Print overall summary
  console.log('\\n🎯 Overall Test Summary');
  console.log('=' .repeat(80));
  console.log(`📊 Tests Run: ${results.length}`);
  console.log(`✅ Successful: ${successCount}`);
  console.log(`🎨 Canonical Format Matches: ${canonicalMatchCount}`);
  console.log(`❌ Failed: ${results.length - successCount}`);
  
  results.forEach(result => {
    const status = result.success ? '✅' : '❌';
    const canonical = result.canonicalMatches ? '🎯' : '❌';
    console.log(`   ${status} ${canonical} ${result.testCase}: ${result.status} (${result.totalItems || 0} items)`);
    
    if (result.success) {
      console.log(`      📋 Canonical: "${result.canonicalCleanSearch}"`);
      console.log(`      📊 Counts - Amazon: ${result.providerCounts.amazon}, eBay: ${result.providerCounts.ebay}, Made-in-China: ${result.providerCounts.madeinchina}`);
    }
    
    if (result.error) {
      console.log(`      ❌ Error: ${result.error}`);
    }
  });

  // Print provider breakdown
  console.log('\\n📊 Provider Performance:');
  const totalCounts = {
    amazon: results.reduce((sum, r) => sum + (r.providerCounts?.amazon || 0), 0),
    ebay: results.reduce((sum, r) => sum + (r.providerCounts?.ebay || 0), 0),
    madeinchina: results.reduce((sum, r) => sum + (r.providerCounts?.madeinchina || 0), 0)
  };
  
  Object.entries(totalCounts).forEach(([provider, count]) => {
    console.log(`   📦 ${provider}: ${count} total items across all tests`);
  });

  // Exit with appropriate code
  if (successCount === 0 && results.length > 0) {
    console.log('\\n❌ All tests failed! Check backend status and API keys.');
    process.exit(1);
  } else if (canonicalMatchCount < results.length) {
    console.log(`\\n⚠️ Canonical format mismatch in ${results.length - canonicalMatchCount}/${results.length} tests`);
    process.exit(1);  
  }

  console.log('\\n🎉 All tests passed with correct canonical format!');
  process.exit(0);
}

// Handle errors
process.on('unhandledRejection', (error) => {
  console.error('\\n💥 Unhandled promise rejection:', error.message);
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  console.error('\\n💥 Uncaught exception:', error.message);
  process.exit(1);
});

// Run the tests
if (require.main === module) {
  main().catch((error) => {
    console.error('\\n💥 Smoke test failed:', error.message);
    process.exit(1);
  });
}
