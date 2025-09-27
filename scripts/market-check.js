#!/usr/bin/env node
/**
 * Market Integration Test Script
 * 
 * Performs real API calls to Amazon, eBay, and Made-in-China RapidAPI endpoints
 * using the current environment configuration. Validates responses and provides
 * cURL examples for manual testing.
 * 
 * Usage: node scripts/market-check.js
 * Environment: Requires MARKET_DEBUG=true for detailed logging
 * 
 * @module scripts/market-check
 */

const path = require('path');
const { createHttpClient } = require('../src/utils/http');

// Load environment configuration
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { amazon, ebay, madeInChina, config, maskKey } = require('../src/config/env');

// Force debug mode for this test
process.env.MARKET_DEBUG = 'true';

/**
 * Test Amazon Real-Time Data API
 * @returns {Promise<Object>} Test result
 */
async function testAmazon() {
  console.log('\n🛒 Testing Amazon Real-Time Data API...');
  
  try {
    // Build query parameters using configurable names
    const queryParams = new URLSearchParams();
    queryParams.set(amazon.queryParam, 'toyota brake pads');
    queryParams.set(amazon.countryParam, 'US');
    queryParams.set(amazon.pageParam, '1');
    queryParams.set(amazon.sortParam, amazon.sortDefault);
    queryParams.set(amazon.conditionParam, amazon.conditionDefault);

    const fullUrl = `${amazon.baseUrl}${amazon.searchPath}?${queryParams.toString()}`;
    
    console.log(`   📡 URL: ${fullUrl}`);
    console.log(`   🔑 API Key: ${maskKey(amazon.apiKey)}`);
    console.log(`   🏠 Host: ${amazon.host}`);
    
    // Create temporary HTTP client for this test
    const testClient = createHttpClient({
      timeoutMs: amazon.timeoutMs,
      baseURL: amazon.baseUrl,
      headers: {
        'x-rapidapi-key': amazon.apiKey,
        'x-rapidapi-host': amazon.host,
        'Accept': 'application/json'
      }
    });
    
    const response = await testClient.get(`${amazon.searchPath}?${queryParams.toString()}`);

    const data = response.data;
    const items = extractItemsCount(data, ['products', 'data', 'results', 'items']);
    
    console.log(`   ✅ Status: ${response.status}`);
    console.log(`   📦 Items found: ${items}`);
    console.log(`   🔧 Response keys: [${Object.keys(data || {}).join(', ')}]`);
    
    return {
      provider: 'amazon',
      success: response.status === 200, // Accept 200 even with 0 items for path validation
      status: response.status,
      itemCount: items,
      error: null,
      curlCommand: `curl -H "x-rapidapi-key: YOUR_KEY" -H "x-rapidapi-host: ${amazon.host}" "${fullUrl}"`
    };

  } catch (error) {
    console.log(`   ❌ Error: ${error.message}`);
    console.log(`   📊 Status: ${error.status || error.response?.status || 'Network Error'}`);
    
    if (error.status || error.response?.status) {
      const errorData = error.data || error.response?.data;
      const responseKeys = errorData && typeof errorData === 'object' 
        ? Object.keys(errorData) : [];
      console.log(`   🔧 Error response keys: [${responseKeys.join(', ')}]`);
      
      const errorStatus = error.status || error.response?.status;
      if (errorStatus === 403) {
        console.log(`   💡 Hint: Check subscription, key/app binding, or host/path mismatch`);
        console.log(`   🔍 Host/BaseURL check: ${amazon.host} vs ${new URL(amazon.baseUrl).hostname}`);
      } else if (errorStatus === 404) {
        console.log(`   💡 Hint: Wrong path — check AMAZON_SEARCH_PATH env`);
      }
    }
    
    return {
      provider: 'amazon',
      success: false,
      status: error.status || error.response?.status || 0,
      itemCount: 0,
      error: error.message,
      curlCommand: `curl -H "x-rapidapi-key: YOUR_KEY" -H "x-rapidapi-host: ${amazon.host}" "${amazon.baseUrl}${amazon.searchPath}?${amazon.queryParam}=test&${amazon.countryParam}=US&${amazon.pageParam}=1"`
    };
  }
}

