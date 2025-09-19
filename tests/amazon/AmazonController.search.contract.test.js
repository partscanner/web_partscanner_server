/**
 * Amazon Controller Contract Test Suite
 * 
 * Purpose: Contract test of HTTP endpoint with schema validation and DTO response
 * Scope: Full HTTP request/response cycle for /api/amazon/search endpoint
 * 
 * Test Strategy:
 * - Use supertest to make actual HTTP requests to Express app
 * - Mock AmazonService to return predictable test data
 * - Mock OpenAIManager Stage 2 vetting (when implemented)
 * - Test request validation (Zod schemas)
 * - Test response DTO format and status codes
 * - Test error scenarios (validation, service failures)
 */

const request = require('supertest');
const express = require('express');
const amazonRouter = require('../../src/routes/amazon.routes');
const { errorHandler } = require('../../src/middlewares/errorHandler');
const { AppError } = require('../../src/errors/AppError');
const amazonItems = require('../fixtures/amazon.items.json');
const vehicleSamples = require('../fixtures/vehicle.sample.json');

// Mock dependencies to control behavior
jest.mock('../../src/services/AmazonService');
jest.mock('../../src/config/amazon.config', () => ({
  enabled: true,
  apiKey: 'test-api-key'
}));

const AmazonService = require('../../src/services/AmazonService');

describe('Amazon Controller Contract Tests', () => {
  let app;
  
  beforeAll(() => {
    // Set up Express app with Amazon routes for testing
    app = express();
    app.use(express.json());
    
    // Add request ID middleware for correlation
    app.use((req, res, next) => {
      req.id = 'test-req-' + Date.now();
      next();
    });
    
    app.use('/api/amazon', amazonRouter);
    app.use(errorHandler);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/amazon/search', () => {
    test('should return 200 with normalized DTO array on successful search', async () => {
      // Arrange - Mock AmazonService.search to return items from fixture
      const mockServiceResponse = {
        status: 200,
        raw: { products: amazonItems },
        items: [
          {
            title: 'Genuine Honda Brake Pads 45022-S9A-000',
            price: '$45.99',
            currency: 'USD',
            image: 'https://example.com/honda-brake-pads.jpg',
            link: 'https://amazon.com/dp/B001EXACTMATCH',
            seller: 'Honda Parts Direct',
            seller_rating: 4.8,
            condition: 'New',
            shipping_cost: '$0.00',
            delivery_estimate: '2-3 business days'
          }
        ],
        telemetry: { searchCleanLength: 20, oemNumbersCount: 1, latencyMs: 100 }
      };
      
      AmazonService.search.mockResolvedValue(mockServiceResponse);
      
      // Act - Make GET request with valid query parameters
      const response = await request(app)
        .get('/api/amazon/search?searchClean=brake%20pads%20honda%20civic&oemNumbers[]=45022-S9A-000&country=US&page=1');
      
      // Assert response and DTO format
      expect(response.status).toBe(200);
      expect(response.body).toBeInstanceOf(Array);
      expect(response.body).toHaveLength(1);
      
      const item = response.body[0];
      
      // Assert required DTO fields with new format
      expect(item).toHaveProperty('title', expect.any(String));
      expect(item).toHaveProperty('priceValue', expect.any(Number)); // NEW: numeric price
      expect(item).toHaveProperty('currency', 'USD');
      expect(item).toHaveProperty('priceDisplay', expect.any(String)); // NEW: display string
      expect(item).toHaveProperty('image', expect.any(String));
      expect(item).toHaveProperty('link', expect.any(String));
      expect(item).toHaveProperty('source', 'amazon');
      
      // Assert optional DTO fields (may be null when not available)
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
      expect(AmazonService.search).toHaveBeenCalledWith({
        searchClean: 'brake pads honda civic',
        oemNumbers: ['45022-S9A-000'],
        country: 'US',
        page: 1
      });
    });

    test('should validate query parameters and return 400 on validation errors', async () => {
      const invalidQueries = [
        { query: {}, description: 'missing searchClean (required field)' },
        { query: { searchClean: 'a' }, description: 'searchClean too short (< 2 characters)' },
        { query: { searchClean: 'a'.repeat(201) }, description: 'searchClean too long (> 200 characters)' },
        { query: { searchClean: 'valid search', country: 'INVALID' }, description: 'invalid country (not supported)' },
        { query: { searchClean: 'valid search', page: 0 }, description: 'page too low (< 1)' },
        { query: { searchClean: 'valid search', page: 6 }, description: 'page too high (> 5)' },
        { query: { searchClean: 'valid search', oemNumbers: 'not-an-array' }, description: 'oemNumbers not array' },
        { query: { searchClean: 'valid search', oemNumbers: ['too-short'] }, description: 'oemNumbers with invalid format' }
      ];

      for (const { query, description } of invalidQueries) {
        const response = await request(app)
          .get('/api/amazon/search')
          .query(query);
        
        expect(response.status).toBe(400);
        expect(response.body).toHaveProperty('error');
        expect(response.body).toHaveProperty('code', 'VALIDATION_ERROR');
        expect(response.body).toHaveProperty('details');
        expect(response.body.details).toHaveProperty('errors');
        expect(Array.isArray(response.body.details.errors)).toBe(true);
      }
    });

    test('should apply default values for optional parameters', async () => {
      // Arrange - Mock service response
      const mockServiceResponse = {
        status: 200,
        raw: {},
        items: [],
        telemetry: { searchCleanLength: 10, latencyMs: 50 }
      };
      AmazonService.search.mockResolvedValue(mockServiceResponse);
      
      // Act - Request with minimal parameters
      const response = await request(app)
        .get('/api/amazon/search')
        .query({ searchClean: 'test search' });
      
      // Assert defaults were applied
      expect(response.status).toBe(200);
      expect(AmazonService.search).toHaveBeenCalledWith({
        searchClean: 'test search',
        oemNumbers: undefined,
        country: 'US', // Default
        page: 1 // Default
      });
    });
    
    test('should return 503 when Amazon service is disabled', async () => {
      // Arrange - Mock config to show service disabled
      const originalEnabled = process.env.MARKET_AMAZON_ENABLED;
      process.env.MARKET_AMAZON_ENABLED = 'false';
      
      // Mock service to throw disabled error (simulating real behavior)
      const serviceSpy = jest.spyOn(AmazonService, 'search').mockRejectedValue(
        new AppError('SERVICE_UNAVAILABLE', 503, 'Amazon API is disabled', { 
          service: 'amazon',
          reason: 'MARKET_AMAZON_ENABLED=false' 
        })
      );
      
      try {
        // Act
        const response = await request(app)
          .get('/api/amazon/search')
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
          process.env.MARKET_AMAZON_ENABLED = originalEnabled;
        } else {
          delete process.env.MARKET_AMAZON_ENABLED;
        }
        serviceSpy.mockRestore();
      }
    });
  });
});
