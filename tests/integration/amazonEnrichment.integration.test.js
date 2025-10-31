/**
 * Integration Tests: Amazon Condition Enrichment
 * 
 * Tests the end-to-end enrichment flow via POST /api/marketplaces
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { config } from '../../src/config/env.js';

describe('POST /api/marketplaces - Amazon Condition Enrichment', () => {
  const validRequest = {
    maker: 'Honda',
    model: 'Civic',
    year: '2020',
    engine: '2.0L',
    userQuery: 'brake pads',
  };

  it('should include condition field on Amazon items when enrichment enabled', async () => {
    // Skip if Amazon not enabled or enrichment disabled
    if (!config.amazon?.enabled || !config.amazonEnrichment?.enabled) {
      console.log('⏭️ Skipping: Amazon enrichment not enabled');
      return;
    }

    const response = await request(app)
      .post('/api/marketplaces')
      .send(validRequest)
      .expect(200);

    const { results } = response.body;

    // Should have Amazon results
    expect(results).toHaveProperty('amazon');
    expect(Array.isArray(results.amazon)).toBe(true);

    // If Amazon returned items, check enrichment
    if (results.amazon.length > 0) {
      const firstItem = results.amazon[0];

      // Should have condition field (string or null)
      expect(firstItem).toHaveProperty('condition');
      expect(['string', 'object']).toContain(typeof firstItem.condition);

      // Should have metadata with enrichment info
      expect(firstItem).toHaveProperty('metadata');
      expect(firstItem.metadata).toHaveProperty('conditionSource');

      // If condition is not null, should be canonical value
      if (firstItem.condition !== null) {
        expect(['new', 'used', 'refurbished', 'open-box', 'for-parts']).toContain(
          firstItem.condition
        );
      }

      // Check top N items for enrichment metadata
      const topN = Math.min(results.amazon.length, config.amazonEnrichment.topN);
      for (let i = 0; i < topN; i++) {
        const item = results.amazon[i];
        expect(item.metadata).toHaveProperty('conditionSource');
        
        // Source should be one of expected values
        if (item.metadata.conditionSource) {
          expect(['buybox', 'offers', 'none', 'error']).toContain(
            item.metadata.conditionSource
          );
        }
      }
    }
  }, 30000); // 30s timeout for API calls

  it('should not affect eBay or other provider results', async () => {
    if (!config.amazon?.enabled || !config.amazonEnrichment?.enabled) {
      console.log('⏭️ Skipping: Amazon enrichment not enabled');
      return;
    }

    const response = await request(app)
      .post('/api/marketplaces')
      .send(validRequest)
      .expect(200);

    const { results } = response.body;

    // eBay results should be unaffected
    if (results.ebay?.length > 0) {
      const ebayItem = results.ebay[0];
      
      // eBay has its own condition handling (top-level + metadata)
      expect(ebayItem).toHaveProperty('condition');
      expect(ebayItem.metadata).toHaveProperty('condition');
      
      // Should not have Amazon-specific enrichment metadata
      expect(ebayItem.metadata).not.toHaveProperty('asin');
      expect(ebayItem.metadata).not.toHaveProperty('conditionSource');
    }

    // Other providers should be unaffected
    ['madeinchina', 'temu', 'aliexpress'].forEach(provider => {
      if (results[provider]?.length > 0) {
        const item = results[provider][0];
        
        // Should not have Amazon-specific enrichment metadata
        if (item.metadata) {
          expect(item.metadata).not.toHaveProperty('asin');
          expect(item.metadata).not.toHaveProperty('conditionSource');
        }
      }
    });
  }, 30000);

  it('should respect topN configuration', async () => {
    if (!config.amazon?.enabled || !config.amazonEnrichment?.enabled) {
      console.log('⏭️ Skipping: Amazon enrichment not enabled');
      return;
    }

    const response = await request(app)
      .post('/api/marketplaces')
      .send(validRequest)
      .expect(200);

    const { results } = response.body;

    if (results.amazon?.length > 0) {
      const topN = config.amazonEnrichment.topN;
      const enrichedCount = results.amazon.filter(item => 
        item.metadata?.conditionSource && 
        item.metadata.conditionSource !== 'none'
      ).length;

      // Enriched count should not exceed topN
      expect(enrichedCount).toBeLessThanOrEqual(topN);
    }
  }, 30000);

  it('should handle items without ASIN gracefully', async () => {
    if (!config.amazon?.enabled || !config.amazonEnrichment?.enabled) {
      console.log('⏭️ Skipping: Amazon enrichment not enabled');
      return;
    }

    const response = await request(app)
      .post('/api/marketplaces')
      .send(validRequest)
      .expect(200);

    const { results } = response.body;

    // Items without ASIN should have conditionSource: 'none'
    if (results.amazon?.length > 0) {
      results.amazon.forEach(item => {
        if (!item.asin && !item.metadata?.asin) {
          expect(item.metadata?.conditionSource).toBe('none');
          expect(item.condition).toBeNull();
        }
      });
    }
  }, 30000);

  it('should return valid response even if enrichment fails', async () => {
    if (!config.amazon?.enabled || !config.amazonEnrichment?.enabled) {
      console.log('⏭️ Skipping: Amazon enrichment not enabled');
      return;
    }

    // Make request with valid params
    const response = await request(app)
      .post('/api/marketplaces')
      .send(validRequest)
      .expect(200);

    const { results, errors, telemetry } = response.body;

    // Should have valid structure even if enrichment had errors
    expect(results).toBeDefined();
    expect(errors).toBeDefined();
    expect(telemetry).toBeDefined();

    // Amazon results should be present (even if some enrichments failed)
    expect(results).toHaveProperty('amazon');
    expect(Array.isArray(results.amazon)).toBe(true);

    // Items with enrichment errors should have conditionSource: 'error'
    const erroredItems = results.amazon.filter(
      item => item.metadata?.conditionSource === 'error'
    );

    // Errored items should still have condition: null (not undefined)
    erroredItems.forEach(item => {
      expect(item.condition).toBeNull();
    });
  }, 30000);
});