/**
 * Test eBay Real-Time Data API (Primary + Fallback)
 * @returns {Promise<Object>} Test result
 */
async function testEbay() {
  console.log('\n🛍️ Testing eBay Real-Time Data API...');
  
  // Test primary endpoint
  console.log('   🎯 Testing primary endpoint...');
  const primaryResult = await testEbayEndpoint('primary', {
    path: ebay.searchPath,
    params: {
      [ebay.searchQueryParam]: 'iphone',
      [ebay.searchLimitParam]: '50'
    }
  });

  if (primaryResult.success) {
    console.log('   ✅ Primary endpoint successful');
    return { ...primaryResult, searchType: 'primary' };
  }

  // Test fallback endpoint
  console.log('   🔄 Primary failed, testing fallback endpoint...');
  const fallbackResult = await testEbayEndpoint('fallback', {
    path: ebay.fallbackPath,
    params: {
      [ebay.fallbackQueryParam]: 'iphone',
      [ebay.fallbackTldParam]: ebay.fallbackTldDefault
    }
  });

  return { ...fallbackResult, searchType: 'fallback', primaryFailed: true };
}

/**
 * Test a specific eBay endpoint
 * @param {string} type - 'primary' or 'fallback'
 * @param {Object} config - Endpoint configuration
 * @returns {Promise<Object>} Test result
 */
async function testEbayEndpoint(type, endpointConfig) {
  try {
    const queryParams = new URLSearchParams(endpointConfig.params);
    const fullUrl = `${ebay.baseUrl}${endpointConfig.path}?${queryParams.toString()}`;
    
    console.log(`      📡 URL: ${fullUrl}`);
    console.log(`      🔑 API Key: ${maskKey(ebay.apiKey)}`);
    console.log(`      🏠 Host: ${ebay.host}`);
    
    // Create temporary HTTP client for this test
    const testClient = createHttpClient({
      timeoutMs: ebay.timeoutMs,
      baseURL: ebay.baseUrl,
      headers: {
        'x-rapidapi-key': ebay.apiKey,
        'x-rapidapi-host': ebay.host,
        'Accept': 'application/json'
      }
    });
    
    const response = await testClient.get(`${endpointConfig.path}?${queryParams.toString()}`);

    const data = response.data;
    const items = extractItemsCount(data, ['data', 'results', 'items', 'products']);
    
    console.log(`      ✅ Status: ${response.status}`);
    console.log(`      📦 Items found: ${items}`);
    console.log(`      🔧 Response keys: [${Object.keys(data || {}).join(', ')}]`);
    
    return {
      provider: 'ebay',
      success: response.status === 200, // Accept 200 even with 0 items for path validation
      status: response.status,
      itemCount: items,
      error: null,
      curlCommand: `curl -H "x-rapidapi-key: YOUR_KEY" -H "x-rapidapi-host: ${ebay.host}" "${fullUrl}"`
    };

  } catch (error) {
    console.log(`      ❌ Error: ${error.message}`);
    console.log(`      📊 Status: ${error.response?.status || 'Network Error'}`);
    
    if (error.status || error.response?.status) {
      const errorData = error.data || error.response?.data;
      const responseKeys = errorData && typeof errorData === 'object' 
        ? Object.keys(errorData) : [];
      console.log(`      🔧 Error response keys: [${responseKeys.join(', ')}]`);
      
      const errorStatus = error.status || error.response?.status;
      if (errorStatus === 403) {
        console.log(`      💡 Hint: Check subscription, key/app binding, or host/path mismatch`);
        console.log(`      🔍 Host/BaseURL check: ${ebay.host} vs ${new URL(ebay.baseUrl).hostname}`);
      } else if (errorStatus === 404) {
        console.log(`      💡 Hint: Wrong path — check EBAY_${type.toUpperCase()}_PATH env`);
      }
    }
    
    return {
      provider: 'ebay',
      success: false,
      status: error.status || error.response?.status || 0,
      itemCount: 0,
      error: error.message,
      curlCommand: `curl -H "x-rapidapi-key: YOUR_KEY" -H "x-rapidapi-host: ${ebay.host}" "${ebay.baseUrl}${endpointConfig.path}?${new URLSearchParams(endpointConfig.params).toString()}"`
    };
  }
}

