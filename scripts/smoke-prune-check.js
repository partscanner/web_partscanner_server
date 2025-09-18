/**
 * Smoke test script for pre-prune safety gate
 * 
 * Purpose: Verify marketplace routes are functional before legacy file deletion
 * Usage: node scripts/smoke-prune-check.js
 * 
 * Tests:
 * - GET /api/amazon/search?searchClean=test → expect 200 or 503
 * - GET /api/ebay/search?searchClean=test → expect 200 or 503  
 * - GET /api/temu/search?searchClean=test → expect 200 or 503
 * 
 * Exit codes:
 * - 0: All tests passed (200 or 503 responses)
 * - 1: Any test failed (non-200/503 response)
 */

const request = require('supertest');
const app = require('../app.js');

async function smokeTest() {
  console.log('🚦 Running marketplace smoke tests...\n');
  
  let allPassed = true;
  const results = [];
  
  // Test endpoints with expected responses
  const tests = [
    { name: 'Amazon', path: '/api/amazon/search?searchClean=test' },
    { name: 'eBay', path: '/api/ebay/search?searchClean=test' },
    { name: 'Temu', path: '/api/temu/search?searchClean=test' }
  ];
  
  for (const test of tests) {
    try {
      console.log(`Testing ${test.name}: GET ${test.path}`);
      
      const response = await request(app)
        .get(test.path)
        .timeout(5000);
      
      const status = response.status;
      const isValid = status === 200 || status === 503;
      
      if (isValid) {
        console.log(`✅ ${test.name}: ${status} ${status === 200 ? '(OK)' : '(Service Disabled)'}`);
        results.push({ name: test.name, status, result: 'PASS' });
      } else {
        console.log(`❌ ${test.name}: ${status} (UNEXPECTED)`);
        results.push({ name: test.name, status, result: 'FAIL' });
        allPassed = false;
      }
    } catch (error) {
      console.log(`❌ ${test.name}: ERROR - ${error.message}`);
      results.push({ name: test.name, status: 'ERROR', result: 'FAIL' });
      allPassed = false;
    }
    
    console.log(''); // Empty line for readability
  }
  
  // Test global health endpoint
  console.log('Testing Global Health: GET /health');
  try {
    const healthResponse = await request(app)
      .get('/health')
      .timeout(5000);
      
    if (healthResponse.status === 200) {
      console.log('✅ Global Health: 200 (OK)');
      results.push({ name: 'Global Health', status: 200, result: 'PASS' });
    } else {
      console.log(`❌ Global Health: ${healthResponse.status} (UNEXPECTED)`);
      results.push({ name: 'Global Health', status: healthResponse.status, result: 'FAIL' });
      allPassed = false;
    }
  } catch (error) {
    console.log(`❌ Global Health: ERROR - ${error.message}`);
    results.push({ name: 'Global Health', status: 'ERROR', result: 'FAIL' });
    allPassed = false;
  }
  
  console.log(''); // Empty line for readability
  
  // Test provider-specific health endpoints (should return 404)
  const healthTests = [
    '/api/amazon/health',
    '/api/ebay/health', 
    '/api/temu/health'
  ];
  
  for (const healthPath of healthTests) {
    console.log(`Testing Provider Health: GET ${healthPath}`);
    try {
      const response = await request(app)
        .get(healthPath)
        .timeout(5000);
        
      if (response.status === 404) {
        console.log(`✅ Provider Health ${healthPath}: 404 (Expected - No provider health)`);
        results.push({ name: `Health ${healthPath}`, status: 404, result: 'PASS' });
      } else {
        console.log(`⚠️  Provider Health ${healthPath}: ${response.status} (Provider health enabled)`);
        results.push({ name: `Health ${healthPath}`, status: response.status, result: 'WARN' });
        // Don't fail for this, just warn
      }
    } catch (error) {
      console.log(`❌ Provider Health ${healthPath}: ERROR - ${error.message}`);
      results.push({ name: `Health ${healthPath}`, status: 'ERROR', result: 'FAIL' });
      allPassed = false;
    }
    
    console.log(''); // Empty line for readability
  }
  
  // Print summary
  console.log('📊 SMOKE TEST RESULTS:');
  console.log('========================');
  results.forEach(result => {
    console.log(`${result.name}: ${result.result} (${result.status})`);
  });
  console.log('');
  
  if (allPassed) {
    console.log('✅ All marketplace smoke tests PASSED');
    console.log('   Ready for legacy file pruning');
    process.exit(0);
  } else {
    console.log('❌ Some marketplace smoke tests FAILED'); 
    console.log('   DO NOT proceed with legacy file pruning');
    process.exit(1);
  }
}

// Run smoke tests
smokeTest().catch(error => {
  console.error('💥 Smoke test script failed:', error);
  process.exit(1);
});
