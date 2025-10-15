#!/usr/bin/env node
/**
 * Diagnostic script to investigate Rainforest API 429 errors
 * Tests direct API call and examines response headers and body
 */

import https from 'https';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const RAINFOREST_API_KEY = process.env.RAINFOREST_API_KEY;
const RAINFOREST_HOST = 'rainforest2.p.rapidapi.com';

if (!RAINFOREST_API_KEY) {
  console.error('❌ RAINFOREST_API_KEY not found in environment');
  process.exit(1);
}

console.log('🔍 Rainforest API 429 Diagnostic Tool');
console.log('=' .repeat(60));
console.log(`API Key: ***${RAINFOREST_API_KEY.slice(-4)}`);
console.log(`Host: ${RAINFOREST_HOST}`);
console.log('=' .repeat(60));
console.log();

/**
 * Make a test request to Rainforest API
 */
function testRainforestAPI(searchTerm) {
  return new Promise((resolve, reject) => {
    const queryParams = new URLSearchParams({
      type: 'search',
      amazon_domain: 'amazon.com',
      search_term: searchTerm,
      page: '1',
    });

    const path = `/request?${queryParams.toString()}`;
    
    console.log(`📤 Testing search: "${searchTerm}"`);
    console.log(`   Path: ${path}`);
    console.log();

    const options = {
      hostname: RAINFOREST_HOST,
      path: path,
      method: 'GET',
      headers: {
        'X-RapidAPI-Key': RAINFOREST_API_KEY,
        'X-RapidAPI-Host': RAINFOREST_HOST,
        'User-Agent': 'RainforestDiagnostic/1.0',
        'Accept': 'application/json',
      },
      timeout: 20000,
    };

    const startTime = Date.now();

    const req = https.request(options, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        const latency = Date.now() - startTime;
        
        console.log('📥 Response received');
        console.log(`   Status: ${res.statusCode}`);
        console.log(`   Latency: ${latency}ms`);
        console.log();

        // Log all response headers
        console.log('📋 Response Headers:');
        console.log('-'.repeat(60));
        Object.entries(res.headers).forEach(([key, value]) => {
          console.log(`   ${key}: ${value}`);
        });
        console.log('-'.repeat(60));
        console.log();

        // Parse response body
        let parsedData;
        try {
          parsedData = JSON.parse(data);
        } catch (parseError) {
          console.error('❌ Failed to parse JSON response');
          console.log('Raw response (first 500 chars):');
          console.log(data.substring(0, 500));
          reject(new Error(`JSON parse error: ${parseError.message}`));
          return;
        }

        // Log response body
        console.log('📄 Response Body:');
        console.log('-'.repeat(60));
        console.log(JSON.stringify(parsedData, null, 2));
        console.log('-'.repeat(60));
        console.log();

        // Analyze 429 error
        if (res.statusCode === 429) {
          console.log('⚠️  429 TOO MANY REQUESTS DETECTED');
          console.log('-'.repeat(60));
          
          // Check for rate limit headers
          const rateLimitHeaders = [
            'x-ratelimit-limit',
            'x-ratelimit-remaining',
            'x-ratelimit-reset',
            'x-ratelimit-requests-limit',
            'x-ratelimit-requests-remaining',
            'retry-after',
            'x-rapidapi-proxy-response',
          ];
          
          console.log('Rate Limit Information:');
          rateLimitHeaders.forEach(header => {
            const value = res.headers[header];
            if (value !== undefined) {
              console.log(`   ${header}: ${value}`);
            }
          });
          
          if (parsedData.message) {
            console.log(`   Message: ${parsedData.message}`);
          }
          
          console.log('-'.repeat(60));
          console.log();
        }

        resolve({
          status: res.statusCode,
          headers: res.headers,
          data: parsedData,
          latency,
        });
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout after 20000ms'));
    });

    req.on('error', (error) => {
      reject(error);
    });

    req.end();
  });
}

/**
 * Run diagnostic tests
 */
async function runDiagnostics() {
  const testQueries = [
    'TOYOTA COROLLA 2017 air filter 1ZR',
    'brake pads',
    'oil filter',
  ];

  for (let i = 0; i < testQueries.length; i++) {
    const query = testQueries[i];
    
    console.log(`\n${'='.repeat(60)}`);
    console.log(`Test ${i + 1}/${testQueries.length}`);
    console.log('='.repeat(60));
    
    try {
      const result = await testRainforestAPI(query);
      
      if (result.status === 200) {
        console.log(`✅ Request succeeded`);
        
        // Count items
        const itemCount = result.data?.search_results?.length || 0;
        console.log(`   Items returned: ${itemCount}`);
      } else if (result.status === 429) {
        console.log(`⚠️  Rate limit exceeded`);
      } else {
        console.log(`❌ Request failed with status ${result.status}`);
      }
    } catch (error) {
      console.error(`❌ Test failed: ${error.message}`);
    }
    
    // Wait between requests to avoid rate limiting
    if (i < testQueries.length - 1) {
      console.log('\n⏳ Waiting 2 seconds before next request...\n');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log('🏁 Diagnostics Complete');
  console.log('='.repeat(60));
  console.log();
  console.log('Summary:');
  console.log('- If you see 429 errors, check your RapidAPI dashboard:');
  console.log('  https://rapidapi.com/hub');
  console.log('- Navigate to "My Apps" → "Default Application" → "Analytics"');
  console.log('- Check:');
  console.log('  1. Current usage vs quota');
  console.log('  2. Request rate limits (requests per second/minute)');
  console.log('  3. Subscription tier and limits');
  console.log('  4. Billing status');
  console.log();
}

// Run diagnostics
runDiagnostics().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