/**
 * Test Made-in-China ECommerce API
 * @returns {Promise<Object>} Test result
 */
async function testMadeInChina() {
  console.log('\n🏭 Testing Made-in-China ECommerce API...');
  
  try {
    // Build query parameters using configurable names
    const queryParams = new URLSearchParams();
    queryParams.set(madeInChina.queryParam, 'brake pads');
    queryParams.set(madeInChina.countryParam, madeInChina.countryDefault);
    queryParams.set(madeInChina.sortParam, madeInChina.sortDefault);
    queryParams.set(madeInChina.categoryParam, madeInChina.categoryDefault);

    const fullUrl = `${madeInChina.baseUrl}${madeInChina.searchPath}?${queryParams.toString()}`;
    
    console.log(`   📡 URL: ${fullUrl}`);
    console.log(`   🔑 API Key: ${maskKey(madeInChina.apiKey)}`);
    console.log(`   🏠 Host: ${madeInChina.host}`);
    
    // Create temporary HTTP client for this test
    const testClient = createHttpClient({
      timeoutMs: madeInChina.timeoutMs,
      baseURL: madeInChina.baseUrl,
      headers: {
        'x-rapidapi-key': madeInChina.apiKey,
        'x-rapidapi-host': madeInChina.host,
        'Accept': 'application/json'
      }
    });
    
    const response = await testClient.get(`${madeInChina.searchPath}?${queryParams.toString()}`);

    const data = response.data;
    const items = extractItemsCount(data, ['data', 'results', 'items', 'products']);
    
    console.log(`   ✅ Status: ${response.status}`);
    console.log(`   📦 Items found: ${items}`);
    console.log(`   🔧 Response keys: [${Object.keys(data || {}).join(', ')}]`);
    
    return {
      provider: 'madeinchina',
      success: response.status === 200, // Accept 200 even with 0 items for path validation
      status: response.status,
      itemCount: items,
      error: null,
      curlCommand: `curl -H "x-rapidapi-key: YOUR_KEY" -H "x-rapidapi-host: ${madeInChina.host}" "${fullUrl}"`
    };

  } catch (error) {
    console.log(`   ❌ Error: ${error.message}`);
    console.log(`   📊 Status: ${error.status || error.response?.status || 'Network Error'}`);
    
    if (error.status || error.response?.status) {
      const errorData = error.data || error.response?.data;
      const responseKeys = errorData && typeof errorData === 'object' 
        ? Object.keys(errorData) : [];
      console.log(`   🔧 Error response keys: [${responseKeys.join(', ')}]`);
      
      const errorStatus = error.status || error.response?.status;
      if (errorStatus === 403) {
        console.log(`   💡 Hint: Check subscription, key/app binding, or host/path mismatch`);
        console.log(`   🔍 Host/BaseURL check: ${madeInChina.host} vs ${new URL(madeInChina.baseUrl).hostname}`);
      } else if (errorStatus === 404) {
        console.log(`   💡 Hint: Wrong path — check MIC_SEARCH_PATH env`);
      }
    }
    
    return {
      provider: 'madeinchina',
      success: false,
      status: error.status || error.response?.status || 0,
      itemCount: 0,
      error: error.message,
      curlCommand: `curl -H "x-rapidapi-key: YOUR_KEY" -H "x-rapidapi-host: ${madeInChina.host}" "${fullUrl}"`
    };
  }
}

/**
 * Extract item count from API response
 * @param {Object} data - API response data
 * @param {string[]} possibleKeys - Possible array keys to check
 * @returns {number} Number of items found
 */
