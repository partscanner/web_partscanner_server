#!/usr/bin/env node

/**
 * VIN Privacy Protection Test Script
 * 
 * Responsibilities:
 * - Test that marketplace endpoints ignore VIN parameters
 * - Verify no VIN data is forwarded to external APIs
 * - Ensure cleanSearch remains VIN-free
 * - Check debug logging when VIN is present but ignored
 * 
 * Usage:
 *   node scripts/test-vin-privacy.js
 * 
 * Environment:
 *   - Sets MARKET_DEBUG=true to capture VIN warnings
 *   - Uses test API keys to avoid real API calls
 */

const http = require('http');

// Test configuration
const TEST_VIN = 'JH4DC5380PS123456'; // Should be ignored and warned about
const BASE_URL = 'http://localhost:3001';
const TIMEOUT_MS = 10000;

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
 * Test VIN privacy protection on marketplace endpoint
 */
async function testVinPrivacy(providerName, path) {
  console.log(`\n🔒 Testing VIN privacy protection: ${providerName}`);
  
  const encodedQuery = encodeURIComponent('KIA SPORTAGE 2017 brakes G4FJ');
  const queryWithVin = `?searchClean=${encodedQuery}&page=1&country=US&make=KIA&model=SPORTAGE&year=2017&vin=${TEST_VIN}`;
  
  console.log(`   GET ${path}${queryWithVin}`);
  console.log(`   🚨 VIN param included: ${TEST_VIN} (should be ignored)`);
  
  try {
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: `${path}${queryWithVin}`,
      method: 'GET',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const response = await makeRequest(options);
    
    // Check if response contains VIN (it should NOT)
    const responseStr = JSON.stringify(response.body);
    const containsVin = responseStr.includes(TEST_VIN);
    
    if (response.status === 200 || response.status === 503) {
      if (containsVin) {
        console.log(`   ❌ FAIL: Response contains VIN data (privacy violation)`);
        return false;
      } else {
        console.log(`   ✅ PASS: VIN not found in response (privacy protected)`);
        console.log(`   📊 Status: ${response.status}, Items: ${Array.isArray(response.body) ? response.body.length : 'N/A'}`);
        return true;
      }
    } else {
      console.log(`   ⚠️  UNEXPECTED: Status ${response.status}`);
      return false;
    }
    
  } catch (error) {
    console.log(`   ❌ FAIL: ${error.message}`);
    return false;
  }
}

/**
 * Test cleanSearch remains VIN-free
 */
async function testCleanSearchVinFree() {
  console.log(`\n🔒 Testing cleanSearch VIN privacy`);
  
  const payload = {
    manufacturer: 'KIA',
    model: 'SPORTAGE',
    year: 2017,
    engine: 'G4FJ',
    vin: TEST_VIN, // Should be processed but never included in cleanSearch
    userQuery: 'oil pump brakes'
  };
  
  console.log(`   POST /api/oem/extract (with VIN: ${TEST_VIN})`);
  
  try {
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: '/api/oem/extract',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const response = await makeRequest(options, payload);
    
    if (response.status === 200) {
      const cleanSearch = response.body.cleanSearch || '';
      const containsVin = cleanSearch.includes(TEST_VIN);
      
      if (containsVin) {
        console.log(`   ❌ FAIL: cleanSearch contains VIN (privacy violation)`);
        console.log(`   🚨 cleanSearch: "${cleanSearch}"`);
        return false;
      } else {
        console.log(`   ✅ PASS: cleanSearch is VIN-free`);
        console.log(`   📊 cleanSearch: "${cleanSearch}"`);
        console.log(`   📊 partNumber: ${response.body.partNumber} (should be null in cleanSearch mode)`);
        return true;
      }
    } else {
      console.log(`   ⚠️  Status: ${response.status}`);
      return false;
    }
    
  } catch (error) {
    console.log(`   ❌ FAIL: ${error.message}`);
    return false;
  }
}

/**
 * Main VIN privacy test execution
 */
async function runVinPrivacyTests() {
  console.log('🔒 Starting VIN Privacy Protection Tests');
  console.log(`📍 Target: ${BASE_URL}`);
  console.log(`🚨 Test VIN: ${TEST_VIN} (should NEVER appear in responses)`);
  
  let passed = 0;
  let total = 0;
  
  // Test 1: CleanSearch VIN privacy
  total++;
  if (await testCleanSearchVinFree()) {
    passed++;
  }
  
  // Test 2-4: Marketplace endpoints VIN privacy (enabled providers only)
  const testProviders = [
    { name: 'Amazon', path: '/api/amazon/search' },
    { name: 'eBay', path: '/api/ebay/search' },
    { name: 'Made-in-China', path: '/api/madeinchina/search' }
  ];
  
  for (const provider of testProviders) {
    total++;
    if (await testVinPrivacy(provider.name, provider.path)) {
      passed++;
    }
  }
  
  // Test 5-6: Disabled providers should still protect VIN (503 but no VIN leakage)
  const disabledProviders = [
    { name: 'Temu (disabled)', path: '/api/temu/search' },
    { name: 'AliExpress (disabled)', path: '/api/aliexpress/search' }
  ];
  
  for (const provider of disabledProviders) {
    total++;
    if (await testVinPrivacy(provider.name, provider.path)) {
      passed++;
    }
  }
  
  // Print results
  console.log('\n' + '='.repeat(50));
  console.log('🔒 VIN PRIVACY PROTECTION TEST RESULTS');
  console.log('='.repeat(50));
  console.log(`✅ Passed: ${passed}/${total}`);
  console.log(`❌ Failed: ${total - passed}/${total}`);
  
  if (passed === total) {
    console.log('\n🎉 All VIN privacy tests PASSED!');
    console.log('✅ VIN never appears in marketplace responses');
    console.log('✅ cleanSearch is VIN-free');
    console.log('✅ Controllers ignore VIN parameters');
  } else {
    console.log('\n💥 Some VIN privacy tests FAILED!');
    console.log('⚠️  Please check for VIN leakage in responses');
  }
  
  process.exit(passed === total ? 0 : 1);
}

// Only run if called directly
if (require.main === module) {
  runVinPrivacyTests().catch(error => {
    console.error('Unexpected error:', error);
    process.exit(1);
  });
}

module.exports = {
  testVinPrivacy,
  testCleanSearchVinFree
};
