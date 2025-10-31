/**
 * Unit Tests: Amazon Condition Enrichment
 */

import { jest } from '@jest/globals';

// Create mock functions at module scope
const mockDetails = jest.fn();

// Mock dependencies BEFORE importing modules
jest.mock('../../src/services/AmazonService.rainforest.js', () => ({
  details: mockDetails,
}));

// Create a mock cache instance that will be returned by getCache
const mockCacheInstance = {
  get: jest.fn(),
  set: jest.fn(),
};

jest.mock('../../src/utils/cache.js', () => ({
  getCache: jest.fn(() => mockCacheInstance),
}));

jest.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
}));

// Import AFTER mocking
const {
  selectBestOffer,
  extractConditionFromProduct,
  enrichSingleItem,
  resolveAsin,
} = await import('../../src/services/AmazonEnrichment.js');
const AmazonService = await import('../../src/services/AmazonService.rainforest.js');
const { getCache } = await import('../../src/utils/cache.js');

describe('AmazonEnrichment - resolveAsin', () => {
  it('should resolve from item.asin (priority 1)', () => {
    const item = {
      asin: 'B08N5WRWNW',
      id: 'B07XYZ1234',
      metadata: { asin: 'B06ABC5678' }
    };
    expect(resolveAsin(item)).toBe('B08N5WRWNW');
  });

  it('should resolve from metadata.asin when item.asin missing (priority 2)', () => {
    const item = {
      id: 'B07XYZ1234',
      metadata: { asin: 'B06ABC5678' }
    };
    expect(resolveAsin(item)).toBe('B06ABC5678');
  });

  it('should resolve from id when it matches ASIN pattern (priority 3)', () => {
    const item = {
      id: 'B0ABCDEF12'
    };
    expect(resolveAsin(item)).toBe('B0ABCDEF12');
  });

  it('should return null when id does not match ASIN pattern', () => {
    const item = {
      id: 'invalid-id-123'
    };
    expect(resolveAsin(item)).toBeNull();
  });

  it('should return null when id is lowercase (ASIN must be uppercase)', () => {
    const item = {
      id: 'b08n5wrwnw'
    };
    expect(resolveAsin(item)).toBeNull();
  });

  it('should return null when id is wrong length', () => {
    expect(resolveAsin({ id: 'B08N5WRW' })).toBeNull(); // Too short
    expect(resolveAsin({ id: 'B08N5WRWNWA' })).toBeNull(); // Too long
  });

  it('should return null for null or undefined item', () => {
    expect(resolveAsin(null)).toBeNull();
    expect(resolveAsin(undefined)).toBeNull();
    expect(resolveAsin({})).toBeNull();
  });
});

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
  beforeEach(() => {
    // Reset mock calls before each test
    mockCacheInstance.get.mockReset();
    mockCacheInstance.set.mockReset();
    mockDetails.mockReset();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should skip enrichment when no ASIN', async () => {
    const item = { id: 'test-1', title: 'Test Product' };
    const result = await enrichSingleItem(item);
    
    expect(result.condition).toBeNull();
    expect(result.metadata.conditionSource).toBe('none');
    expect(mockCacheInstance.get).not.toHaveBeenCalled();
  });

  it('should use cached data when available', async () => {
    mockCacheInstance.get.mockResolvedValue({
      condition: 'new',
      rawCondition: 'New',
      source: 'buybox',
    });

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('new');
    expect(result.metadata.conditionRaw).toBe('New');
    expect(result.metadata.conditionSource).toBe('buybox');
    expect(mockCacheInstance.get).toHaveBeenCalledWith(expect.stringContaining('B08N5WRWNW'));
  });

  it('should fetch and cache on cache miss', async () => {
    mockCacheInstance.get.mockResolvedValue(null);
    mockDetails.mockResolvedValue({
      buybox_winner: { condition: 'New' },
      offers: [],
    });

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('new');
    expect(result.metadata.conditionRaw).toBe('New');
    expect(result.metadata.conditionSource).toBe('buybox');
    expect(mockCacheInstance.set).toHaveBeenCalled();
  });

  it('should handle API errors gracefully', async () => {
    mockCacheInstance.get.mockResolvedValue(null);
    mockDetails.mockRejectedValue(new Error('API timeout'));

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBeNull();
    expect(result.metadata.conditionSource).toBe('error');
  });

  it('should normalize condition from offers', async () => {
    mockCacheInstance.get.mockResolvedValue(null);
    mockDetails.mockResolvedValue({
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

  it('should resolve ASIN from id when asin field missing', async () => {
    mockCacheInstance.get.mockResolvedValue(null);
    mockDetails.mockResolvedValue({
      buybox_winner: { condition: 'New' },
      offers: [],
    });

    // Item with only id (ASIN pattern)
    const item = { id: 'B0ABCDEF12', title: 'Test Product', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('new');
    expect(result.metadata.conditionRaw).toBe('New');
    expect(result.metadata.conditionSource).toBe('buybox');
    // Verify details was called with the resolved ASIN
    expect(mockDetails).toHaveBeenCalledWith(
      expect.objectContaining({ asin: 'B0ABCDEF12' })
    );
  });

  it('should handle buybox_winner.condition as object { is_new: true }', async () => {
    mockCacheInstance.get.mockResolvedValue(null);
    mockDetails.mockResolvedValue({
      buybox_winner: {
        condition: { is_new: true, raw: 'New' }
      },
      offers: [],
    });

    const item = { asin: 'B0CX1ST6QF', id: 'B0CX1ST6QF', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('new');
    expect(result.metadata.conditionRaw).toBe('New');
    expect(result.metadata.conditionSource).toBe('buybox');
  });

  it('should handle offer condition as object { is_refurbished: true }', async () => {
    mockCacheInstance.get.mockResolvedValue(null);
    mockDetails.mockResolvedValue({
      offers: [
        { condition: { is_refurbished: true, raw: 'Refurbished' }, price: { value: 25 } },
      ],
    });

    const item = { asin: 'B08N5WRWNW', id: 'test-1', metadata: {} };
    const result = await enrichSingleItem(item);

    expect(result.condition).toBe('refurbished');
    expect(result.metadata.conditionRaw).toBe('Refurbished');
    expect(result.metadata.conditionSource).toBe('offers');
  });
});

