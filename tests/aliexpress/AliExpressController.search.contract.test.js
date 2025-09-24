/**
 * AliExpress Controller Contract Test Suite
 * 
 * Purpose: Contract test of HTTP endpoint with schema validation and DTO response
 * Scope: Full HTTP request/response cycle for /api/aliexpress/search endpoint
 * 
 * Test Strategy:
 * - Use supertest to make actual HTTP requests to Express app
 * - Mock AliExpressService to return predictable test data
 * - Mock OpenAIManager Stage 2 vetting (when implemented)
 * - Test request validation (Zod schemas)
 * - Test response DTO format and status codes
 * - Test error scenarios (validation, service failures)
 */

const request = require('supertest');
const express = require('express');
const aliexpressRouter = require('../../src/routes/aliexpress.routes');
const { errorHandler } = require('../../src/middlewares/errorHandler');
const { AppError } = require('../../src/errors/AppError');

// Mock dependencies to control behavior
jest.mock('../../src/services/AliExpressService');
jest.mock('../../src/config/aliexpress.config', () => ({
  enabled: true,
  apiKey: 'test-api-key'
}));
jest.mock('../../src/managers/OpenAIManager', () => ({
  vetListings: jest.fn()
}));
jest.mock('../../src/config/flags.config', () => ({
  isOpenAiEnabled: true,
  isOpenAiVettingEnabled: true,
  isOemRequired: false
}));

const AliExpressService = require('../../src/services/AliExpressService');
const { vetListings } = require('../../src/managers/OpenAIManager');

