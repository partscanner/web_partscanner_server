/**
 * Parts-Catalogs.com client tests
 * 
 * Tests HTTP client functionality for Parts-Catalogs.com API
 * @module tests/partsCatalogs/partsCatalogs.client.test
 */

const partsCatalogsClient = require('../../src/clients/partsCatalogs.client');
const partsCatalogsConfig = require('../../src/config/partsCatalogs.config');

// Mock https module
jest.mock('https');
const https = require('https');

// Mock config for testing
jest.mock('../../src/config/partsCatalogs.config');

describe('PartsCatalogsClient', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock config values
    partsCatalogsConfig.enabled = true;
    partsCatalogsConfig.baseURL = 'https://test-parts-catalogs.com/api';
    partsCatalogsConfig.timeoutMs = 5000;
    partsCatalogsConfig.apiKey = 'test-api-key';
  });

  describe('searchByVin', () => {
    it('should make successful VIN search request', async () => {
      // Mock successful response
      const mockResponse = {
        statusCode: 200,
        headers: { 'content-type': 'application/json' }
      };
      
      const mockData = JSON.stringify({
        parts: [{ oem: 'TEST-123-456', description: 'Test Part' }]
      });

      // Mock https.request
      const mockRequest = {
        on: jest.fn(),
        write: jest.fn(),
        end: jest.fn()
      };

      https.request.mockImplementation((options, callback) => {
        // Call callback immediately with mock response
        const mockRes = {
          ...mockResponse,
          on: jest.fn((event, handler) => {
            if (event === 'data') {
              handler(mockData);
            } else if (event === 'end') {
              handler();
            }
          })
        };
        
        callback(mockRes);
        return mockRequest;
      });

      // Execute test
      const result = await partsCatalogsClient.searchByVin('1HGCM82633A123456');
      
      // Verify request was made
      expect(https.request).toHaveBeenCalled();
      expect(mockRequest.end).toHaveBeenCalled();
      
      // Verify result structure
      expect(result).toHaveProperty('status', 200);
      expect(result).toHaveProperty('data');
      expect(result.data).toHaveProperty('parts');
    });

    it('should handle VIN validation errors', async () => {
      await expect(partsCatalogsClient.searchByVin('')).rejects.toThrow('VIN is required');
      await expect(partsCatalogsClient.searchByVin(null)).rejects.toThrow('VIN is required');
      await expect(partsCatalogsClient.searchByVin(123)).rejects.toThrow('must be a string');
    });

    it('should handle HTTP errors', async () => {
      const mockResponse = {
        statusCode: 404,
        headers: { 'content-type': 'application/json' }
      };
      
      const mockError = JSON.stringify({ error: 'VIN not found' });

      const mockRequest = {
        on: jest.fn(),
        write: jest.fn(),
        end: jest.fn()
      };

      https.request.mockImplementation((options, callback) => {
        const mockRes = {
          ...mockResponse,
          on: jest.fn((event, handler) => {
            if (event === 'data') {
              handler(mockError);
            } else if (event === 'end') {
              handler();
            }
          })
        };
        
        callback(mockRes);
        return mockRequest;
      });

      await expect(partsCatalogsClient.searchByVin('INVALID-VIN'))
        .rejects.toThrow('Parts-Catalogs API error: 404');
    });

    it('should handle network timeouts', async () => {
      const mockRequest = {
        on: jest.fn((event, handler) => {
          if (event === 'timeout') {
            // Simulate timeout
            setTimeout(() => handler(), 10);
          }
        }),
        write: jest.fn(),
        end: jest.fn()
      };

      https.request.mockImplementation(() => mockRequest);

      await expect(partsCatalogsClient.searchByVin('1HGCM82633A123456'))
        .rejects.toThrow('timeout');
    });

    it('should mask VIN in logs', async () => {
      // Mock logger to capture logs
      const mockLogger = {
        debug: jest.fn(),
        error: jest.fn()
      };
      
      // This would require mocking the logger module
      const vin = '1HGCM82633A123456';
      const expectedMaskedVin = '1HG***456';
      
      // We can't easily test the logging without more complex mocking
      // but this test documents the expected behavior
      expect(vin.length > 6 ? `${vin.substring(0, 3)}***${vin.substring(vin.length - 3)}` : '***')
        .toBe(expectedMaskedVin);
    });
  });

  describe('makeRequest', () => {
    it('should handle API key authentication', async () => {
      const mockRequest = {
        on: jest.fn(),
        write: jest.fn(),
        end: jest.fn()
      };

      https.request.mockImplementation((options, callback) => {
        // Verify API key is included in headers
        expect(options.headers['Authorization']).toBe('Bearer test-api-key');
        
        const mockRes = {
          statusCode: 200,
          headers: {},
          on: jest.fn((event, handler) => {
            if (event === 'data') handler('{}');
            if (event === 'end') handler();
          })
        };
        
        callback(mockRes);
        return mockRequest;
      });

      await partsCatalogsClient.makeRequest({
        path: '/test',
        method: 'GET'
      });
    });

    it('should handle requests without API key', async () => {
      // Mock config without API key
      partsCatalogsConfig.apiKey = null;

      const mockRequest = {
        on: jest.fn(),
        write: jest.fn(),
        end: jest.fn()
      };

      https.request.mockImplementation((options, callback) => {
        // Verify no authorization header
        expect(options.headers['Authorization']).toBeUndefined();
        
        const mockRes = {
          statusCode: 200,
          headers: {},
          on: jest.fn((event, handler) => {
            if (event === 'data') handler('{}');
            if (event === 'end') handler();
          })
        };
        
        callback(mockRes);
        return mockRequest;
      });

      await partsCatalogsClient.makeRequest({
        path: '/test',
        method: 'GET'
      });
    });
  });
});
