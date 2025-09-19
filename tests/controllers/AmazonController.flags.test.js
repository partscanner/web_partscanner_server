/**
 * Amazon Controller - Flag Behavior Tests
 * Tests for OpenAI Manager integration and vetting flags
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

const mockAmazonService = {
  search: jest.fn()
};

const mockOpenAIManager = {
  vetListings: jest.fn()
};

// Mock dependencies before importing
jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

jest.mock('../../src/services/AmazonService', () => mockAmazonService);

jest.mock('../../src/managers/OpenAIManager', () => ({
  vetListings: mockOpenAIManager.vetListings
}));

jest.mock('../../src/utils/price', () => ({
  parsePrice: jest.fn(() => ({ priceValue: 89.99, currency: 'USD', priceDisplay: '$89.99' })),
  parseRating: jest.fn(() => 4.5),
  normalizeCondition: jest.fn(() => 'new')
}));

// Import after mocking
const AmazonController = require('../../src/controllers/AmazonController');

describe('AmazonController - OpenAI Vetting Flag Behavior', () => {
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
    process.env.OPENAI_VETTING_ENABLED = 'true';

    // Reset mocks
    jest.clearAllMocks();

    // Mock successful service response
    mockAmazonService.search.mockResolvedValue({
      items: [
        {
          title: 'Honda Civic brake pads OEM',
          price: '$89.99',
          link: 'https://example.com/item1'
        },
        {
          title: 'Universal brake pads',
          price: '$35.99',
          link: 'https://example.com/item2'
        }
      ],
      telemetry: {
        latencyMs: 250,
        timestamp: Date.now()
      }
    });

    // Mock request with vehicle context
    req = {
      id: 'test-req-flags-001',
      headers: { 'x-correlation-id': 'correlation-001' },
      query: {
        searchClean: 'Honda Civic brake pads',
        oemNumbers: ['45022-S9A-000'],
        country: 'US',
        page: 1,
        make: 'Honda',
        model: 'Civic',
        year: 2018
      }
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    next = jest.fn();
  });

  describe('Flag OFF behavior', () => {
    test('should NOT call OpenAI Manager when OPENAI_ENABLED=false', async () => {
      process.env.OPENAI_ENABLED = 'false';

      await AmazonController.search(req, res, next);

      // Verify OpenAI Manager NOT called
      expect(mockOpenAIManager.vetListings).not.toHaveBeenCalled();

      // Verify service was still called
      expect(mockAmazonService.search).toHaveBeenCalled();

      // Verify response has null vetting fields
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            isMatch: null,
            confidence: null,
            matchedOEM: null
          })
        ])
      );
    });

    test('should NOT call OpenAI Manager when OPENAI_VETTING_ENABLED=false', async () => {
      process.env.OPENAI_VETTING_ENABLED = 'false';

      await AmazonController.search(req, res, next);

      // Verify OpenAI Manager NOT called
      expect(mockOpenAIManager.vetListings).not.toHaveBeenCalled();

      // Verify vetting fields are null
      const responseData = res.json.mock.calls[0][0];
      responseData.forEach(item => {
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
      });
    });

    test('should NOT call OpenAI Manager when no vehicle context provided', async () => {
      // Remove vehicle fields
      delete req.query.make;
      delete req.query.model;
      delete req.query.year;

      await AmazonController.search(req, res, next);

      // Verify OpenAI Manager NOT called (no vehicle context)
      expect(mockOpenAIManager.vetListings).not.toHaveBeenCalled();

      // Verify flags logged correctly
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          hasVehicle: false,
          flags: expect.objectContaining({
            shouldVet: false
          })
        }),
        'amazon-controller:search:start'
      );
    });
  });

  describe('Flag ON behavior', () => {
    test('should call OpenAI Manager with correct payload when flags are ON', async () => {
      const mockVettingResult = {
        items: [
          {
            title: 'Honda Civic brake pads OEM',
            price: '$89.99',
            link: 'https://example.com/item1',
            source: 'amazon',
            isMatch: true,
            confidence: 0.92,
            matchedOEM: '45022-S9A-000'
          },
          {
            title: 'Universal brake pads',
            price: '$35.99',
            link: 'https://example.com/item2',
            source: 'amazon',
            isMatch: false,
            confidence: 0.25,
            matchedOEM: null
          }
        ],
        telemetry: {
          reviewed: 2,
          matches: 1,
          avgConfidence: 0.585
        }
      };

      mockOpenAIManager.vetListings.mockResolvedValue(mockVettingResult);

      await AmazonController.search(req, res, next);

      // Verify OpenAI Manager called with correct payload
      expect(mockOpenAIManager.vetListings).toHaveBeenCalledWith({
        vehicle: {
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          engine: undefined,
          vin: undefined
        },
        searchClean: 'Honda Civic brake pads',
        oemNumbers: ['45022-S9A-000'],
        itemsByProvider: {
          amazon: expect.arrayContaining([
            expect.objectContaining({
              title: 'Honda Civic brake pads OEM'
            })
          ])
        },
        correlationId: 'correlation-001'
      });

      // Verify response includes vetting results
      expect(res.json).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            isMatch: true,
            confidence: 0.92,
            matchedOEM: '45022-S9A-000'
          }),
          expect.objectContaining({
            isMatch: false,
            confidence: 0.25,
            matchedOEM: null
          })
        ])
      );
    });

    test('should handle vetting errors gracefully', async () => {
      const vettingError = new Error('AI processing failed');
      vettingError.code = 'AI_SCHEMA_MISMATCH';

      mockOpenAIManager.vetListings.mockRejectedValue(vettingError);

      await AmazonController.search(req, res, next);

      // Verify error logged
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          vettingError: 'AI processing failed',
          code: 'AI_SCHEMA_MISMATCH'
        }),
        'amazon-controller:search:vetting-failed'
      );

      // Verify graceful degradation with null vetting fields
      expect(res.status).toHaveBeenCalledWith(200);
      const responseData = res.json.mock.calls[0][0];
      responseData.forEach(item => {
        expect(item.isMatch).toBeNull();
        expect(item.confidence).toBeNull();
        expect(item.matchedOEM).toBeNull();
      });
    });
  });

  describe('VIN privacy protection', () => {
    test('should process VIN but never expose in response', async () => {
      req.query.vin = 'JH4DC5380PS123456';

      const mockVettingResult = {
        items: [
          {
            title: 'Honda Civic brake pads [VIN_REDACTED]', // OpenAI Manager guardrails redact VIN
            isMatch: false, // Guardrails force this to false due to VIN exposure in original
            confidence: 0.00,
            matchedOEM: null
          }
        ],
        telemetry: { reviewed: 1, matches: 0, avgConfidence: 0.00 }
      };

      mockOpenAIManager.vetListings.mockResolvedValue(mockVettingResult);

      await AmazonController.search(req, res, next);

      // Verify VIN passed to vetting payload
      const vettingCall = mockOpenAIManager.vetListings.mock.calls[0][0];
      expect(vettingCall.vehicle.vin).toBe('JH4DC5380PS123456');

      // Verify VIN presence logged but not value
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          vehicleContext: expect.objectContaining({
            hasVin: true
          })
        }),
        'amazon-controller:search:start'
      );

      // Verify raw VIN never logged
      const allLogCalls = [...mockLogger.info.mock.calls, ...mockLogger.debug.mock.calls].flat();
      const loggedContent = allLogCalls.join(' ');
      expect(loggedContent).not.toContain('JH4DC5380PS123456');

      // Verify response does not contain raw VIN but contains redacted version
      const responseData = res.json.mock.calls[0][0];
      const responseString = JSON.stringify(responseData);
      expect(responseString).not.toContain('JH4DC5380PS123456');
      expect(responseString).toContain('[VIN_REDACTED]');
    });
  });

  describe('Telemetry and logging', () => {
    test('should log comprehensive telemetry with flags', async () => {
      mockOpenAIManager.vetListings.mockResolvedValue({
        items: [{ isMatch: true, confidence: 0.85 }],
        telemetry: { reviewed: 1, matches: 1, avgConfidence: 0.85 }
      });

      await AmazonController.search(req, res, next);

      // Verify start logging includes flags
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          flags: {
            openaiEnabled: true,
            vettingEnabled: true,
            shouldVet: true
          }
        }),
        'amazon-controller:search:start'
      );

      // Verify success logging includes vetting usage
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          vettingUsed: true
        }),
        'amazon-controller:search:success'
      );
    });
  });
});