describe('AliExpress Controller Contract Tests', () => {
  let app;
  
  beforeAll(() => {
    // Set up Express app with AliExpress routes for testing
    app = express();
    app.use(express.json());
    
    // Add request ID middleware for correlation
    app.use((req, res, next) => {
      req.id = 'test-req-' + Date.now();
      next();
    });
    
    app.use('/api/aliexpress', aliexpressRouter);
    app.use(errorHandler);
  });

  beforeEach(() => {
    // Reset all mocks before each test
    jest.clearAllMocks();
  });

  describe('GET /api/aliexpress/search', () => {
    const mockServiceResponse = {
      status: 200,
      raw: { total: 2 },
      items: [
        {
          title: 'Car Part for Honda Civic 2018',
          salePrice: { amount: 45.99, currency: 'USD' },
          product_main_image_url: 'https://example.com/image1.jpg',
          product_detail_url: 'https://aliexpress.com/item/123',
          store_name: 'Car Parts Store',
          shop_score: 4.8
        },
        {
          title: 'Auto Component Honda Civic',
          app_sale_price: { amount: 52.30, currency: 'USD' },
          image_url: 'https://example.com/image2.jpg',
          detail_url: 'https://aliexpress.com/item/456',
          seller_name: 'Auto Shop',
          seller_rating: 4.5
        }
      ],
      telemetry: {
        latencyMs: 250,
        timestamp: new Date().toISOString(),
        searchCleanLength: 25,
        oemNumbersCount: 1
      }
    };

    it('should return 200 with normalized DTO for valid search without vetting', async () => {
      // Mock service call
      AliExpressService.search.mockResolvedValue(mockServiceResponse);

      const response = await request(app)
        .get('/api/aliexpress/search')
        .query({
          searchClean: 'Honda Civic 2018 brake pads'
        });

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body).toHaveLength(2);

      // Verify DTO structure for first item
      const firstItem = response.body[0];
      expect(firstItem).toMatchObject({
        title: 'Car Part for Honda Civic 2018',
        priceValue: 45.99,
        currency: 'USD',
        image: 'https://example.com/image1.jpg',
        link: 'https://aliexpress.com/item/123',
        source: 'aliexpress',
        sellerName: 'Car Parts Store',
        sellerRating: 4.8,
        condition: 'new',
        // Vetting fields should be null when no vetting
        isMatch: null,
        confidence: null,
        matchedOEM: null
      });

      // Verify service was called with correct parameters
      expect(AliExpressService.search).toHaveBeenCalledWith({
        searchClean: 'Honda Civic 2018 brake pads',
        oemNumbers: undefined,
        country: 'US',
        page: 1
      });
    });

    it('should return 200 with vetting results when vehicle context provided', async () => {
      // Mock service call
      AliExpressService.search.mockResolvedValue(mockServiceResponse);
      
      // Mock vetting call
      const mockVettingResponse = {
        items: [
          { 
            ...mockServiceResponse.items[0], 
            isMatch: true, 
            confidence: 0.92, 
            matchedOEM: '45022-S9A-000' 
          },
          { 
            ...mockServiceResponse.items[1], 
            isMatch: false, 
            confidence: 0.15, 
            matchedOEM: null 
          }
        ],
        telemetry: {
          matches: 1,
          avgConfidence: 0.535,
          latencyMs: 1200
        }
      };
      vetListings.mockResolvedValue(mockVettingResponse);

      const response = await request(app)
        .get('/api/aliexpress/search')
        .query({
          searchClean: 'Honda Civic 2018 brake pads OEM 45022-S9A-000',
          'oemNumbers[]': '45022-S9A-000',
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          page: 1
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(2);
      
      // First item should be vetted as match
      expect(response.body[0]).toMatchObject({
        isMatch: true,
        confidence: 0.92,
        matchedOEM: '45022-S9A-000'
      });

      // Second item should be vetted as non-match
      expect(response.body[1]).toMatchObject({
        isMatch: false,
        confidence: 0.15,
        matchedOEM: null
      });

      // Verify vetting was called
      expect(vetListings).toHaveBeenCalledWith({
        vehicle: {
          make: 'Honda',
          model: 'Civic',
          year: 2018
        },
        searchClean: 'Honda Civic 2018 brake pads OEM 45022-S9A-000',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          aliexpress: mockServiceResponse.items
        },
        correlationId: expect.any(String)
      });
    });

    it('should return 400 for invalid search query', async () => {
      const response = await request(app)
        .get('/api/aliexpress/search')
        .query({
          searchClean: 'x' // Too short
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('Invalid request parameters')
      });
    });

    it('should return 400 for invalid country code', async () => {
      const response = await request(app)
        .get('/api/aliexpress/search')
        .query({
          searchClean: 'Honda Civic brake pads',
          country: 'XX'
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should handle service errors gracefully', async () => {
      AliExpressService.search.mockRejectedValue(
        new AppError('UPSTREAM_ERROR', 503, 'AliExpress API timeout')
      );

      const response = await request(app)
        .get('/api/aliexpress/search')
        .query({
          searchClean: 'Honda Civic brake pads'
        });

      expect(response.status).toBe(503);
      expect(response.body.error).toMatchObject({
        code: 'UPSTREAM_ERROR',
        message: 'AliExpress API timeout'
      });
    });

    it('should gracefully degrade when vetting fails', async () => {
      AliExpressService.search.mockResolvedValue(mockServiceResponse);
      vetListings.mockRejectedValue(new Error('OpenAI service unavailable'));

      const response = await request(app)
        .get('/api/aliexpress/search')
        .query({
          searchClean: 'Honda Civic 2018 brake pads',
          'oemNumbers[]': '45022-S9A-000',
          make: 'Honda',
          model: 'Civic',
          year: 2018
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(2);
      
      // Vetting fields should be null when vetting fails
      expect(response.body[0]).toMatchObject({
        isMatch: null,
        confidence: null,
        matchedOEM: null
      });
    });
  });

  describe('GET /api/aliexpress/details', () => {
    it('should return 503 for not implemented details endpoint', async () => {
      AliExpressService.details.mockRejectedValue(
        new AppError('SERVICE_UNAVAILABLE', 503, 'AliExpress details endpoint not yet implemented')
      );

      const response = await request(app)
        .get('/api/aliexpress/details')
        .query({
          itemId: '12345'
        });

      expect(response.status).toBe(503);
      expect(response.body.error).toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        message: 'AliExpress details endpoint not yet implemented'
      });
    });
  });
});
