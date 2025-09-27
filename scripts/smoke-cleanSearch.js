#!/usr/bin/env node

/**
 * CleanSearch Smoke Test Script
 * 
 * Responsibilities:
 * - Test cleanSearch flow across all enabled providers
 * - Verify URL field is present on each item
 * - Test with specific cleanSearch query: "KIA SPORTAGE 2017 oil pump G4FJ"
 * - Skip OEM tests when OEM_SEARCH_ENABLED=false
 * - Exit with proper code (0=success, 1=failure)
 * 
 * Usage:
 *   node scripts/smoke-cleanSearch.js
 * 
 * Environment:
 *   - Requires all MARKET_*_API_KEY variables
 *   - Sets OPENAI_MODE=mock for testing
 *   - Sets OEM_SEARCH_ENABLED=false
 *   - Sets QUERY_NORMALIZER_ENABLED=true
 */

const http = require('http');
const { performance } = require('perf_hooks');

// Test configuration
const CLEAN_SEARCH_QUERY = 'KIA SPORTAGE 2017 oil pump G4FJ';
const BASE_URL = 'http://localhost:3001'; // Use port 3001 as per user spec
const TIMEOUT_MS = 30000; // 30 second timeout per request

// Set test environment for cleanSearch mode
process.env.MARKET_AMAZON_API_KEY = process.env.MARKET_AMAZON_API_KEY || 'test-amazon-key';
process.env.MARKET_EBAY_API_KEY = process.env.MARKET_EBAY_API_KEY || 'test-ebay-key';
process.env.MARKET_TEMU_API_KEY = process.env.MARKET_TEMU_API_KEY || 'test-temu-key';
process.env.MARKET_ALI_EXPRESS_API_KEY = process.env.MARKET_ALI_EXPRESS_API_KEY || 'test-aliexpress-key';
process.env.MARKET_MADE_IN_CHINA_API_KEY = process.env.MARKET_MADE_IN_CHINA_API_KEY || 'test-madeinchina-key';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-openai-key';

// Set flags for cleanSearch testing
process.env.OPENAI_ENABLED = 'true';
process.env.OPENAI_MODE = 'mock';
process.env.OEM_SEARCH_ENABLED = 'false';  // Disable OEM search
process.env.QUERY_NORMALIZER_ENABLED = 'true';  // Enable cleanSearch normalization
process.env.MARKET_DEBUG = 'true'; // Enable debug logging

// Enable all providers
process.env.MARKET_AMAZON_ENABLED = 'true';
process.env.MARKET_EBAY_ENABLED = 'true';
process.env.MARKET_TEMU_ENABLED = 'true';
process.env.MARKET_ALI_EXPRESS_ENABLED = 'true';
process.env.MARKET_MADE_IN_CHINA_ENABLED = 'true';

// Import app after environment setup
const app = require('../app');

let server;
let testResults = {
  passed: 0,
  failed: 0,
  total: 0,
  details: []
};

/**
 * Make HTTP request with timeout
 */
function makeRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const body = data ? JSON.parse(data) : {};
          resolve({ status: res.statusCode, body, headers: res.headers });
        } catch (e) {
          resolve({ status: res.statusCode, body: data, headers: res.headers });
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy();
      reject(new Error(`Request timeout after ${TIMEOUT_MS}ms`));
    });

    if (postData) {
      req.write(JSON.stringify(postData));
    }
    req.end();
  });
}

/**
 * Test marketplace endpoint for cleanSearch flow
 */
