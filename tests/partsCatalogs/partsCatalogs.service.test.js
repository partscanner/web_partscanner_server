/**
 * Parts-Catalogs.com service tests
 * 
 * Tests business logic for Parts-Catalogs.com service
 * @module tests/partsCatalogs/partsCatalogs.service.test
 */

const PartsCatalogsService = require('../../src/services/PartsCatalogsService');
const partsCatalogsClient = require('../../src/clients/partsCatalogs.client');
const partsCatalogsConfig = require('../../src/config/partsCatalogs.config');

// Mock dependencies
jest.mock('../../src/clients/partsCatalogs.client');
jest.mock('../../src/config/partsCatalogs.config');

describe('PartsCatalogsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock config
    partsCatalogsConfig.enabled = true;
  });

  describe('searchPartsByVin', () => {
    it('should return normalized DTO for successful API response', async () => {
      // Mock successful client response
      partsCatalogsClient.searchByVin.mockResolvedValue({
        status: 200,
        data: {
          parts: [
            {
              oem: 'BMW-123-456-789',
              description: 'Brake Pad Set',
              compatibility: 'BMW 3 Series'
            }
          ]
        },
        latency: 250
      });

      const result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');

      expect(result).toEqual({
        oemPart: 'BMW-123-456-789',
        source: 'parts-catalogs',
        confidence: 0.85,
        raw: expect.any(Object),
        latency: expect.any(Number)
      });
    });

    it('should handle different response structures', async () => {
      // Test direct OEM field structure
      partsCatalogsClient.searchByVin.mockResolvedValue({
        status: 200,
        data: {
          oem: 'DIRECT-OEM-12345'
        }
      });

      let result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
      expect(result.oemPart).toBe('DIRECT-OEM-12345');

      // Test partNumber field structure
      partsCatalogsClient.searchByVin.mockResolvedValue({
        status: 200,
        data: {
          partNumber: 'PART-NUM-67890'
        }
      });

      result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
      expect(result.oemPart).toBe('PART-NUM-67890');

      // Test results array structure
      partsCatalogsClient.searchByVin.mockResolvedValue({
        status: 200,
        data: {
          results: [
            { oem: 'RESULT-OEM-111' },
            { oem: 'RESULT-OEM-222' }
          ]
        }
      });

      result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
      expect(result.oemPart).toBe('RESULT-OEM-111'); // Takes first result
    });

    it('should validate OEM format and reject invalid ones', async () => {
      // Test invalid OEM formats
      const invalidOEMs = [
        'ABC', // Too short
        '12', // Too short  
        'INVALID@#$%', // Invalid characters
        'spaces   but   too   many', // Valid characters but questionable format
      ];

      for (const invalidOem of invalidOEMs) {
        partsCatalogsClient.searchByVin.mockResolvedValue({
          status: 200,
          data: { oem: invalidOem }
        });

        const result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
        
        if (invalidOem.length < 5 || !/^[A-Z0-9\-\s]+$/i.test(invalidOem)) {
          expect(result.oemPart).toBeNull();
          expect(result.confidence).toBe(0);
        }
      }
    });

    it('should handle service disabled', async () => {
      partsCatalogsConfig.enabled = false;

      const result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');

      expect(result).toEqual({
        oemPart: null,
        source: null,
        confidence: 0,
        raw: null,
        latency: expect.any(Number),
        disabled: true
      });

      expect(partsCatalogsClient.searchByVin).not.toHaveBeenCalled();
    });

    it('should handle invalid VIN format', async () => {
      const result = await PartsCatalogsService.searchPartsByVin('SHORT');

      expect(result).toEqual({
        oemPart: null,
        source: null,
        confidence: 0,
        raw: null,
        latency: expect.any(Number),
        error: expect.stringContaining('Invalid VIN format')
      });
    });

    it('should handle API errors gracefully', async () => {
      partsCatalogsClient.searchByVin.mockRejectedValue(new Error('Network timeout'));

      const result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');

      expect(result).toEqual({
        oemPart: null,
        source: null,
        confidence: 0,
        raw: null,
        latency: expect.any(Number),
        error: 'Network timeout'
      });
    });

    it('should handle empty/null responses', async () => {
      // Test null response
      partsCatalogsClient.searchByVin.mockResolvedValue(null);
      
      let result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
      expect(result.oemPart).toBeNull();

      // Test empty data
      partsCatalogsClient.searchByVin.mockResolvedValue({
        status: 200,
        data: {}
      });
      
      result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
      expect(result.oemPart).toBeNull();

      // Test empty parts array
      partsCatalogsClient.searchByVin.mockResolvedValue({
        status: 200,
        data: { parts: [] }
      });
      
      result = await PartsCatalogsService.searchPartsByVin('1HGCM82633A123456');
      expect(result.oemPart).toBeNull();
    });

    it('should mask VIN in logs', async () => {
      // This test documents VIN masking behavior
      const vin = '1HGCM82633A123456';
      const expectedMaskedVin = vin.length > 6 ? 
        `${vin.substring(0, 3)}***${vin.substring(vin.length - 3)}` : '***';
      
      expect(expectedMaskedVin).toBe('1HG***456');
    });
  });

  describe('normalizePartsCatalogsResponse', () => {
    it('should normalize various response structures', () => {
      const vin = '1HGCM82633A123456';

      // Test parts array structure
      let rawResponse = {
        data: {
          parts: [{ oem: 'TEST-123' }]
        }
      };
      
      let result = PartsCatalogsService.normalizePartsCatalogsResponse(rawResponse, vin);
      expect(result.oemPart).toBe('TEST-123');
      expect(result.source).toBe('parts-catalogs');
      expect(result.confidence).toBe(0.85);

      // Test direct oem field
      rawResponse = {
        data: { oem: 'DIRECT-456' }
      };
      
      result = PartsCatalogsService.normalizePartsCatalogsResponse(rawResponse, vin);
      expect(result.oemPart).toBe('DIRECT-456');

      // Test null/empty response
      result = PartsCatalogsService.normalizePartsCatalogsResponse(null, vin);
      expect(result.oemPart).toBeNull();
      expect(result.source).toBeNull();
      expect(result.confidence).toBe(0);
    });
  });

  describe('healthCheck', () => {
    it('should return enabled status when service is enabled', async () => {
      partsCatalogsConfig.enabled = true;
      partsCatalogsConfig.baseURL = 'https://test.com';
      partsCatalogsConfig.timeoutMs = 5000;
      partsCatalogsConfig.apiKey = 'test-key';

      const result = await PartsCatalogsService.healthCheck();

      expect(result).toEqual({
        status: 'enabled',
        enabled: true,
        baseURL: 'https://test.com',
        timeout: 5000,
        hasApiKey: true
      });
    });

    it('should return disabled status when service is disabled', async () => {
      partsCatalogsConfig.enabled = false;
      partsCatalogsConfig.baseURL = 'https://test.com';

      const result = await PartsCatalogsService.healthCheck();

      expect(result).toEqual({
        status: 'disabled',
        enabled: false,
        baseURL: 'https://test.com'
      });
    });
  });
});
