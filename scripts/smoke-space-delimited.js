#!/usr/bin/env node
/**
 * Space-Delimited CleanSearch Format Smoke Test
 * 
 * Tests the new space-delimited cleanSearch format (no commas, no dashes):
 * "Maker Model Year Submodel EngineName UserQueryEn"
 * 
 * Usage: node scripts/smoke-space-delimited.js
 * Requirements: Backend running on http://localhost:3001
 * 
 * @module scripts/smoke-space-delimited
 */

const path = require('path');
const { createHttpClient } = require('../src/utils/http');

// Load environment configuration
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Test configuration
const BASE_URL = 'http://localhost:3001';
const ENDPOINT = '/api/marketplaces';

/**
 * Test cases for space-delimited cleanSearch format
 */
const testCases = [
  {
    name: 'Hebrew input (expect: "ALFA ROMEO 159 2009  939A5000 brakes")',
    body: {
      "maker": "ALFA ROMEO",
      "model": "159",
      "year": "2009",
      "engineName": "939A5000",
      "userQuery": "בלמים",
      "translated": "brakes"
    },
    expectedCleanSearch: "ALFA ROMEO 159 2009 939A5000 brakes",
    expectedUserQuery: "brakes"
  },
  {
    name: 'English input (expect: "KIA SPORTAGE 2017 G4FJ oil pump")',
    body: {
      "maker": "KIA",
      "model": "SPORTAGE", 
      "year": "2017",
      "engineName": "G4FJ",
      "userQuery": "oil pump",
      "translated": "oil pump"
    },
    expectedCleanSearch: "KIA SPORTAGE 2017 G4FJ oil pump",
    expectedUserQuery: "oil pump"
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
 * Perform space-delimited cleanSearch test
 * @param {Object} testCase - Test case configuration
 * @returns {Promise<Object>} Test result
 */
async function testSpaceDelimitedFormat(testCase) {
  console.log(`\\n🧪 Testing: ${testCase.name}`);
  console.log('=' .repeat(80));
  
  try {
    const startTime = Date.now();
    
    // Log the request body
    console.log('📤 Request Body:', JSON.stringify(testCase.body, null, 2));
    console.log(`🎯 Expected cleanSearch: "${testCase.expectedCleanSearch}"`);
    console.log(`🎯 Expected userQuery: "${testCase.expectedUserQuery}"`);
    
    // Make the POST request
    const response = await httpClient.post(ENDPOINT, testCase.body);
    const latency = Date.now() - startTime;
    
    // Handle response data
    const responseData = response.data || response;
    
    console.log(`\\n📊 Response Status: ${response.status}`);
    console.log(`⏱️ Latency: ${latency}ms`);
    console.log(`🔍 Actual cleanSearch: "${responseData.cleanSearch}"`);
    console.log(`🎯 Format Matches: ${responseData.cleanSearch === testCase.expectedCleanSearch ? '✅' : '❌'}`);
    
    if (responseData.parts && responseData.parts.userQuery) {
      console.log(`🔤 Actual userQuery: "${responseData.parts.userQuery}"`);
      console.log(`🎯 UserQuery Matches: ${responseData.parts.userQuery === testCase.expectedUserQuery ? '✅' : '❌'}`);
    }
    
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
          const id = firstItem.id || firstItem.asin || firstItem.itemId || 'No ID';
          console.log(`      🏷️ Sample: "${title.substring(0, 60)}${title.length > 60 ? '...' : ''}"`);
          console.log(`      🆔 ID: ${id}`);
        }
      }
    });
    
    // Calculate total items
    const totalItems = Object.values(results)
      .reduce((total, providerResults) => total + (Array.isArray(providerResults) ? providerResults.length : 0), 0);
    
    console.log(`\\n📊 Summary: ${totalItems} total items across all providers`);
    
    const formatMatches = responseData.cleanSearch === testCase.expectedCleanSearch;
    const userQueryMatches = responseData.parts?.userQuery === testCase.expectedUserQuery;
    
    console.log(`🎯 Space-delimited format: ${formatMatches ? '✅ CORRECT' : '❌ INCORRECT'}`);
    console.log(`🔤 English userQuery: ${userQueryMatches ? '✅ CORRECT' : '❌ INCORRECT'}`);
    
    return {
      testCase: testCase.name,
      success: response.status === 200,
      status: response.status,
      actualCleanSearch: responseData.cleanSearch,
      expectedCleanSearch: testCase.expectedCleanSearch,
      formatMatches,
      actualUserQuery: responseData.parts?.userQuery,
      expectedUserQuery: testCase.expectedUserQuery,
      userQueryMatches,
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
  console.log('🎯 Space-Delimited CleanSearch Format Smoke Test');
  console.log('=' .repeat(80));
  console.log(`📡 Testing endpoint: ${BASE_URL}${ENDPOINT}`);
  console.log(`⏰ Started at: ${new Date().toISOString()}`);
  console.log(`🎨 New format: "Maker Model Year Submodel EngineName UserQueryEn" (space-delimited, no commas/dashes)`);
  
  const results = [];
  let successCount = 0;
  let formatMatchCount = 0;
  let userQueryMatchCount = 0;

  // Run all test cases
  for (const testCase of testCases) {
    const result = await testSpaceDelimitedFormat(testCase);
    results.push(result);
    
    if (result.success) {
      successCount++;
    }
    
    if (result.formatMatches) {
      formatMatchCount++;
    }
    
    if (result.userQueryMatches) {
      userQueryMatchCount++;
    }
    
    // Wait between tests to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  // Print overall summary
  console.log('\\n🎯 Overall Test Summary');
  console.log('=' .repeat(80));
  console.log(`📊 Tests Run: ${results.length}`);
  console.log(`✅ Successful: ${successCount}`);
  console.log(`🎨 Format Matches: ${formatMatchCount}/${results.length}`);
  console.log(`🔤 UserQuery Matches: ${userQueryMatchCount}/${results.length}`);
  console.log(`❌ Failed: ${results.length - successCount}`);
  
  results.forEach(result => {
    const status = result.success ? '✅' : '❌';
    const format = result.formatMatches ? '🎯' : '❌';
    const userQuery = result.userQueryMatches ? '🔤' : '❌';
    console.log(`   ${status} ${format} ${userQuery} ${result.testCase}: ${result.status} (${result.totalItems || 0} items)`);
    
    if (result.success) {
      console.log(`      📋 Actual: "${result.actualCleanSearch}"`);
      console.log(`      🎯 Expected: "${result.expectedCleanSearch}"`);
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
  } else if (formatMatchCount < results.length || userQueryMatchCount < results.length) {
    console.log(`\\n⚠️ Format/UserQuery mismatches detected!`);
    process.exit(1);  
  }

  console.log('\\n🎉 All tests passed with correct space-delimited format!');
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
