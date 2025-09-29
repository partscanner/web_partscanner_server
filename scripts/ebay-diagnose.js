#!/usr/bin/env node
/**
 * eBay RapidAPI Diagnostic CLI
 * Tests live eBay API and provides detailed analysis when issues occur
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL, URLSearchParams } = require('url');

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  query: 'iphone',
  limit: 50,
  page: 1,
  country: 'US'
};

// Parse flags
args.forEach(arg => {
  if (arg.startsWith('--query=')) {
    options.query = arg.split('=')[1];
  } else if (arg.startsWith('--limit=')) {
    options.limit = parseInt(arg.split('=')[1]);
  } else if (arg.startsWith('--page=')) {
    options.page = parseInt(arg.split('=')[1]);
  } else if (arg.startsWith('--country=')) {
    options.country = arg.split('=')[1];
  }
});

// Load environment variables
require('dotenv').config();

const config = {
  apiKey: process.env.EBAY_RAPIDAPI_KEY || process.env.RAPIDAPI_KEY,
  host: process.env.EBAY_RAPIDAPI_HOST || 'real-time-ebay-data.p.rapidapi.com',
  baseUrl: process.env.EBAY_RAPIDAPI_BASE_URL || 'https://real-time-ebay-data.p.rapidapi.com',
  searchPath: process.env.EBAY_SEARCH_PATH || '/ebay_search',
  features: {
    marketDebug: process.env.MARKET_DEBUG === 'true',
    ebayHealthCheckEnabled: process.env.EBAY_HEALTHCHECK_ENABLED === 'true',
    ebayRateLimitMinGapMs: parseInt(process.env.EBAY_RATELIMIT_MIN_GAP_MS) || 350
  }
};

function maskKey(key) {
  if (!key) return 'MISSING';
  return `***${key.slice(-4)}`;
}

function formatTimestamp() {
  return new Date().toISOString();
}

function createReportFileName() {
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '-').slice(0, 19);
  return `ebay-diagnose-${timestamp}.md`;
}

async function paceRequest(minGapMs) {
  const now = Date.now();
  const gap = now - (global.lastEbayRequestAt || 0);
  if (gap < minGapMs) {
    const waitMs = minGapMs - gap;
    console.log(`[PACING] Waiting ${waitMs}ms to respect rate limit...`);
    await new Promise(resolve => setTimeout(resolve, waitMs));
  }
  global.lastEbayRequestAt = Date.now();
}

function makeRequest(url, headers) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    
    const req = https.request(url, {
      method: 'GET',
      headers
    }, (res) => {
      let body = '';
      
      res.on('data', chunk => {
        body += chunk;
      });
      
      res.on('end', () => {
        const duration = Date.now() - startTime;
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body,
          duration
        });
      });
    });
    
    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    
    req.end();
  });
}

function parseResponse(body) {
  let parsed = null;
  let parseError = null;
  let topLevelKeys = [];
  let itemSummariesInfo = null;
  
  try {
    parsed = JSON.parse(body);
    topLevelKeys = Object.keys(parsed);
    
    if (parsed.itemSummaries) {
      itemSummariesInfo = {
        isArray: Array.isArray(parsed.itemSummaries),
        length: Array.isArray(parsed.itemSummaries) ? parsed.itemSummaries.length : 0
      };
    }
  } catch (error) {
    parseError = error.message;
  }
  
  return {
    parsed,
    parseError,
    topLevelKeys,
    itemSummariesInfo
  };
}

function generateReport(timestamp, url, response, parseResult, config, options) {
  const { status, headers, body, duration } = response;
  const { parsed, parseError, topLevelKeys, itemSummariesInfo } = parseResult;
  
  const report = `# eBay RapidAPI Diagnostic Report

**Generated:** ${timestamp}
**Query:** \`${options.query}\`
**Status:** ${status} | **Duration:** ${duration}ms

## Request Details
- **URL:** \`${url}\`
- **Method:** GET
- **API Key:** ${maskKey(config.apiKey)}
- **Host:** ${config.host}

## Request Headers
\`\`\`
Accept: application/json
Accept-Language: en-US,en;q=0.9
Accept-Encoding: identity
User-Agent: curl/8.4.0
X-RapidAPI-Key: ${maskKey(config.apiKey)}
X-RapidAPI-Host: ${config.host}
\`\`\`

## Response Details
- **Status Code:** ${status}
- **Content-Type:** ${headers['content-type'] || 'N/A'}
- **Content-Length:** ${headers['content-length'] || body.length}
- **Content-Encoding:** ${headers['content-encoding'] || 'N/A'}

## Rate Limit Headers
${headers['x-ratelimit-requests-limit'] ? `- **Limit:** ${headers['x-ratelimit-requests-limit']}` : '- **Limit:** Not provided'}
${headers['x-ratelimit-requests-remaining'] ? `- **Remaining:** ${headers['x-ratelimit-requests-remaining']}` : '- **Remaining:** Not provided'}
${headers['retry-after'] ? `- **Retry-After:** ${headers['retry-after']} seconds` : '- **Retry-After:** Not provided'}

## Response Body Analysis
${parseError ? `**Parse Error:** ${parseError}` : '**Parse Status:** ✅ Valid JSON'}

${topLevelKeys.length > 0 ? `**Top-level Keys:** ${topLevelKeys.join(', ')}` : '**Top-level Keys:** None detected'}

${itemSummariesInfo ? `
**ItemSummaries Analysis:**
- **Present:** ${itemSummariesInfo ? '✅' : '❌'}
- **Is Array:** ${itemSummariesInfo.isArray ? '✅' : '❌'}
- **Length:** ${itemSummariesInfo.length}
` : '**ItemSummaries:** ❌ Not found'}

## Response Body Preview
\`\`\`json
${body.substring(0, 1000)}${body.length > 1000 ? '\n... (truncated)' : ''}
\`\`\`

## Configuration
- **Market Debug:** ${config.features.marketDebug}
- **Health Check Enabled:** ${config.features.ebayHealthCheckEnabled}
- **Rate Limit Gap:** ${config.features.ebayRateLimitMinGapMs}ms
- **Node Version:** ${process.version}
- **Platform:** ${process.platform}

## Analysis

${status >= 400 ? `❌ **ERROR DETECTED**
${status === 401 ? 'Invalid API key or eBay endpoints not included in subscription.' : ''}
${status === 403 ? 'Wrong key, subscription issue, or host/header mismatch.' : ''}
${status === 429 ? 'Rate limit exceeded. Consider increasing pacing gap or reducing request frequency.' : ''}
${status >= 500 ? 'Server error - eBay API may be experiencing issues.' : ''}
` : ''}

${status < 400 && itemSummariesInfo && itemSummariesInfo.length === 0 ? `⚠️ **EMPTY RESULTS**
The API returned successfully but with no items. This could indicate:
- The search query has no matches
- Geographic restrictions
- Category/filter limitations
- API subscription limitations
` : ''}

${status < 400 && itemSummariesInfo && itemSummariesInfo.length > 0 ? `✅ **SUCCESS**
Found ${itemSummariesInfo.length} items in response.
` : ''}

${parseError ? `❌ **PARSING ISSUE**
Response could not be parsed as JSON. This might indicate:
- HTML error page returned
- Compressed/encoded response not handled
- Malformed API response
- Network/proxy interference
` : ''}

## Recommendations

${status === 429 ? `- Increase EBAY_RATELIMIT_MIN_GAP_MS to ${config.features.ebayRateLimitMinGapMs + 100}ms or higher
- Implement exponential backoff
- Consider using different API keys for different services` : ''}

${status === 401 || status === 403 ? `- Verify API key is correct and not expired
- Check RapidAPI subscription includes eBay endpoints
- Verify host header matches subscription` : ''}

${parseError ? `- Check for HTTP proxy/firewall interference
- Verify Accept-Encoding header handling
- Check for rate limiting HTML responses` : ''}

${status < 400 && itemSummariesInfo && itemSummariesInfo.length === 0 ? `- Try broader search terms
- Check if API has geographic restrictions
- Verify subscription plan includes full search access` : ''}

## Exit Code
${status >= 400 ? '2 (HTTP Error)' : status < 400 && itemSummariesInfo && itemSummariesInfo.length === 0 ? '3 (Empty Results)' : status < 400 && parseError ? '3 (Parse Error)' : '0 (Success)'}
`;

  return report;
}

async function main() {
  console.log(`[EBAY DIAG] ${formatTimestamp()}`);
  console.log(`Query: "${options.query}" | Limit: ${options.limit} | Page: ${options.page}`);
  
  if (!config.apiKey) {
    console.error('❌ ERROR: EBAY_RAPIDAPI_KEY or RAPIDAPI_KEY environment variable not set');
    process.exit(4);
  }
  
  // Build URL
  const queryParams = new URLSearchParams({
    q: options.query,
    limit: options.limit.toString(),
    page: options.page.toString(),
    tld: 'com'
  });
  
  const url = `${config.baseUrl}${config.searchPath}?${queryParams.toString()}`;
  
  // Build headers
  const headers = {
    'Accept': 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'identity',
    'User-Agent': 'curl/8.4.0',
    'X-RapidAPI-Key': config.apiKey,
    'X-RapidAPI-Host': config.host
  };
  
  console.log(`URL: ${url}`);
  console.log(`API Key: ${maskKey(config.apiKey)}`);
  
  try {
    // Apply pacing
    await paceRequest(config.features.ebayRateLimitMinGapMs);
    
    // Make request
    const response = await makeRequest(url, headers);
    const parseResult = parseResponse(response.body);
    
    // Log results
    console.log(`Status: ${response.status} | Duration: ${response.duration}ms`);
    
    if (response.headers['x-ratelimit-requests-limit']) {
      console.log(`Rate Limit: ${response.headers['x-ratelimit-requests-remaining']}/${response.headers['x-ratelimit-requests-limit']}`);
    }
    
    if (response.headers['retry-after']) {
      console.log(`Retry-After: ${response.headers['retry-after']} seconds`);
    }
    
    console.log(`Parse: ${parseResult.parseError ? '❌ ' + parseResult.parseError : '✅ OK'}`);
    console.log(`Top-level Keys: [${parseResult.topLevelKeys.join(', ')}]`);
    
    if (parseResult.itemSummariesInfo) {
      console.log(`ItemSummaries: ${parseResult.itemSummariesInfo.length} items`);
    } else {
      console.log('ItemSummaries: ❌ Not found');
    }
    
    // Generate report
    const timestamp = formatTimestamp();
    const report = generateReport(timestamp, url, response, parseResult, config, options);
    
    // Save report
    const reportsDir = path.join(process.cwd(), 'reports');
    if (!fs.existsSync(reportsDir)) {
      fs.mkdirSync(reportsDir, { recursive: true });
    }
    
    const reportFile = path.join(reportsDir, createReportFileName());
    fs.writeFileSync(reportFile, report);
    
    console.log(`Report saved: ${reportFile}`);
    
    // Determine exit code
    let exitCode = 0;
    if (response.status >= 400) {
      console.log('❌ HTTP Error');
      exitCode = 2;
    } else if (parseResult.parseError) {
      console.log('❌ Parse Error');
      exitCode = 3;
    } else if (!parseResult.itemSummariesInfo || parseResult.itemSummariesInfo.length === 0) {
      console.log('⚠️ Empty Results');
      exitCode = 3;
    } else {
      console.log('✅ Success');
    }
    
    process.exit(exitCode);
    
  } catch (error) {
    console.error(`❌ Request failed: ${error.message}`);
    
    // Generate error report
    const timestamp = formatTimestamp();
    const errorReport = `# eBay RapidAPI Diagnostic Report - ERROR

**Generated:** ${timestamp}
**Query:** \`${options.query}\`
**Error:** ${error.message}

## Request Details
- **URL:** \`${url}\`
- **API Key:** ${maskKey(config.apiKey)}
- **Host:** ${config.host}

## Error Analysis
The request failed before receiving a response. Possible causes:
- Network connectivity issues
- DNS resolution problems
- Request timeout (30s)
- TLS/SSL certificate issues
- Firewall/proxy blocking

## Configuration
- **Market Debug:** ${config.features.marketDebug}
- **Health Check Enabled:** ${config.features.ebayHealthCheckEnabled}
- **Rate Limit Gap:** ${config.features.ebayRateLimitMinGapMs}ms
- **Node Version:** ${process.version}
- **Platform:** ${process.platform}

## Recommendations
- Check internet connection
- Verify DNS resolution for ${config.host}
- Check for corporate firewall/proxy settings
- Try from different network if possible

## Exit Code
4 (Network/Request Error)
`;
    
    const reportsDir = path.join(process.cwd(), 'reports');
    if (!fs.existsSync(reportsDir)) {
      fs.mkdirSync(reportsDir, { recursive: true });
    }
    
    const reportFile = path.join(reportsDir, createReportFileName());
    fs.writeFileSync(reportFile, errorReport);
    
    console.log(`Error report saved: ${reportFile}`);
    process.exit(4);
  }
}

// Handle command line help
if (args.includes('--help') || args.includes('-h')) {
  console.log(`
eBay RapidAPI Diagnostic Tool

Usage: node scripts/ebay-diagnose.js [options]

Options:
  --query="search term"    Search query (default: "iphone")
  --limit=50              Result limit (default: 50)
  --page=1                Page number (default: 1)
  --country=US            Country code (default: US)
  --help                  Show this help

Environment Variables:
  EBAY_RAPIDAPI_KEY       RapidAPI key for eBay service
  EBAY_RAPIDAPI_HOST      eBay API host (default: real-time-ebay-data.p.rapidapi.com)
  EBAY_RATELIMIT_MIN_GAP_MS  Minimum gap between requests (default: 350)
  MARKET_DEBUG            Enable debug logging (true/false)

Exit Codes:
  0  Success (items found)
  2  HTTP error (4xx/5xx status)
  3  Empty results or parse error
  4  Network/request error

Examples:
  node scripts/ebay-diagnose.js
  node scripts/ebay-diagnose.js --query="brake pads" --limit=25
  node scripts/ebay-diagnose.js --query="iphone 15" --page=2
`);
  process.exit(0);
}

// Run the diagnostic
main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(4);
});
