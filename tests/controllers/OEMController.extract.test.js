// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This test file tests the OEM controller which is not part of the new architecture.
/**
 * OEM Controller - Extract Method Tests
 * Tests for OpenAI Manager integration and flag behavior
 * 
 * @jest-environment node
 */

// Mock dependencies
const mockLogger = {
  info: jest.fn(),
  debug: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

const mockOpenAIManager = {
  resolveOEM: jest.fn()
};

const mockAppError = jest.fn().mockImplementation((code, status, message, details) => {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
});
mockAppError.validationError = jest.fn((message, details) => mockAppError('VALIDATION_ERROR', 400, message, details));

// Mock dependencies before importing
jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

jest.mock('../../src/managers/OpenAIManager', () => ({
  resolveOEM: mockOpenAIManager.resolveOEM
}));

jest.mock('../../src/errors/AppError', () => ({
  AppError: mockAppError
}));

// Import after mocking
const OEMController = require('../../src/controllers/OEMController');

describe('OEMController.extract - OpenAI Manager Integration Tests', () => {
  let req, res, next;
  let originalEnv;

  beforeAll(() => {
    originalEnv = { ...process.env };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  beforeEach(() => {
    // Reset environment
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_USE_WEB_SEARCH = 'true';

    // Reset mocks
    jest.clearAllMocks();

    // Mock request/response
    req = {
      id: 'test-req-001',
      headers: {},
      body: {
        manufacturer: 'Honda',
        model: 'Civic',
        year: 2018,
        userQuery: 'brake pads'
      }
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    next = jest.fn();
  });

  describe('Successful OEM extraction', () => {
    test('should call OpenAI Manager with correct payload', async () => {
      const mockResult = {
        partNumber: '45022-S9A-000',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.85
      };

      mockOpenAIManager.resolveOEM.mockResolvedValue(mockResult);

      await OEMController.extract(req, res, next);

      // Verify OpenAI Manager called with correct payload
      expect(mockOpenAIManager.resolveOEM).toHaveBeenCalledWith({
        vehicle: {
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          engine: undefined,
          vin: undefined
        },
        userQuery: 'brake pads',
        locale: undefined,
        correlationId: 'test-req-001'
      });

      // Verify response
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockResult);
      expect(next).not.toHaveBeenCalled();
    });

    test('should handle VIN input with privacy protection', async () => {
      req.body.vin = 'JH4DC5380PS123456';
      req.headers['x-correlation-id'] = 'test-vin-001';

      const mockResult = {
        partNumber: 'VIN-123-PART',
        cleanSearch: 'Honda Civic 2018 brake pads OEM',
        translated: '',
        confidence: 0.92
      };

      mockOpenAIManager.resolveOEM.mockResolvedValue(mockResult);

      await OEMController.extract(req, res, next);

      // Verify VIN passed to manager but not logged
      const callArgs = mockOpenAIManager.resolveOEM.mock.calls[0][0];
      expect(callArgs.vehicle.vin).toBe('JH4DC5380PS123456');
      expect(callArgs.correlationId).toBe('test-vin-001');

      // Verify logger never received raw VIN
      const allLogCalls = mockLogger.info.mock.calls.flat();
      const loggedContent = allLogCalls.join(' ');
      expect(loggedContent).not.toContain('JH4DC5380PS123456');

      // Verify response does not contain VIN
      expect(res.json).toHaveBeenCalledWith(mockResult);
    });

    test('should detect Hebrew locale', async () => {
      req.body.manufacturer = 'הונדה'; // Honda in Hebrew
      req.body.userQuery = 'רפידי בלמים'; // Brake pads in Hebrew

      const mockResult = {
        partNumber: null,
        cleanSearch: 'הונדה Civic brake pads',
        translated: 'רפידי בלמים - brake pads',
        confidence: 0.65
      };

      mockOpenAIManager.resolveOEM.mockResolvedValue(mockResult);

      await OEMController.extract(req, res, next);

      // Verify Hebrew locale detected
      const callArgs = mockOpenAIManager.resolveOEM.mock.calls[0][0];
      expect(callArgs.locale).toBe('he-IL');
    });
  });

  describe('Flag behavior tests', () => {
    test('should respect OPENAI_ENABLED=false flag', async () => {
      process.env.OPENAI_ENABLED = 'false';

      // Manager should still be called - it handles the flag internally
      const mockResult = {
        partNumber: null,
        cleanSearch: 'Honda Civic 2018 OEM genuine',
        translated: '',
        confidence: 0.00
      };

      mockOpenAIManager.resolveOEM.mockResolvedValue(mockResult);

      await OEMController.extract(req, res, next);

      expect(mockOpenAIManager.resolveOEM).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockResult);
    });

    test('should log feature flags in telemetry', async () => {
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_USE_WEB_SEARCH = 'false';

      const mockResult = {
        partNumber: '45022-S9A-000',
        cleanSearch: 'Honda Civic brake pads',
        translated: '',
        confidence: 0.75
      };

      mockOpenAIManager.resolveOEM.mockResolvedValue(mockResult);

      await OEMController.extract(req, res, next);

      // Verify flags logged
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          flags: {
            openaiEnabled: true,
            useWebSearch: false
          }
        }),
        'oem-controller:extract:start'
      );
    });
  });

  describe('Validation and error handling', () => {
    test('should validate required fields', async () => {
      req.body.manufacturer = '';

      await OEMController.extract(req, res, next);

      expect(mockAppError).toHaveBeenCalledWith(
        'VALIDATION_ERROR', 
        400, 
        'manufacturer is required and cannot be empty'
      );
      expect(next).toHaveBeenCalled();
      expect(mockOpenAIManager.resolveOEM).not.toHaveBeenCalled();
    });

    test('should validate userQuery is not empty', async () => {
      req.body.userQuery = '   ';

      await OEMController.extract(req, res, next);

      expect(mockAppError).toHaveBeenCalledWith(
        'VALIDATION_ERROR',
        400,
        'userQuery is required and cannot be empty'
      );
      expect(next).toHaveBeenCalled();
    });

    test('should handle OpenAI Manager errors', async () => {
      const managerError = new Error('OpenAI API timeout');
      managerError.code = 'OPENAI_TIMEOUT';
      
      mockOpenAIManager.resolveOEM.mockRejectedValue(managerError);

      await OEMController.extract(req, res, next);

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'OpenAI API timeout',
          code: 'OPENAI_TIMEOUT'
        }),
        'oem-controller:extract:error'
      );

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'OEM extraction failed'
        })
      );
    });
  });

  describe('Response format validation', () => {
    test('should return consistent DTO structure', async () => {
      const mockResult = {
        partNumber: '12345-ABC-67',
        cleanSearch: 'Honda Civic brake pads OEM',
        translated: '',
        confidence: 0.88
      };

      mockOpenAIManager.resolveOEM.mockResolvedValue(mockResult);

      await OEMController.extract(req, res, next);

      expect(res.json).toHaveBeenCalledWith({
        partNumber: '12345-ABC-67',
        cleanSearch: 'Honda Civic brake pads OEM',
        translated: '',
        confidence: 0.88
      });

      // Verify DTO never contains VIN field
      const responseData = res.json.mock.calls[0][0];
      expect(responseData).not.toHaveProperty('vin');
      expect(responseData).not.toHaveProperty('vehicle');
    });
  });
});
