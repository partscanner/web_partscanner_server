#!/usr/bin/env node
/**
 * Marketplace Search Smoke Test
 * 
 * Tests the real marketplaces endpoint with various search queries including:
 * - Hebrew query with translation
 * - English automotive search  
 * - Consumer electronics search
 * 
 * Usage: node scripts/smoke-marketplaces.js
 * Requirements: Backend running on http://localhost:3001
 * 
 * @module scripts/smoke-marketplaces
 */

const path = require('path');
const { createHttpClient } = require('../src/utils/http');

// Load environment configuration
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Test configuration
const BASE_URL = 'http://localhost:3001';
const ENDPOINT = '/api/marketplaces';

/**
 * Test cases for marketplace search
 */
const testCases = [
  {
    name: 'Hebrew query with translation',
    body: {
      "maker": "ALFA ROMEO",
      "model": "159", 
      "year": 2009,
      "userQuery": "פילטרים 939A5000",
      "cleanSearch": "ALFA ROMEO 159 2009 פילטרים 939A5000",
      "translated": "ALFA ROMEO 159 2009 filters 939A5000"
    }
  },
  {
    name: 'English automotive search',
    body: {
      "maker": "TOYOTA",
      "model": "CAMRY",
      "year": 2020,
      "userQuery": "brake pads",
      "cleanSearch": "toyota brake pads",
      "translated": "toyota brake pads"
    }
  },
  {
    name: 'Consumer electronics search',
    body: {
      "maker": "APPLE", 
      "model": "IPHONE",
      "year": 2023,
      "userQuery": "128GB",
      "cleanSearch": "iphone 14 128GB",
      "translated": "iphone 14 128GB"
    }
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
async function testMarketplaceSearch(testCase) {
  console.log(`\\n🧪 Testing: ${testCase.name}`);
  console.log('=' .repeat(60));
  
  try {
    const startTime = Date.now();
    
    // Log the request body
    console.log('📤 Request Body:', JSON.stringify(testCase.body, null, 2));
    
    // Make the POST request
    const response = await httpClient.post(ENDPOINT, testCase.body);
    const latency = Date.now() - startTime;
    
    console.log(`\\n📊 Response Status: ${response.status}`);
    console.log(`⏱️ Latency: ${latency}ms`);
    console.log(`🔍 Clean Search Used: "${response.data.cleanSearch}"`);
    console.log(`🔤 Translation Used: "${response.data.translated}"`);
    
    // Analyze results by provider
    const results = response.data.results || {};
    const errors = response.data.errors || {};
    
    console.log('\\n📦 Provider Results:');
    
    ['amazon', 'ebay', 'madeinchina'].forEach(provider => {
      const providerResults = results[provider] || [];
      const providerError = errors[provider];
      
      if (providerError) {
        console.log(`   ❌ ${provider}: ERROR - ${providerError}`);
      } else {
        console.log(`   📈 ${provider}: ${providerResults.length} items`);
        
        // Show first item title/ID if available
        if (providerResults.length > 0) {
          const firstItem = providerResults[0];
          const title = firstItem.title || firstItem.name || 'No title';
          const id = firstItem.asin || firstItem.itemId || firstItem.id || 'No ID';
          console.log(`      🏷️ Sample: "${title.substring(0, 60)}${title.length > 60 ? '...' : ''}" (ID: ${id})`);
        }
      }
    });
    
    // Calculate total items
    const totalItems = Object.values(results)
      .reduce((total, providerResults) => total + (Array.isArray(providerResults) ? providerResults.length : 0), 0);
    
    console.log(`\\n📊 Summary: ${totalItems} total items across all providers`);
    
    return {
      testCase: testCase.name,
      success: response.status === 200,
      status: response.status,
      cleanSearch: response.data.cleanSearch,
      translated: response.data.translated,
      totalItems,
      providerCounts: {
        amazon: (results.amazon || []).length,
        ebay: (results.ebay || []).length,
        madeinchina: (results.madeinchina || []).length
      },
      errors: Object.keys(errors).length > 0 ? errors : null,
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
  console.log('🎯 Marketplace Search Smoke Test');
  console.log('=' .repeat(80));
  console.log(`📡 Testing endpoint: ${BASE_URL}${ENDPOINT}`);
  console.log(`⏰ Started at: ${new Date().toISOString()}`);
  
  const results = [];
  let successCount = 0;

  // Run all test cases
  for (const testCase of testCases) {
    const result = await testMarketplaceSearch(testCase);
    results.push(result);
    
    if (result.success) {
      successCount++;
    }
    
    // Wait between tests to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  // Print overall summary
  console.log('\\n🎯 Overall Test Summary');
  console.log('=' .repeat(80));
  console.log(`📊 Tests Run: ${results.length}`);
  console.log(`✅ Successful: ${successCount}`);
  console.log(`❌ Failed: ${results.length - successCount}`);
  
  results.forEach(result => {
    const status = result.success ? '✅' : '❌';
    console.log(`   ${status} ${result.testCase}: ${result.status} (${result.totalItems || 0} items)`);
    
    if (result.success && result.providerCounts) {
      console.log(`      Amazon: ${result.providerCounts.amazon}, eBay: ${result.providerCounts.ebay}, Made-in-China: ${result.providerCounts.madeinchina}`);
    }
    
    if (result.error) {
      console.log(`      Error: ${result.error}`);
    }
  });

  // Print configuration info
  console.log('\\n⚙️ Configuration Check:');
  console.log(`   MARKET_DEBUG: ${process.env.MARKET_DEBUG || 'false'}`);
  console.log(`   Backend URL: ${BASE_URL}`);
  
  // Exit with appropriate code
  if (successCount === 0 && results.length > 0) {
    console.log('\\n❌ All tests failed! Check backend status and API keys.');
    process.exit(1);
  } else if (successCount < results.length) {
    console.log(`\\n⚠️ Some tests failed (${results.length - successCount}/${results.length})`);
    process.exit(1);
  }

  console.log('\\n🎉 All tests passed!');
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