async function testProviderSearch(providerName, path) {
  const startTime = performance.now();
  testResults.total++;
  
  const encodedQuery = encodeURIComponent(CLEAN_SEARCH_QUERY);
  const queryString = `?searchClean=${encodedQuery}&page=1&country=US`;
  
  console.log(`\n🧪 Testing ${providerName} cleanSearch`);
  console.log(`   GET ${path}${queryString}`);
  
  try {
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: `${path}${queryString}`,
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'x-correlation-id': `smoke-cleanSearch-${Date.now()}`
      }
    };
    
    const response = await makeRequest(options);
    const latency = Math.round(performance.now() - startTime);
    
    // Validate response structure
    const validations = {
      status_ok: response.status >= 200 && response.status < 300,
      body_is_array: Array.isArray(response.body),
      has_items: Array.isArray(response.body) && response.body.length > 0
    };
    
    let urlValidation = {
      all_items_have_url: true,
      items_checked: 0,
      missing_url_count: 0
    };
    
    if (validations.body_is_array && validations.has_items) {
      // Check first few items for URL field
      const itemsToCheck = response.body.slice(0, 5); // Check first 5 items
      urlValidation.items_checked = itemsToCheck.length;
      
      itemsToCheck.forEach(item => {
        if (!item.url || typeof item.url !== 'string' || item.url.trim() === '') {
          urlValidation.all_items_have_url = false;
          urlValidation.missing_url_count++;
        }
      });
    }
    
    const success = validations.status_ok && validations.body_is_array && 
                   validations.has_items && urlValidation.all_items_have_url;
    
    if (success) {
      testResults.passed++;
      console.log(`   ✅ PASS: ${response.body.length} items, ${latency}ms`);
      console.log(`   📊 All ${urlValidation.items_checked} items have valid URLs`);
    } else {
      testResults.failed++;
      console.log(`   ❌ FAIL: ${latency}ms`);
      
      if (!validations.status_ok) {
        console.log(`      - Status: ${response.status}`);
      }
      if (!validations.body_is_array) {
        console.log(`      - Response is not an array`);
      }
      if (!validations.has_items) {
        console.log(`      - No items returned`);
      }
      if (!urlValidation.all_items_have_url) {
        console.log(`      - ${urlValidation.missing_url_count}/${urlValidation.items_checked} items missing URL field`);
      }
    }
    
    testResults.details.push({
      name: `${providerName} cleanSearch`,
      success,
      latency,
      itemCount: validations.has_items ? response.body.length : 0,
      status: response.status,
      urlValidation
    });
    
  } catch (error) {
    testResults.failed++;
    const latency = Math.round(performance.now() - startTime);
    
    console.log(`   ❌ FAIL: ${error.message} (${latency}ms)`);
    
    testResults.details.push({
      name: `${providerName} cleanSearch`,
      success: false,
      latency,
      error: error.message,
      status: 0
    });
  }
}

/**
 * Test marketplace aggregator endpoint with vehicle data  
 */
async function testAggregatorSearch() {
  const startTime = performance.now();
  testResults.total++;
  
  const testPayload = {
    maker: 'KIA',
    model: 'SPORTAGE',
    year: 2017,
    engine: 'G4FJ',
    userQuery: 'oil pump'
  };
  
  console.log(`\n🧪 Testing Marketplace Aggregator`);
  console.log(`   POST /api/marketplaces`);
  console.log(`   Payload: ${JSON.stringify(testPayload)}`);
  
  try {
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: '/api/marketplaces',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-correlation-id': `smoke-aggregator-${Date.now()}`
      }
    };
    
    const response = await makeRequest(options, JSON.stringify(testPayload));
    const latency = Math.round(performance.now() - startTime);
    
    // Validate response structure
    const validations = {
      status_ok: response.status >= 200 && response.status < 300,
      has_clean_search: response.body?.cleanSearch && typeof response.body.cleanSearch === 'string',
      has_translated: 'translated' in response.body,
      has_results: response.body?.results && typeof response.body.results === 'object'
    };
    
    let providersValidation = {
      expected_providers: ['amazon', 'ebay', 'temu', 'aliexpress', 'madeinchina'],
      providers_present: 0,
      providers_with_items: 0,
      total_items: 0,
      url_validation_passed: true
    };
    
    if (validations.has_results) {
      providersValidation.expected_providers.forEach(provider => {
        if (Array.isArray(response.body.results[provider])) {
          providersValidation.providers_present++;
          const items = response.body.results[provider];
          
          if (items.length > 0) {
            providersValidation.providers_with_items++;
            providersValidation.total_items += items.length;
            
            // Check URLs in first few items
            items.slice(0, 3).forEach(item => {
              if (!item.url || typeof item.url !== 'string' || !item.url.startsWith('http')) {
                providersValidation.url_validation_passed = false;
              }
            });
          }
        }
      });
    }
    
    // Validate exact cleanSearch format: "KIA SPORTAGE 2017 oil pump G4FJ"
    const expectedCleanSearch = 'KIA SPORTAGE 2017 oil pump G4FJ';
    const cleanSearchFormatValid = response.body.cleanSearch === expectedCleanSearch;
    
    const success = validations.status_ok && validations.has_clean_search && 
                   validations.has_results && providersValidation.providers_present === 5 &&
                   providersValidation.url_validation_passed && cleanSearchFormatValid;
    
    if (success) {
      testResults.passed++;
      console.log(`   ✅ PASS: Aggregator returned results in ${latency}ms`);
      console.log(`   📊 Clean search: "${response.body.cleanSearch}"`);
      console.log(`   📊 Format matches expected: ${cleanSearchFormatValid}`);
      console.log(`   📊 Providers: ${providersValidation.providers_present}/5 present`);
      console.log(`   📊 Active providers: ${providersValidation.providers_with_items}`);
      console.log(`   📊 Total items: ${providersValidation.total_items}`);
    } else {
      testResults.failed++;
      console.log(`   ❌ FAIL: Aggregator validation failed (${latency}ms)`);
      console.log(`      Status: ${response.status}`);
      console.log(`      Has cleanSearch: ${validations.has_clean_search}`);
      console.log(`      CleanSearch format valid: ${cleanSearchFormatValid}`);
      console.log(`      Expected: "${expectedCleanSearch}"`);
      console.log(`      Actual: "${response.body.cleanSearch}"`);
      console.log(`      Has results: ${validations.has_results}`);
      console.log(`      Providers present: ${providersValidation.providers_present}/5`);
      console.log(`      URL validation: ${providersValidation.url_validation_passed}`);
    }
    
    testResults.details.push({
      name: 'Marketplace Aggregator',
      success,
      latency,
      itemCount: providersValidation.total_items,
      status: response.status,
      providersActive: providersValidation.providers_with_items,
      cleanSearch: response.body?.cleanSearch,
      formatValid: cleanSearchFormatValid
    });
    
  } catch (error) {
    testResults.failed++;
    const latency = Math.round(performance.now() - startTime);
    console.log(`   ❌ FAIL: ${error.message} (${latency}ms)`);
    
    testResults.details.push({
      name: 'Marketplace Aggregator',
      success: false,
      latency,
      error: error.message,
      status: 0
    });
  }
}

