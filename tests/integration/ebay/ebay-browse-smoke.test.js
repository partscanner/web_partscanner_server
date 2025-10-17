/**
 * eBay Browse API Smoke Test - Official API Integration
 * 
 * This is a non-mutating integration test that verifies:
 * 1. OAuth 2.0 Client Credentials token minting works
 * 2. eBay Browse API endpoints are accessible with proper headers
 * 3. Environment variables are correctly configured
 * 
 * Uses OFFICIAL eBay API endpoints only - no RapidAPI dependencies.
 * 
 * Required Environment Variables:
 * - EBAY_CLIENT_ID: eBay App ID (production)
 * - EBAY_CLIENT_SECRET: eBay Cert ID (production)
 * - EBAY_MARKETPLACE_ID: Marketplace (e.g., EBAY_US)
 * - EBAY_DELIVERY_COUNTRY: Delivery country (e.g., IL)
 * - EBAY_LANGUAGE: Language preference (e.g., he-IL)
 */

import fetch from 'node-fetch';

// eBay Official API configuration from environment
const ebayConfig = {
  clientId: process.env.EBAY_CLIENT_ID?.trim() || '',
  clientSecret: process.env.EBAY_CLIENT_SECRET?.trim() || '',
  marketplaceId: process.env.EBAY_MARKETPLACE_ID?.trim() || 'EBAY_US',
  deliveryCountry: process.env.EBAY_DELIVERY_COUNTRY?.trim() || 'IL',
  language: process.env.EBAY_LANGUAGE?.trim() || 'he-IL',
  tokenUrl: 'https://api.ebay.com/identity/v1/oauth2/token',
  baseUrl: 'https://api.ebay.com',
  scope: 'https://api.ebay.com/oauth/api_scope',
  timeout: parseInt(process.env.EBAY_TIMEOUT_MS) || 10000,
};

