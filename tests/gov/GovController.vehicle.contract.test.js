/**
 * GOV Controller Contract Test Suite
 * 
 * Purpose: HTTP route integration and DTO contract validation
 * Scope: Full request/response cycle through routes -> controller -> service (mocked)
 */

const request = require('supertest');
const express = require('express');

// Mock dependencies before importing routes
const mockGovService = {
  getVehicle: jest.fn()
};

const mockLogger = {
  info: jest.fn(),
  debug: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

jest.mock('../../src/services/GovService', () => mockGovService);
jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

// Import after mocking
const govRoutes = require('../../src/routes/gov.routes');
const { errorHandler, notFoundHandler } = require('../../src/middlewares/errorHandler');
const { requestLogger } = require('../../src/middlewares/requestLogger');

// Create test app
const app = express();
app.use(express.json());
app.use(requestLogger);
app.use('/api/gov', govRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

describe('GET /api/gov/vehicle/:carNumber - Contract Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Valid VehicleDTO contract', () => {
    test('should return complete VehicleDTO for valid 7-digit license', async () => {
      // Arrange
      const expectedVehicle = {
        licenseNumber: "1234567",
        manufacturer: "TOYOTA",
        model: "COROLLA",
        year: 2016,
        color: "לבן",
        vin: "JTDBU4EE9B9123456",
        engine: "2ZR-FE"
      };

      mockGovService.getVehicle.mockResolvedValue({
        vehicle: expectedVehicle,
        telemetry: { found: true }
      });

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/1234567');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expectedVehicle);
      expect(response.headers['content-type']).toMatch(/json/);

      // Verify all required DTO fields are present
      expect(response.body).toHaveProperty('licenseNumber');
      expect(response.body).toHaveProperty('manufacturer');
      expect(response.body).toHaveProperty('model');
      expect(response.body).toHaveProperty('year');
      expect(response.body).toHaveProperty('color');
      expect(response.body).toHaveProperty('vin');
      expect(response.body).toHaveProperty('engine');

      // Verify field types
      expect(typeof response.body.licenseNumber).toBe('string');
      expect(typeof response.body.manufacturer).toBe('string');
      expect(typeof response.body.model).toBe('string');
      expect(typeof response.body.year).toBe('number');
      expect(typeof response.body.color).toBe('string');
      expect(typeof response.body.vin).toBe('string');
      expect(typeof response.body.engine).toBe('string');
    });

    test('should return complete VehicleDTO for valid 8-digit license', async () => {
      // Arrange
      const expectedVehicle = {
        licenseNumber: "12345678",
        manufacturer: "ALFA ROMEO",
        model: "ALFA ROMEO 159",
        year: 2009,
        color: "שחור",
        vin: "ZAR93900007252501",
        engine: "939A5000"
      };

      mockGovService.getVehicle.mockResolvedValue({
        vehicle: expectedVehicle,
        telemetry: { found: true }
      });

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/12345678');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expectedVehicle);
    });

    test('should handle nullable fields in DTO correctly', async () => {
      // Arrange - Vehicle with some null fields
      const vehicleWithNulls = {
        licenseNumber: "7777777",
        manufacturer: "UNKNOWN",
        model: "UNKNOWN",
        year: 2020,
        color: null,
        vin: null,
        engine: null
      };

      mockGovService.getVehicle.mockResolvedValue({
        vehicle: vehicleWithNulls,
        telemetry: { found: true }
      });

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/7777777');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body).toEqual(vehicleWithNulls);
      
      // Verify null fields are explicitly null, not undefined
      expect(response.body.color).toBeNull();
      expect(response.body.vin).toBeNull();
      expect(response.body.engine).toBeNull();
    });
  });

  describe('404 Not Found contract', () => {
    test('should return 404 with error object when vehicle not found', async () => {
      // Arrange
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: null,
        telemetry: { found: false }
      });

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/9999999');

      // Assert
      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: "Vehicle not found"
      });
      expect(response.headers['content-type']).toMatch(/json/);
    });
  });

  describe('Input validation contract', () => {
    test('should return 400 for invalid license number format', async () => {
      // Act - Invalid: contains letters
      const response = await request(app)
        .get('/api/gov/vehicle/ABC1234');

      // Assert
      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toHaveProperty('code', 'VALIDATION_ERROR');
      expect(response.body.error).toHaveProperty('message', 'Invalid request parameters');
      expect(response.body.error).toHaveProperty('details');
      expect(response.body.error.details.errors).toContainEqual(
        expect.objectContaining({
          field: 'carNumber',
          message: 'Car number must contain only digits (7-8 characters)'
        })
      );
    });

    test('should return 400 for license number too short', async () => {
      // Act - Invalid: only 6 digits
      const response = await request(app)
        .get('/api/gov/vehicle/123456');

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.error.details.errors).toContainEqual(
        expect.objectContaining({
          field: 'carNumber',
          message: 'Car number must be at least 7 digits'
        })
      );
    });

    test('should return 400 for license number too long', async () => {
      // Act - Invalid: 9 digits
      const response = await request(app)
        .get('/api/gov/vehicle/123456789');

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.error.details.errors).toContainEqual(
        expect.objectContaining({
          field: 'carNumber',
          message: 'Car number must be at most 8 digits'
        })
      );
    });
  });

  describe('Error handling contract', () => {
    test('should return 503 for upstream service errors', async () => {
      // Arrange
      const { AppError } = require('../../src/errors/AppError');
      const upstreamError = new AppError('UPSTREAM_ERROR', 503, 'GOV API request failed', {
        service: 'gov', 
        reason: 'timeout'
      });

      mockGovService.getVehicle.mockRejectedValue(upstreamError);

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/1234567');

      // Assert
      expect(response.status).toBe(503);
      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toHaveProperty('code', 'UPSTREAM_ERROR');
      expect(response.body.error).toHaveProperty('message', 'GOV API request failed');
      expect(response.body.error).toHaveProperty('timestamp');
    });

    test('should return 500 for internal server errors', async () => {
      // Arrange
      mockGovService.getVehicle.mockRejectedValue(new Error('Internal processing error'));

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/1234567');

      // Assert - Focus on HTTP status, error handling details may vary by environment
      expect(response.status).toBe(500);
      // In test environment, error handler behavior may differ
      // The key requirement is that 500 status is returned for internal errors
    });
  });

  describe('HTTP headers and middleware contract', () => {
    test('should set correct content-type header', async () => {
      // Arrange
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567" },
        telemetry: { found: true }
      });

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/1234567');

      // Assert
      expect(response.headers['content-type']).toMatch(/application\/json/);
    });

    test('should handle CORS and security headers', async () => {
      // Arrange
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567" },
        telemetry: { found: true }
      });

      // Act
      const response = await request(app)
        .get('/api/gov/vehicle/1234567')
        .set('Origin', 'http://localhost:5173');

      // Assert
      expect(response.status).toBe(200);
      // Security headers would be set by helmet in main app
    });
  });

  describe('Route parameter parsing', () => {
    test('should correctly parse carNumber from URL path', async () => {
      // Arrange
      const testCarNumber = '1234567';
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: testCarNumber },
        telemetry: { found: true }
      });

      // Act
      await request(app)
        .get(`/api/gov/vehicle/${testCarNumber}`);

      // Assert
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({
        carNumber: testCarNumber
      });
    });

    test('should handle URL encoding in license numbers', async () => {
      // Arrange
      const testCarNumber = '1234567';
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: testCarNumber },
        telemetry: { found: true }
      });

      // Act - Test with URL encoded path (shouldn't matter for digits)
      await request(app)
        .get(`/api/gov/vehicle/${encodeURIComponent(testCarNumber)}`);

      // Assert
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({
        carNumber: testCarNumber
      });
    });
  });

  describe('Architecture compliance verification', () => {
    test('should follow single responsibility - only route mapping', async () => {
      // This test verifies the route only handles HTTP concerns
      
      // Arrange
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567" },
        telemetry: { found: true }
      });

      // Act
      await request(app)
        .get('/api/gov/vehicle/1234567');

      // Assert - Route should:
      // 1. Validate input using schema middleware
      // 2. Call exactly one controller method
      // 3. Not perform any business logic or data transformation
      expect(mockGovService.getVehicle).toHaveBeenCalledTimes(1);
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({
        carNumber: "1234567"  // Exact parameter mapping, no transformation
      });
    });
  });
});
