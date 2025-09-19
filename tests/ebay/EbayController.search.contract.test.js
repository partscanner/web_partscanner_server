/**
 * eBay Controller Contract Test Suite
 * 
 * Purpose: Contract test of HTTP endpoint with schema validation and DTO response
 * Scope: Full HTTP request/response cycle for /api/ebay/search endpoint
 */

const request = require('supertest');
const express = require('express');
const ebayRouter = require('../../src/routes/ebay.routes');
const { errorHandler } = require('../../src/middlewares/errorHandler');
const { AppError } = require('../../src/errors/AppError');

// Mock dependencies to control behavior
jest.mock('../../src/services/EbayService');
jest.mock('../../src/config/ebay.config', () => ({
  enabled: true,
  apiKey: 'test-ebay-api-key'
}));

const EbayService = require('../../src/services/EbayService');

describe('eBay Controller Contract Tests', () => {
  let app;
  
  beforeAll(() => {
    // Set up Express app with eBay routes for testing
    app = express();
    app.use(express.json());
    
    // Add request ID middleware for correlation
    app.use((req, res, next) => {
      req.id = 'test-req-' + Date.now();
      next();
    });
    
    app.use('/api/ebay', ebayRouter);
    app.use(errorHandler);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/ebay/search', () => {
    test('should return 200 with normalized DTO array on successful search', async () => {
      // Arrange - Mock EbayService.search to return items with eBay-specific fields
      const mockServiceResponse = {
        status: 200,
        raw: { searchResult: {} },
        items: [
          {
            title: 'Honda Civic Brake Pads OEM Compatible',
            currentPrice: { value: 35.99, currency: 'USD' },
            image: 'https://example.com/ebay-brake-pads.jpg',
            viewItemURL: 'https://ebay.com/itm/123456789',
            sellerUserName: 'autoparts_pro',
            sellerFeedbackScore: 4567,
            conditionDisplayName: 'New',
            shippingCost: { value: 7.99, currency: 'USD' },
            handlingTime: '2'
          }
        ],
        telemetry: { searchCleanLength: 18, oemNumbersCount: 1, latencyMs: 150 }
      };
      
      EbayService.search.mockResolvedValue(mockServiceResponse);
      
      // Act - Make GET request with valid query parameters
      const response = await request(app)
        .get('/api/ebay/search?searchClean=honda%20civic%20brake%20pads&oemNumbers[]=45022-S9A-000&country=US&page=1');
      
      // Assert response and DTO format
      expect(response.status).toBe(200);
      expect(response.body).toBeInstanceOf(Array);
      expect(response.body).toHaveLength(1);
      
      const item = response.body[0];
      
      // Assert required DTO fields with new format
      expect(item).toHaveProperty('title', expect.any(String));
      expect(item).toHaveProperty('priceValue', expect.any(Number));
      expect(item).toHaveProperty('currency', 'USD');
      expect(item).toHaveProperty('priceDisplay'); 
      expect([null, expect.any(String)]).toContainEqual(item.priceDisplay); // Accept null or string
      expect(item).toHaveProperty('image', expect.any(String));
      expect(item).toHaveProperty('link', expect.any(String));
      expect(item).toHaveProperty('source', 'ebay');
      
      // Assert optional eBay-specific attributes (may be null when not available)
      expect(item).toHaveProperty('sellerName');
      expect(item.sellerName).toEqual(expect.anything()); // Can be string or null
      expect(item).toHaveProperty('sellerRating');
      expect(item.sellerRating).toEqual(expect.anything()); // Can be number or null
      expect(item).toHaveProperty('condition');
      expect(item.condition).toEqual(expect.anything()); // Can be string or null
      expect(item).toHaveProperty('shippingCost');
      expect(item.shippingCost).toEqual(expect.anything()); // Can be number or null
      expect(item).toHaveProperty('deliveryEstimate');
      expect(item.deliveryEstimate).toEqual(expect.anything()); // Can be string or null
      
      // Assert OpenAI Stage 2 fields (explicitly null until integrated)
      expect(item).toHaveProperty('matchedOEM');
      expect(item).toHaveProperty('isMatch');
      expect(item).toHaveProperty('confidence');
      
      // Assert service was called with correct parameters
      expect(EbayService.search).toHaveBeenCalledWith({
        searchClean: 'honda civic brake pads',
        oemNumbers: ['45022-S9A-000'],
        country: 'US',
        page: 1
      });
    });

    test('should validate query parameters and return 400 on validation errors', async () => {
      const invalidQueries = [
        { query: {}, description: 'missing searchClean (required field)' },
        { query: { searchClean: 'x' }, description: 'searchClean too short (< 2 characters)' },
        { query: { searchClean: 'a'.repeat(201) }, description: 'searchClean too long (> 200 characters)' },
        { query: { searchClean: 'valid search', page: 0 }, description: 'page too low (< 1)' },
        { query: { searchClean: 'valid search', page: 6 }, description: 'page too high (> 5)' }
      ];

      for (const { query, description } of invalidQueries) {
        const response = await request(app)
          .get('/api/ebay/search')
          .query(query);
        
        expect(response.status).toBe(400);
        expect(response.body).toHaveProperty('error');
        expect(response.body).toHaveProperty('code', 'VALIDATION_ERROR');
      }
    });

    test('should apply default values for optional parameters', async () => {
      // Arrange - Mock service response
      const mockServiceResponse = {
        status: 200,
        raw: {},
        items: [],
        telemetry: { searchCleanLength: 12, latencyMs: 75 }
      };
      EbayService.search.mockResolvedValue(mockServiceResponse);
      
      // Act - Request with minimal parameters
      const response = await request(app)
        .get('/api/ebay/search')
        .query({ searchClean: 'ebay test' });
      
      // Assert defaults were applied
      expect(response.status).toBe(200);
      expect(EbayService.search).toHaveBeenCalledWith({
        searchClean: 'ebay test',
        oemNumbers: undefined,
        country: 'US', // Default
        page: 1 // Default
      });
    });
    
    test('should return 503 when eBay service is disabled', async () => {
      // Arrange - Mock config to show service disabled
      const originalEnabled = process.env.MARKET_EBAY_ENABLED;
      process.env.MARKET_EBAY_ENABLED = 'false';
      
      // Mock service to throw disabled error (simulating real behavior)
      const serviceSpy = jest.spyOn(EbayService, 'search').mockRejectedValue(
        new AppError('SERVICE_UNAVAILABLE', 503, 'eBay API is disabled', { 
          service: 'ebay',
          reason: 'MARKET_EBAY_ENABLED=false' 
        })
      );
      
      try {
        // Act
        const response = await request(app)
          .get('/api/ebay/search')
          .query({ searchClean: 'test search' });
        
        // Assert
        expect(response.status).toBe(503);
        expect(response.body).toHaveProperty('error');
        expect(response.body.error).toHaveProperty('code', 'SERVICE_UNAVAILABLE');
        expect(response.body.error.message).toContain('disabled');
        
        // Verify service was called but failed due to disabled flag
        expect(serviceSpy).toHaveBeenCalledWith({
          searchClean: 'test search',
          oemNumbers: undefined,
          country: 'US',
          page: 1
        });
      } finally {
        // Cleanup
        if (originalEnabled !== undefined) {
          process.env.MARKET_EBAY_ENABLED = originalEnabled;
        } else {
          delete process.env.MARKET_EBAY_ENABLED;
        }
        serviceSpy.mockRestore();
      }
    });
  });
});