function extractItemsCount(data, possibleKeys) {
  if (!data || typeof data !== 'object') {
    return 0;
  }
  
  // Check if data itself is an array
  if (Array.isArray(data)) {
    return data.length;
  }
  
  // Check possible array keys
  for (const key of possibleKeys) {
    if (data[key] && Array.isArray(data[key])) {
      return data[key].length;
    }
  }
  
  return 0;
}

/**
 * Print cURL examples for manual testing
 * @param {Array} results - Test results from all providers
 */
function printCurlExamples(results) {
  console.log('\n📋 cURL Examples for Manual Testing:');
  console.log('=' .repeat(80));
  
  results.forEach(result => {
    console.log(`\n# ${result.provider.toUpperCase()} (${result.success ? 'PASSED' : 'FAILED'})`);
    console.log(result.curlCommand.replace('YOUR_KEY', 'your_actual_api_key_here'));
  });
  
  console.log('\n💡 Replace "your_actual_api_key_here" with your real RapidAPI key');
  console.log('💡 Expected: HTTP 200 with non-empty results array');
}

/**
 * Main test execution
 */
async function main() {
  console.log('🧪 RapidAPI Market Integration Test');
  console.log('=' .repeat(50));
  
  // Show current configuration
  console.log('\n⚙️ Current Configuration:');
  console.log(`   Debug Mode: ${config.features.marketDebug}`);
  console.log(`   Node Env: ${config.nodeEnv}`);
  
  console.log('\n📊 Provider Status:');
  console.log(`   Amazon: ${amazon.enabled ? '✅ Enabled' : '❌ Disabled'} (${maskKey(amazon.apiKey)})`);
  console.log(`   eBay: ${ebay.enabled ? '✅ Enabled' : '❌ Disabled'} (${maskKey(ebay.apiKey)})`);
  console.log(`   Made-in-China: ${madeInChina.enabled ? '✅ Enabled' : '❌ Disabled'} (${maskKey(madeInChina.apiKey)})`);

  const results = [];
  let successCount = 0;

  // Test enabled providers
  if (amazon.enabled) {
    const amazonResult = await testAmazon();
    results.push(amazonResult);
    if (amazonResult.success) successCount++;
  } else {
    console.log('\n🛒 Amazon: SKIPPED (disabled)');
  }

  if (ebay.enabled) {
    const ebayResult = await testEbay();
    results.push(ebayResult);
    if (ebayResult.success) successCount++;
  } else {
    console.log('\n🛍️ eBay: SKIPPED (disabled)');
  }

  if (madeInChina.enabled) {
    const micResult = await testMadeInChina();
    results.push(micResult);
    if (micResult.success) successCount++;
  } else {
    console.log('\n🏭 Made-in-China: SKIPPED (disabled)');
  }

  // Print summary
  console.log('\n📈 Test Summary:');
  console.log('=' .repeat(50));
  console.log(`   Total providers tested: ${results.length}`);
  console.log(`   Successful: ${successCount}`);
  console.log(`   Failed: ${results.length - successCount}`);
  
  results.forEach(result => {
    const status = result.success ? '✅' : '❌';
    console.log(`   ${status} ${result.provider}: ${result.status} (${result.itemCount} items)`);
    if (result.error) {
      console.log(`      Error: ${result.error}`);
    }
  });

  // Print cURL examples
  printCurlExamples(results);

  // Exit with error code if all tests failed
  if (successCount === 0 && results.length > 0) {
    console.log('\n❌ All enabled provider tests failed!');
    process.exit(1);
  }

  console.log('\n🎉 Market integration test completed');
  process.exit(0);
}

// Handle uncaught errors
process.on('unhandledRejection', (error) => {
  console.error('\n💥 Unhandled promise rejection:', error.message);
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  console.error('\n💥 Uncaught exception:', error.message);
  process.exit(1);
});

// Run the tests
if (require.main === module) {
  main().catch((error) => {
    console.error('\n💥 Test script failed:', error.message);
    process.exit(1);
  });
}

module.exports = {
  testAmazon,
  testEbay,
  testMadeInChina,
  extractItemsCount
};
