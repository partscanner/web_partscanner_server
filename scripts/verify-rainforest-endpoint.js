#!/usr/bin/env node
/**
 * Verification script to show current Rainforest API endpoint configuration
 * Demonstrates the gap between expected and actual implementation
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '../.env') });

console.log('🔍 Amazon/Rainforest API Endpoint Verification');
console.log('=' .repeat(70));
console.log();

// Environment Variables (Expected Configuration)
console.log('📋 Environment Variables (from .env):');
console.log('-'.repeat(70));
console.log(`MARKET_AMAZON_ENABLED         = ${process.env.MARKET_AMAZON_ENABLED || '(not set)'}`);
console.log(`RAINFOREST_API_KEY            = ***${(process.env.RAINFOREST_API_KEY || '').slice(-4)}`);
console.log(`AMAZON_RAPIDAPI_HOST          = ${process.env.AMAZON_RAPIDAPI_HOST || '(not set)'}`);
console.log(`AMAZON_RAPIDAPI_BASE_URL      = ${process.env.AMAZON_RAPIDAPI_BASE_URL || '(not set)'}`);
console.log(`AMAZON_SEARCH_PATH            = ${process.env.AMAZON_SEARCH_PATH || '(not set)'}`);
console.log(`AMAZON_DOMAIN                 = ${process.env.AMAZON_DOMAIN || '(not set)'}`);
console.log('-'.repeat(70));
console.log();

// Hardcoded Values in Code
console.log('💻 Hardcoded Values (in src/services/AmazonService.rainforest.js):');
console.log('-'.repeat(70));
console.log(`host                          = 'rainforest2.p.rapidapi.com'`);
console.log(`baseUrl                       = 'https://rainforest2.p.rapidapi.com'`);
console.log(`searchPath                    = '/request'`);
console.log(`Authentication                = Headers (X-RapidAPI-Key, X-RapidAPI-Host)`);
console.log('-'.repeat(70));
console.log();

// Expected vs Actual
console.log('⚖️  Comparison: Expected vs Actual');
console.log('=' .repeat(70));

const comparisons = [
  {
    component: 'Base URL',
    expected: process.env.AMAZON_RAPIDAPI_BASE_URL || 'https://api.rainforestapi.com',
    actual: 'https://rainforest2.p.rapidapi.com',
    status: 'MISMATCH'
  },
  {
    component: 'Host',
    expected: process.env.AMAZON_RAPIDAPI_HOST || 'api.rainforestapi.com',
    actual: 'rainforest2.p.rapidapi.com',
    status: 'MISMATCH'
  },
  {
    component: 'API Key Location',
    expected: 'Query parameter (api_key)',
    actual: 'Header (X-RapidAPI-Key)',
    status: 'MISMATCH'
  },
  {
    component: 'Search Path',
    expected: process.env.AMAZON_SEARCH_PATH || '/request',
    actual: '/request',
    status: 'MATCH'
  },
  {
    component: 'Env Var Respect',
    expected: 'AMAZON_RAPIDAPI_BASE_URL',
    actual: 'Hardcoded values',
    status: 'IGNORED'
  },
];

comparisons.forEach(({ component, expected, actual, status }) => {
  const icon = status === 'MATCH' ? '✅' : status === 'MISMATCH' ? '❌' : '⚠️ ';
  console.log(`${icon} ${component}`);
  console.log(`   Expected: ${expected}`);
  console.log(`   Actual:   ${actual}`);
  console.log();
});

console.log('=' .repeat(70));
console.log();

// Test Request Simulation
console.log('🧪 Sample Request Simulation');
console.log('-'.repeat(70));

const testQuery = 'TOYOTA COROLLA 2017 air filter 1ZR';

// What SHOULD be called (Direct API)
const expectedURL = new URL(process.env.AMAZON_RAPIDAPI_BASE_URL || 'https://api.rainforestapi.com');
expectedURL.pathname = process.env.AMAZON_SEARCH_PATH || '/request';
expectedURL.searchParams.set('type', 'search');
expectedURL.searchParams.set('amazon_domain', 'amazon.com');
expectedURL.searchParams.set('search_term', testQuery);
expectedURL.searchParams.set('page', '1');
expectedURL.searchParams.set('api_key', process.env.RAINFOREST_API_KEY || 'MISSING');

console.log('Expected Request (Direct Rainforest API):');
console.log(`  URL: ${expectedURL.toString().replace(/api_key=[^&]+/, 'api_key=***' + (process.env.RAINFOREST_API_KEY || '').slice(-4))}`);
console.log(`  Headers:`);
console.log(`    User-Agent: RainforestDirect/1.0`);
console.log(`    Accept: application/json`);
console.log();

// What IS being called (RapidAPI Proxy)
const actualURL = new URL('https://rainforest2.p.rapidapi.com');
actualURL.pathname = '/request';
actualURL.searchParams.set('type', 'search');
actualURL.searchParams.set('amazon_domain', 'amazon.com');
actualURL.searchParams.set('search_term', testQuery);
actualURL.searchParams.set('page', '1');

console.log('Actual Request (RapidAPI Proxy):');
console.log(`  URL: ${actualURL.toString()}`);
console.log(`  Headers:`);
console.log(`    X-RapidAPI-Key: ***${(process.env.RAINFOREST_API_KEY || '').slice(-4)}`);
console.log(`    X-RapidAPI-Host: rainforest2.p.rapidapi.com`);
console.log(`    User-Agent: RainforestFix/1.0`);
console.log(`    Accept: application/json`);
console.log();

console.log('-'.repeat(70));
console.log();

// API Type Detection
const isRapidAPI = actualURL.hostname.includes('rapidapi.com');
const isDirectAPI = !isRapidAPI && actualURL.hostname.includes('rainforestapi.com');

console.log('🔍 API Type Detection:');
console.log('-'.repeat(70));
console.log(`Current Implementation: ${isRapidAPI ? '🔴 RapidAPI Proxy' : '🟢 Direct API'}`);
console.log(`Expected Configuration: ${process.env.AMAZON_RAPIDAPI_BASE_URL?.includes('rainforestapi.com') ? '🟢 Direct API' : '🔴 RapidAPI Proxy'}`);
console.log();

if (isRapidAPI && process.env.AMAZON_RAPIDAPI_BASE_URL?.includes('rainforestapi.com')) {
  console.log('❌ CONFIGURATION MISMATCH:');
  console.log('   Environment variables configured for Direct API');
  console.log('   Code is hardcoded to use RapidAPI Proxy');
  console.log();
  console.log('   Action Required: Update code to respect environment variables');
} else if (isRapidAPI) {
  console.log('⚠️  WARNING:');
  console.log('   Using RapidAPI Proxy (current state)');
  console.log('   Environment suggests switching to Direct API');
}
console.log('-'.repeat(70));
console.log();

// Summary
console.log('📊 Verification Summary:');
console.log('=' .repeat(70));
console.log('Status: ❌ VERIFICATION FAILED');
console.log();
console.log('Issues Found:');
console.log('  1. ❌ Base URL hardcoded to RapidAPI proxy');
console.log('  2. ❌ Host hardcoded to rainforest2.p.rapidapi.com');
console.log('  3. ❌ Environment variables AMAZON_RAPIDAPI_BASE_URL ignored');
console.log('  4. ❌ Environment variables AMAZON_RAPIDAPI_HOST ignored');
console.log('  5. ❌ Authentication uses RapidAPI headers (not query param)');
console.log('  6. ❌ Cannot switch to direct API without code changes');
console.log();
console.log('Impact:');
console.log('  - Currently hitting RapidAPI rate limits (50 req/month)');
console.log('  - Cannot use direct Rainforest API key');
console.log('  - Environment configuration has no effect');
console.log();
console.log('Required Action:');
console.log('  - Update src/services/AmazonService.rainforest.js');
console.log('  - Replace hardcoded values with environment variables');
console.log('  - Support both RapidAPI and Direct API modes');
console.log('  - Add API key to query params for direct API');
console.log();
console.log('Documentation:');
console.log('  - Full report: docs/testing/amazon-phase6b-verification.md');
console.log('=' .repeat(70));
console.log();

console.log('✅ Verification Complete - See report for recommended fixes');
console.log();

