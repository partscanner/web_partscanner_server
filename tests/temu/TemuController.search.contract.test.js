/**
 * Temu Controller Contract Test Suite
 * 
 * Purpose: Contract test of HTTP endpoint with schema validation and DTO response
 * Scope: Full HTTP request/response cycle for /api/temu/search endpoint
 */

const request = require('supertest');
const express = require('express');
const temuRouter = require('../../src/routes/temu.routes');
const { errorHandler } = require('../../src/middlewares/errorHandler');
const { AppError } = require('../../src/errors/AppError');

// Mock dependencies to control behavior
jest.mock('../../src/services/TemuService');
jest.mock('../../src/config/temu.config', () => ({
  enabled: true,
  apiKey: 'test-temu-api-key'
}));

const TemuService = require('../../src/services/TemuService');

describe('Temu Controller Contract Tests', () => {
  let app;
  
  beforeAll(() => {
    // Set up Express app with Temu routes for testing
    app = express();
    app.use(express.json());
    
    // Add request ID middleware for correlation
    app.use((req, res, next) => {
      req.id = 'test-req-' + Date.now();
      next();
    });
    
    app.use('/api/temu', temuRouter);
    app.use(errorHandler);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/temu/search', () => {
    test('should return 200 with normalized DTO array on successful search', async () => {
      // Arrange - Mock TemuService.search to return items with Temu-specific fields
      const mockServiceResponse = {
        status: 200,
        raw: { goods_list: [] },
        items: [
          {
            goods_name: 'Universal Brake Pads Set for Cars',
            price_str: '$22.99',
            currency: 'USD',
            goods_image: 'https://example.com/temu-brake-pads.jpg',
            goods_url: 'https://temu.com/goods/12345',
            store_name: 'Auto Parts Direct',
            store_rating: 4.3,
            shipping_fee: '$3.99',
            delivery_time: '5-7 business days'
          }
        ],
        telemetry: { searchCleanLength: 15, oemNumbersCount: 0, latencyMs: 200 }
      };
      
      TemuService.search.mockResolvedValue(mockServiceResponse);
      
      // Act - Make GET request with valid query parameters
      const response = await request(app)
        .get('/api/temu/search')
        .query({
          searchClean: 'brake pads cars',
          country: 'US',
          page: 1
        });
      
      // Assert response and DTO format
      expect(response.status).toBe(200);
      expect(response.body).toBeInstanceOf(Array);
      expect(response.body).toHaveLength(1);
      
      const item = response.body[0];
      
      // Assert required DTO fields with new format
      expect(item).toHaveProperty('title', expect.any(String));
      expect(item).toHaveProperty('priceValue', expect.any(Number));
      expect(item).toHaveProperty('currency', 'USD');
      expect(item).toHaveProperty('priceDisplay', expect.any(String));
      expect(item).toHaveProperty('image', expect.any(String));
      expect(item).toHaveProperty('link', expect.any(String));
      expect(item).toHaveProperty('source', 'temu');
      
      // Assert optional Temu-specific attributes (may be null when not available)
      expect(item).toHaveProperty('sellerName');
      expect(item.sellerName).toEqual(expect.anything()); // Can be string or null
      expect(item).toHaveProperty('sellerRating');
      expect(item.sellerRating).toEqual(expect.anything()); // Can be number or null
      expect(item).toHaveProperty('condition');
      expect(item.condition).toEqual(expect.anything()); // Can be string ('new' default) or null
      expect(item).toHaveProperty('shippingCost');
      expect(item.shippingCost).toEqual(expect.anything()); // Can be number or null
      expect(item).toHaveProperty('deliveryEstimate');
      expect(item.deliveryEstimate).toEqual(expect.anything()); // Can be string or null
      
      // Assert OpenAI Stage 2 fields (explicitly null until integrated)
      expect(item).toHaveProperty('matchedOEM');
      expect(item).toHaveProperty('isMatch');
      expect(item).toHaveProperty('confidence');
      
      // Assert service was called with correct parameters
      expect(TemuService.search).toHaveBeenCalledWith({
        searchClean: 'brake pads cars',
        oemNumbers: undefined,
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
          .get('/api/temu/search')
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
        telemetry: { searchCleanLength: 10, latencyMs: 80 }
      };
      TemuService.search.mockResolvedValue(mockServiceResponse);
      
      // Act - Request with minimal parameters
      const response = await request(app)
        .get('/api/temu/search')
        .query({ searchClean: 'temu test' });
      
      // Assert defaults were applied
      expect(response.status).toBe(200);
      expect(TemuService.search).toHaveBeenCalledWith({
        searchClean: 'temu test',
        oemNumbers: undefined,
        country: 'US', // Default
        page: 1 // Default
      });
    });
    
    test('should return 503 when Temu service is disabled', async () => {
      // Arrange - Mock config to show service disabled
      const originalEnabled = process.env.MARKET_TEMU_ENABLED;
      process.env.MARKET_TEMU_ENABLED = 'false';
      
      // Mock service to throw disabled error (simulating real behavior)
      const serviceSpy = jest.spyOn(TemuService, 'search').mockRejectedValue(
        new AppError('SERVICE_UNAVAILABLE', 503, 'Temu API is disabled', { 
          service: 'temu',
          reason: 'MARKET_TEMU_ENABLED=false' 
        })
      );
      
      try {
        // Act
        const response = await request(app)
          .get('/api/temu/search')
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
          process.env.MARKET_TEMU_ENABLED = originalEnabled;
        } else {
          delete process.env.MARKET_TEMU_ENABLED;
        }
        serviceSpy.mockRestore();
      }
    });

    test('should handle Temu-specific price formats correctly', async () => {
      // Arrange - Mock service with various Temu price formats
      const mockServiceResponse = {
        status: 200,
        raw: {},
        items: [
          { goods_name: 'Item 1', price_str: '$15.99', currency: 'USD' },
          { goods_name: 'Item 2', min_price: 25.50, currency: 'USD' },
          { goods_name: 'Item 3', price_amount: 35.75, formatted_price: '$35.75' }
        ],
        telemetry: { latencyMs: 100 }
      };
      TemuService.search.mockResolvedValue(mockServiceResponse);
      
      // Act
      const response = await request(app)
        .get('/api/temu/search')
        .query({ searchClean: 'test items' });
      
      // Assert all items have proper numeric priceValue
      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(3);
      
      response.body.forEach(item => {
        expect(item).toHaveProperty('priceValue', expect.any(Number));
        expect(item).toHaveProperty('currency');
        expect([null, expect.any(String)]).toContainEqual(item.currency); // Accept null or string
        expect(item).toHaveProperty('source', 'temu');
      });
    });
  });
});