describe('eBay Browse API - Official Integration Smoke Test', () => {
  let accessToken = null;

  beforeAll(() => {
    // Verify required environment variables
    expect(ebayConfig.clientId).toBeTruthy();
    expect(ebayConfig.clientSecret).toBeTruthy();
    expect(ebayConfig.marketplaceId).toBeTruthy();
    
    console.log('eBay Smoke Test Configuration:');
    console.log(`  Client ID: ${ebayConfig.clientId ? 'SET' : 'NOT SET'}`);
    console.log(`  Client Secret: ${ebayConfig.clientSecret ? 'SET' : 'NOT SET'}`);
    console.log(`  Marketplace: ${ebayConfig.marketplaceId}`);
    console.log(`  Delivery Country: ${ebayConfig.deliveryCountry}`);
    console.log(`  Language: ${ebayConfig.language}`);
    console.log(`  OAuth Scope: ${ebayConfig.scope}`);
  });

  describe('OAuth 2.0 Client Credentials Flow', () => {
    test('should mint Application Access Token successfully', async () => {
      // Prepare OAuth request
      const credentials = Buffer.from(`${ebayConfig.clientId}:${ebayConfig.clientSecret}`).toString('base64');
      
      const body = new URLSearchParams();
      body.set('grant_type', 'client_credentials');
      body.set('scope', ebayConfig.scope);

      // Make OAuth token request to Official eBay API
      const response = await fetch(ebayConfig.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Authorization': `Basic ${credentials}`,
          'Accept': 'application/json',
        },
        body: body.toString(),
        timeout: ebayConfig.timeout,
      });

      // Assert OAuth response
      expect(response.status).toBe(200);
      
      const tokenData = await response.json();
      
      // Verify token structure
      expect(tokenData).toHaveProperty('access_token');
      expect(tokenData).toHaveProperty('expires_in');
      expect(tokenData).toHaveProperty('token_type');
      
      expect(typeof tokenData.access_token).toBe('string');
      expect(tokenData.access_token.length).toBeGreaterThan(0);
      expect(typeof tokenData.expires_in).toBe('number');
      expect(tokenData.expires_in).toBeGreaterThan(0);
      
      // Store token for subsequent tests
      accessToken = tokenData.access_token;
      
      console.log(`✅ OAuth token obtained - expires in ${tokenData.expires_in}s`);
    }, 15000); // 15 second timeout for OAuth
  });

  describe('eBay Browse API Access', () => {
    test('should successfully call item_summary/search with proper headers', async () => {
      // Skip if OAuth failed
      if (!accessToken) {
        throw new Error('OAuth token not available - check previous test');
      }

      // Build Browse API headers according to eBay specs
      const headers = {
        'Authorization': `Bearer ${accessToken}`,
        'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId, // Required
        'Accept-Language': ebayConfig.language, // Optional localization
        'Accept': 'application/json',
      };

      // Add buyer context for localization (optional)
      if (ebayConfig.deliveryCountry) {
        headers['X-EBAY-C-ENDUSERCTX'] = `contextualLocation=${ebayConfig.deliveryCountry}`;
      }

      // Make Browse API search request
      const searchUrl = `${ebayConfig.baseUrl}/buy/browse/v1/item_summary/search?q=air%20filter&limit=5`;
      
      const response = await fetch(searchUrl, {
        method: 'GET',
        headers: headers,
        timeout: ebayConfig.timeout,
      });

      // Assert Browse API response
      expect(response.status).toBe(200);
      
      const searchData = await response.json();
      
      // Verify response structure
      expect(searchData).toHaveProperty('itemSummaries');
      expect(Array.isArray(searchData.itemSummaries)).toBe(true);
      expect(searchData.itemSummaries.length).toBeGreaterThan(0);
      
      // Verify item structure
      const firstItem = searchData.itemSummaries[0];
      expect(firstItem).toHaveProperty('itemId');
      expect(firstItem).toHaveProperty('title');
      expect(firstItem).toHaveProperty('itemWebUrl');
      
      console.log(`✅ Browse API search returned ${searchData.itemSummaries.length} items`);
      console.log(`   First item: ${firstItem.title?.substring(0, 50)}...`);
    }, 15000); // 15 second timeout for API call

    test('should handle search with delivery country filter', async () => {
      // Skip if OAuth failed
      if (!accessToken) {
        throw new Error('OAuth token not available - check previous test');
      }

      const headers = {
        'Authorization': `Bearer ${accessToken}`,
        'X-EBAY-C-MARKETPLACE-ID': ebayConfig.marketplaceId,
        'Accept-Language': ebayConfig.language,
        'Accept': 'application/json',
      };

      // Test with delivery country filter
      const filterUrl = `${ebayConfig.baseUrl}/buy/browse/v1/item_summary/search?q=car%20parts&limit=3&filter=deliveryCountry:${ebayConfig.deliveryCountry}`;
      
      const response = await fetch(filterUrl, {
        method: 'GET',
        headers: headers,
        timeout: ebayConfig.timeout,
      });

      // Should not fail even if no items match filter
      expect(response.status).toBe(200);
      
      const searchData = await response.json();
      expect(searchData).toHaveProperty('itemSummaries');
      expect(Array.isArray(searchData.itemSummaries)).toBe(true);
      
      console.log(`✅ Filtered search for ${ebayConfig.deliveryCountry} returned ${searchData.itemSummaries.length} items`);
    }, 15000);
  });

  describe('Configuration Validation', () => {
    test('should have proper Official eBay API endpoints configured', () => {
      // Verify we're using Official eBay API, not RapidAPI
      expect(ebayConfig.tokenUrl).toBe('https://api.ebay.com/identity/v1/oauth2/token');
      expect(ebayConfig.baseUrl).toBe('https://api.ebay.com');
      
      // Verify no RapidAPI remnants
      expect(ebayConfig.tokenUrl).not.toContain('rapidapi');
      expect(ebayConfig.baseUrl).not.toContain('rapidapi');
      
      console.log('✅ Official eBay API endpoints verified');
    });

    test('should have proper OAuth scope configured', () => {
      expect(ebayConfig.scope).toMatch(/^https:\/\/api\.ebay\.com\/oauth\/api_scope/);
      console.log(`✅ OAuth scope: ${ebayConfig.scope}`);
    });

    test('should have proper marketplace and localization settings', () => {
      expect(ebayConfig.marketplaceId).toBeTruthy();
      expect(ebayConfig.deliveryCountry).toBeTruthy();
      expect(ebayConfig.language).toBeTruthy();
      
      console.log(`✅ Marketplace: ${ebayConfig.marketplaceId}`);
      console.log(`✅ Delivery Country: ${ebayConfig.deliveryCountry}`);
      console.log(`✅ Language: ${ebayConfig.language}`);
    });
  });

  afterAll(() => {
    console.log('🎯 eBay Browse API smoke test completed');
    console.log('   All Official API endpoints accessible');
    console.log('   OAuth Client Credentials flow working');
    console.log('   Browse API returning valid data');
  });
});