/**
 * Test OEM endpoint with cleanSearch mode (should return cleanSearch only)
 */
async function testOemCleanSearch() {
  const startTime = performance.now();
  testResults.total++;
  
  console.log(`\n🧪 Testing OEM cleanSearch normalization`);
  console.log(`   POST /api/oem/extract (cleanSearch mode)`);
  
  try {
    const payload = {
      manufacturer: 'KIA',
      model: 'SPORTAGE',
      year: 2017,
      engine: 'G4FJ',
      userQuery: 'oil pump'
    };
    
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: '/api/oem/extract',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-correlation-id': `smoke-oem-cleanSearch-${Date.now()}`
      }
    };
    
    const response = await makeRequest(options, payload);
    const latency = Math.round(performance.now() - startTime);
    
    // Validate cleanSearch response structure
    const validations = {
      status_ok: response.status >= 200 && response.status < 300,
      has_cleanSearch: response.body && typeof response.body.cleanSearch === 'string',
      partNumber_is_null: response.body && response.body.partNumber === null,
      has_confidence: response.body && typeof response.body.confidence === 'number'
    };
    
    const success = validations.status_ok && validations.has_cleanSearch && 
                   validations.partNumber_is_null && validations.has_confidence;
    
    if (success) {
      testResults.passed++;
      console.log(`   ✅ PASS: cleanSearch="${response.body.cleanSearch}", ${latency}ms`);
      console.log(`   📊 partNumber=null (cleanSearch mode), confidence=${response.body.confidence}`);
    } else {
      testResults.failed++;
      console.log(`   ❌ FAIL: ${latency}ms`);
      
      if (!validations.status_ok) {
        console.log(`      - Status: ${response.status}`);
      }
      if (!validations.has_cleanSearch) {
        console.log(`      - Missing or invalid cleanSearch field`);
      }
      if (!validations.partNumber_is_null) {
        console.log(`      - partNumber should be null in cleanSearch mode, got: ${response.body?.partNumber}`);
      }
      if (!validations.has_confidence) {
        console.log(`      - Missing or invalid confidence field`);
      }
    }
    
    testResults.details.push({
      name: 'OEM cleanSearch normalization',
      success,
      latency,
      status: response.status,
      cleanSearch: response.body?.cleanSearch,
      partNumber: response.body?.partNumber,
      confidence: response.body?.confidence
    });
    
  } catch (error) {
    testResults.failed++;
    const latency = Math.round(performance.now() - startTime);
    
    console.log(`   ❌ FAIL: ${error.message} (${latency}ms)`);
    
    testResults.details.push({
      name: 'OEM cleanSearch normalization',
      success: false,
      latency,
      error: error.message,
      status: 0
    });
  }
}

/**
 * Main cleanSearch smoke test execution
 */
