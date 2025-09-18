/**
 * Amazon Service Test Suite  
 * 
 * Purpose: IO-only service correctness using http + CB utils (mocked)
 * Scope: services/AmazonService.js - search, details, health methods
 */

const nock = require('nock');
const AmazonService = require('../../src/services/AmazonService');
const { AppError } = require('../../src/errors/AppError');

// Mock the config module to control environment behavior
jest.mock('../../src/config/amazon.config', () => ({
  enabled: true,
  apiKey: 'test-api-key',
  baseURL: 'https://test-amazon-api.example.com',
  host: 'test-amazon-api.example.com', 
  timeoutMs: 5000,
  retries: 2,
  baseDelayMs: 100
}));

describe('AmazonService', () => {
  const validSearchParams = {
    searchClean: 'brake pads honda civic',
    oemNumbers: ['45022-S9A-000'],
    country: 'US',
    page: 1
  };

  beforeEach(() => {
    nock.cleanAll();
  });

  afterEach(() => {
    nock.cleanAll();
  });

  describe('search method', () => {
    test('should return structured response on successful API call', async () => {
      // Arrange - Mock successful Amazon API response
      const mockApiResponse = {
        data: {
          products: [
            {
              title: 'Test Brake Pads',
              price: '$29.99',
              currency: 'USD',
              image: 'https://example.com/image.jpg',
              link: 'https://amazon.com/dp/B001TEST'
            }
          ]
        }
      };
      
      nock('https://test-amazon-api.example.com')
        .get('/search')
        .query(true) // Accept any query parameters
        .reply(200, mockApiResponse);
      
      // Act
      const result = await AmazonService.search(validSearchParams);
      
      // Assert
      expect(result).toHaveProperty('status', 200);
      expect(result).toHaveProperty('raw');
      expect(result).toHaveProperty('items');
      expect(result).toHaveProperty('telemetry');
      
      expect(result.items).toBeInstanceOf(Array);
      expect(result.telemetry).toHaveProperty('latencyMs', expect.any(Number));
      expect(result.telemetry).toHaveProperty('searchCleanLength', validSearchParams.searchClean.length);
    });

    test('should handle service disabled scenario', async () => {
      // Mock the config to show disabled service
      jest.doMock('../../src/config/amazon.config', () => ({
        enabled: false,
        apiKey: 'test-api-key'
      }));
      
      // Reload the service to pick up the new config
      jest.resetModules();
      const AmazonServiceDisabled = require('../../src/services/AmazonService');
      
      // Act & Assert
      await expect(AmazonServiceDisabled.search(validSearchParams))
        .rejects.toMatchObject({
          status: 503,
          code: 'SERVICE_UNAVAILABLE'
        });
    });
    
    test('should map 5xx errors to AppError.upstreamError', async () => {
      // Arrange - Mock 500 server error
      nock('https://test-amazon-api.example.com')
        .get('/search')
        .query(true)
        .reply(500, { error: 'Internal server error' });
      
      // Act & Assert
      await expect(AmazonService.search(validSearchParams))
        .rejects.toMatchObject({
          status: expect.any(Number),
          message: expect.stringContaining('server error')
        });
    });
    
    test('should map 429 rate limit to AppError.upstreamError', async () => {
      // Arrange - Mock rate limit response
      nock('https://test-amazon-api.example.com')
        .get('/search')
        .query(true)
        .reply(429, { error: 'Rate limit exceeded' });
      
      // Act & Assert
      await expect(AmazonService.search(validSearchParams))
        .rejects.toMatchObject({
          status: expect.any(Number),
          message: expect.stringContaining('rate limit')
        });
    });
  });
});