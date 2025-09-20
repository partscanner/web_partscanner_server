/**
 * GOV Controller Test Suite
 * 
 * Purpose: Request orchestration correctness using mocked service
 * Scope: controllers/GovController.js - getVehicle method
 */

// Mock dependencies
const mockLogger = {
  info: jest.fn(),
  debug: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

const mockGovService = {
  getVehicle: jest.fn()
};

// Mock dependencies before importing
jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

jest.mock('../../src/services/GovService', () => mockGovService);

// Import after mocking
const GovController = require('../../src/controllers/GovController');
const { AppError } = require('../../src/errors/AppError');

describe('GovController.getVehicle', () => {
  let req, res, next;

  beforeEach(() => {
    jest.clearAllMocks();

    req = {
      id: 'test-req-gov-001',
      headers: { 'x-correlation-id': 'correlation-gov-001' },
      params: { carNumber: '1234567' }
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    next = jest.fn();
  });

  describe('Successful vehicle lookup', () => {
    test('should return 200 with VehicleDTO when vehicle is found', async () => {
      // Arrange
      const mockVehicle = {
        licenseNumber: "1234567",
        manufacturer: "TOYOTA",
        model: "COROLLA", 
        year: 2016,
        color: "לבן",
        vin: "JTDBU4EE9B9123456",
        engine: "2ZR-FE"
      };

      const mockServiceResult = {
        vehicle: mockVehicle,
        telemetry: {
          carNumber: "1234567",
          found: true,
          latencyMs: 150,
          timestamp: "2025-09-19T12:00:00.000Z"
        }
      };

      mockGovService.getVehicle.mockResolvedValue(mockServiceResult);

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({ carNumber: "1234567" });
      
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockVehicle);

      expect(mockLogger.info).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001',
        carNumber: '1234567'
      }, 'gov-controller:vehicle:start');

      expect(mockLogger.info).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001',
        carNumber: '1234567',
        found: true,
        totalLatencyMs: expect.any(Number)
      }, 'gov-controller:vehicle:success');

      expect(next).not.toHaveBeenCalled();
    });

    test('should handle 8-digit license number correctly', async () => {
      // Arrange
      req.params.carNumber = '12345678';
      
      const mockVehicle = {
        licenseNumber: "12345678",
        manufacturer: "ALFA ROMEO",
        model: "ALFA ROMEO 159",
        year: 2009,
        color: "שחור",
        vin: "ZAR93900007252501",
        engine: "939A5000"
      };

      mockGovService.getVehicle.mockResolvedValue({
        vehicle: mockVehicle,
        telemetry: { found: true }
      });

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({ carNumber: "12345678" });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockVehicle);
    });
  });

  describe('Vehicle not found scenarios', () => {
    test('should return 404 when vehicle is not found', async () => {
      // Arrange
      const mockServiceResult = {
        vehicle: null,
        telemetry: {
          carNumber: "9999999",
          found: false,
          latencyMs: 200,
          timestamp: "2025-09-19T12:00:00.000Z"
        }
      };

      mockGovService.getVehicle.mockResolvedValue(mockServiceResult);
      req.params.carNumber = '9999999';

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        error: "Vehicle not found"
      });

      expect(mockLogger.info).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001',
        carNumber: '9999999',
        found: false,
        totalLatencyMs: expect.any(Number)
      }, 'gov-controller:vehicle:success');

      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('Error handling', () => {
    test('should call next() with AppError from service layer', async () => {
      // Arrange
      const serviceError = new AppError('UPSTREAM_ERROR', 503, 'GOV API request failed', {
        service: 'gov',
        reason: 'timeout'
      });

      mockGovService.getVehicle.mockRejectedValue(serviceError);

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(next).toHaveBeenCalledWith(serviceError);
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();

      expect(mockLogger.error).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001',
        carNumber: '1234567',
        error: 'GOV API request failed',
        code: 'UPSTREAM_ERROR',
        totalLatencyMs: expect.any(Number)
      }, 'gov-controller:vehicle:error');
    });

    test('should handle unexpected errors gracefully', async () => {
      // Arrange
      const unexpectedError = new Error('Unexpected controller error');
      mockGovService.getVehicle.mockRejectedValue(unexpectedError);

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(next).toHaveBeenCalledWith(unexpectedError);
      
      expect(mockLogger.error).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001',
        carNumber: '1234567',
        error: 'Unexpected controller error',
        code: undefined,
        totalLatencyMs: expect.any(Number)
      }, 'gov-controller:vehicle:error');
    });
  });

  describe('Request correlation and logging', () => {
    test('should use x-correlation-id header when provided', async () => {
      // Arrange
      req.headers['x-correlation-id'] = 'custom-correlation-123';
      
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567" },
        telemetry: { found: true }
      });

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(mockLogger.info).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'custom-correlation-123',
        carNumber: '1234567'
      }, 'gov-controller:vehicle:start');
    });

    test('should fallback to reqId when no correlation-id header', async () => {
      // Arrange
      delete req.headers['x-correlation-id'];
      
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567" },
        telemetry: { found: true }
      });

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(mockLogger.info).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'test-req-gov-001',
        carNumber: '1234567'
      }, 'gov-controller:vehicle:start');
    });

    test('should log comprehensive telemetry on success', async () => {
      // Arrange
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567", manufacturer: "TOYOTA" },
        telemetry: { found: true }
      });

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert - Check that telemetry includes latency measurement
      const successLogCall = mockLogger.info.mock.calls.find(call => 
        call[1] === 'gov-controller:vehicle:success'
      );
      
      expect(successLogCall[0]).toEqual({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001', 
        carNumber: '1234567',
        found: true,
        totalLatencyMs: expect.any(Number)
      });

      // Verify latency is reasonable (< 1000ms for mocked test)
      expect(successLogCall[0].totalLatencyMs).toBeLessThan(1000);
    });
  });

  describe('Input validation edge cases', () => {
    test('should handle missing carNumber parameter gracefully', async () => {
      // Arrange
      req.params = {}; // Missing carNumber

      const serviceError = new Error('carNumber is required');
      mockGovService.getVehicle.mockRejectedValue(serviceError);

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({ carNumber: undefined });
      expect(next).toHaveBeenCalledWith(serviceError);
      
      expect(mockLogger.error).toHaveBeenCalledWith({
        reqId: 'test-req-gov-001',
        correlationId: 'correlation-gov-001',
        carNumber: undefined,
        error: 'carNumber is required',
        code: undefined,
        totalLatencyMs: expect.any(Number)
      }, 'gov-controller:vehicle:error');
    });
  });

  describe('Architecture compliance', () => {
    test('should only orchestrate and never contain business logic', async () => {
      // This test verifies architectural compliance by ensuring
      // the controller only calls service and maps responses
      
      // Arrange
      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { test: 'data' },
        telemetry: { found: true }
      });

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert - Controller should:
      // 1. Extract params from request
      expect(mockGovService.getVehicle).toHaveBeenCalledWith({ 
        carNumber: req.params.carNumber 
      });
      
      // 2. Call exactly one service method
      expect(mockGovService.getVehicle).toHaveBeenCalledTimes(1);
      
      // 3. Map service result directly to HTTP response
      expect(res.json).toHaveBeenCalledWith({ test: 'data' });
      
      // 4. Not perform any data transformation or business logic
      // (verified by direct pass-through of service result)
    });

    test('should never expose internal service telemetry to client', async () => {
      // Arrange
      const internalTelemetry = {
        carNumber: "1234567",
        found: true,
        latencyMs: 150,
        timestamp: "2025-09-19T12:00:00.000Z",
        internalProcessingDetails: "sensitive info"
      };

      mockGovService.getVehicle.mockResolvedValue({
        vehicle: { licenseNumber: "1234567" },
        telemetry: internalTelemetry
      });

      // Act
      await GovController.getVehicle(req, res, next);

      // Assert - Only VehicleDTO should be exposed, never telemetry
      expect(res.json).toHaveBeenCalledWith({ licenseNumber: "1234567" });
      expect(res.json).not.toHaveBeenCalledWith(
        expect.objectContaining({ telemetry: expect.anything() })
      );
    });
  });
});