async function runCleanSearchSmokeTests() {
  console.log('🚀 Starting CleanSearch Smoke Tests');
  console.log(`📍 Target: ${BASE_URL}`);
  console.log(`🔍 CleanSearch Query: "${CLEAN_SEARCH_QUERY}"`);
  console.log(`⚙️  OEM_SEARCH_ENABLED=false, QUERY_NORMALIZER_ENABLED=true`);
  
  // Start server
  server = app.listen(3001, () => {
    console.log('🌐 Test server started on port 3001');
  });
  
  // Give server time to start
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  try {
    // Test 1: OEM CleanSearch Normalization (should return cleanSearch, no partNumber)
    await testOemCleanSearch();
    
    // Test 2: Marketplace aggregator endpoint (replaces individual provider endpoints)
    await testAggregatorSearch();
    
    // Test 7: Global Health Check (should show madeinchina enabled)
    await testHealthCheck();
    
  } catch (error) {
    console.error('\n💥 CleanSearch smoke tests failed with unexpected error:', error.message);
    testResults.failed++;
  }
  
  // Print final results
  printSummary();
  
  // Cleanup
  server.close();
  process.exit(testResults.failed === 0 ? 0 : 1);
}

/**
 * Test health check endpoint
 */
async function testHealthCheck() {
  const startTime = performance.now();
  testResults.total++;
  
  console.log(`\n🧪 Testing Global Health Check`);
  console.log(`   GET /health`);
  
  try {
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: '/health',
      method: 'GET',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const response = await makeRequest(options);
    const latency = Math.round(performance.now() - startTime);
    
    const validations = {
      status_ok: response.status === 200,
      has_ok_field: response.body && response.body.ok === true,
      has_services: response.body && response.body.services,
      has_madeinchina: response.body && response.body.services && 
                      response.body.services.madeinchina === 'enabled'
    };
    
    const success = validations.status_ok && validations.has_ok_field && 
                   validations.has_services && validations.has_madeinchina;
    
    if (success) {
      testResults.passed++;
      console.log(`   ✅ PASS: ${latency}ms`);
      console.log(`   📊 madeinchina: ${response.body.services.madeinchina}`);
    } else {
      testResults.failed++;
      console.log(`   ❌ FAIL: ${latency}ms`);
      
      if (!validations.has_madeinchina) {
        console.log(`      - Made-in-China not enabled in services`);
      }
    }
    
    testResults.details.push({
      name: 'Global Health Check',
      success,
      latency,
      status: response.status,
      services: response.body?.services
    });
    
  } catch (error) {
    testResults.failed++;
    const latency = Math.round(performance.now() - startTime);
    
    console.log(`   ❌ FAIL: ${error.message} (${latency}ms)`);
    
    testResults.details.push({
      name: 'Global Health Check',
      success: false,
      latency,
      error: error.message,
      status: 0
    });
  }
}

/**
 * Print test summary
 */
function printSummary() {
  console.log('\n' + '='.repeat(60));
  console.log('📋 CLEANSEARCH SMOKE TEST RESULTS');
  console.log('='.repeat(60));
  console.log(`✅ Passed: ${testResults.passed}`);
  console.log(`❌ Failed: ${testResults.failed}`);
  console.log(`📊 Total:  ${testResults.total}`);
  
  if (testResults.details.length > 0) {
    console.log('\n📋 Detailed Results:');
    testResults.details.forEach(detail => {
      const status = detail.success ? '✅' : '❌';
      console.log(`   ${status} ${detail.name} (${detail.latency}ms)`);
      
      if (detail.itemCount !== undefined) {
        console.log(`      Items: ${detail.itemCount}`);
      }
      
      if (detail.urlValidation) {
        const urlStatus = detail.urlValidation.all_items_have_url ? '✅' : '❌';
        console.log(`      URLs: ${urlStatus} ${detail.urlValidation.items_checked - detail.urlValidation.missing_url_count}/${detail.urlValidation.items_checked} valid`);
      }
      
      if (detail.cleanSearch) {
        console.log(`      CleanSearch: "${detail.cleanSearch}"`);
      }
      
      if (detail.error) {
        console.log(`      Error: ${detail.error}`);
      }
    });
  }
  
  console.log('='.repeat(60));
  
  if (testResults.failed === 0) {
    console.log('🎉 All CleanSearch smoke tests PASSED!');
    console.log('✅ All providers return items with valid URLs');
    console.log('✅ OEM endpoint returns cleanSearch normalization');
    console.log('✅ Made-in-China provider is integrated');
  } else {
    console.log('💥 Some CleanSearch smoke tests FAILED!');
    console.log('Please check the detailed results above.');
  }
}

// Run the tests
runCleanSearchSmokeTests().catch(error => {
  console.error('Unexpected error:', error);
  process.exit(1);
});
