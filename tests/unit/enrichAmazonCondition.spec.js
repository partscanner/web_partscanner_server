/**
 * Unit Tests: Amazon Condition Enrichment
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  selectBestOffer,
  extractConditionFromProduct,
  enrichSingleItem,
} from '../../src/services/AmazonEnrichment.js';
import * as AmazonService from '../../src/services/AmazonService.rainforest.js';
import { getCache } from '../../src/utils/cache.js';

// Mock dependencies
vi.mock('../../src/services/AmazonService.rainforest.js');
vi.mock('../../src/utils/cache.js');

describe('AmazonEnrichment - selectBestOffer', () => {
  it('should return null for empty offers array', () => {
    expect(selectBestOffer([])).toBeNull();
    expect(selectBestOffer(null)).toBeNull();
    expect(selectBestOffer(undefined)).toBeNull();
  });

  it('should return null when no offers have condition', () => {
    const offers = [
      { price: { value: 10 } },
      { price: { value: 20 } },
    ];
    expect(selectBestOffer(offers)).toBeNull();
  });

  it('should prioritize Prime offers', () => {
    const offers = [
      { condition: 'Used', price: { value: 15 }, is_prime: false },
      { condition: 'New', price: { value: 25 }, is_prime: true },
    ];
    const result = selectBestOffer(offers);
    expect(result.condition).toBe('New');
    expect(result.is_prime).toBe(true);
  });

  it('should select lowest price when no Prime offers', () => {
    const offers = [
      { condition: 'New', price: { value: 25 } },
      { condition: 'Used', price: { value: 15 } },
    ];
    const result = selectBestOffer(offers);
    expect(result.condition).toBe('Used');
    expect(result.price.value).toBe(15);
  });

  it('should handle offers without prices', () => {
    const offers = [
      { condition: 'New', price: {} },
      { condition: 'Used', price: { value: 20 } },
    ];
    const result = selectBestOffer(offers);
    expect(result.condition).toBe('Used');
  });
});

describe('AmazonEnrichment - extractConditionFromProduct', () => {
  it('should extract from buybox_winner (highest priority)', () => {
    const productData = {
      buybox_winner: { condition: 'New' },
      offers: [{ condition: 'Used' }],
    };
    const result = extractConditionFromProduct(productData);
    expect(result.rawCondition).toBe('New');
    expect(result.source).toBe('buybox');
  });

  it('should fallback to best offer when no buybox', () => {
    const productData = {
      offers: [
        { condition: 'Used', price: { value: 20 } },
        { condition: 'New', price: { value: 30 }, is_prime: true },
      ],
    };
    const result = extractConditionFromProduct(productData);
    expect(result.rawCondition).toBe('New'); // Prime offer wins
    expect(result.source).toBe('offers');
  });

  it('should return null when no condition data available', () => {
    const productData = {
      offers: [],
    };
    const result = extractConditionFromProduct(productData);
    expect(result.rawCondition).toBeNull();
    expect(result.source).toBe('none');
  });
});

describe('AmazonEnrichment - enrichSingleItem', () => {
  let mockCache;

  beforeEach(() => {
    mockCache = {
      get: vi.fn(),
      set: vi.fn(),
    };
    vi.mocked(getCache).mockReturnValue(mockCache);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should skip enrichment when no ASIN', async () => {
    const item = { id: 'test-1', title: 'Test Product' };
    const result = await enrichSingleItem(item);
    
    expect(result.condition).toBeNull();
    expect(result.metadata.conditionSource).toBe('none');
    expect(mockCache.get).not.toHaveBeenCalled();
  });

  it('should use cached data when available', async () => {
    mockCache.get.mockResolvedValue({
      condition: 'new',
      rawCondition: 'New',
      source: 'buybox',
    });

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('new');
    expect(result.metadata.conditionRaw).toBe('New');
    expect(result.metadata.conditionSource).toBe('buybox');
    expect(mockCache.get).toHaveBeenCalledWith(expect.stringContaining('B08N5WRWNW'));
  });

  it('should fetch and cache on cache miss', async () => {
    mockCache.get.mockResolvedValue(null);
    vi.mocked(AmazonService.details).mockResolvedValue({
      buybox_winner: { condition: 'New' },
      offers: [],
    });

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('new');
    expect(result.metadata.conditionRaw).toBe('New');
    expect(result.metadata.conditionSource).toBe('buybox');
    expect(mockCache.set).toHaveBeenCalled();
  });

  it('should handle API errors gracefully', async () => {
    mockCache.get.mockResolvedValue(null);
    vi.mocked(AmazonService.details).mockRejectedValue(new Error('API timeout'));

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBeNull();
    expect(result.metadata.conditionSource).toBe('error');
  });

  it('should normalize condition from offers', async () => {
    mockCache.get.mockResolvedValue(null);
    vi.mocked(AmazonService.details).mockResolvedValue({
      offers: [
        { condition: 'Used - Like New', price: { value: 20 } },
      ],
    });

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('used'); // Normalized
    expect(result.metadata.conditionRaw).toBe('Used - Like New');
    expect(result.metadata.conditionSource).toBe('offers');
  });
});

