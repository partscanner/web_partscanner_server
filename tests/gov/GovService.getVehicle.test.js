/**
 * GOV Service Test Suite  
 * 
 * Purpose: Business logic and DTO mapping correctness using mocked client
 * Scope: services/GovService.js - getVehicle method
 */

const { AppError } = require('../../src/errors/AppError');

// Mock the client module
const mockGovClient = {
  searchVehicle: jest.fn()
};

jest.mock('../../src/clients/gov.client', () => mockGovClient);

// Mock logger
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  error: jest.fn()
};

jest.mock('../../src/utils/logger', () => ({
  logger: mockLogger
}));

const GovService = require('../../src/services/GovService');

describe('GovService.getVehicle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Valid vehicle lookups', () => {
    test('should return valid VehicleDTO for Toyota with correct manufacturer/model mapping', async () => {
      // Arrange
      const validResponse = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "1234567",
              tozeret_cd: "12",
              tozeret_nm: "TOYOTA",
              shem_tozeret: "TOYOTA",
              kinuy_mishari: "COROLLA",
              shnat_yitzur: "2016",
              tzeva_rechev: "לבן",
              misgeret: "JTDBU4EE9B9123456",
              degem_manoa: "2ZR-FE"
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(validResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "1234567" });

      // Assert
      expect(result).toHaveProperty('vehicle');
      expect(result).toHaveProperty('telemetry');
      
      expect(result.vehicle).toEqual({
        licenseNumber: "1234567",
        manufacturer: "TOYOTA", // Now uses tozeret_nm
        model: "COROLLA", // kinuy_mishari without manufacturer prefix
        year: 2016,
        color: "לבן",
        vin: "JTDBU4EE9B9123456",
        engine: "2ZR-FE"
      });

      expect(result.telemetry).toEqual(expect.objectContaining({
        carNumber: "1234567",
        found: true,
        latencyMs: expect.any(Number),
        timestamp: expect.any(String)
      }));

      expect(mockGovClient.searchVehicle).toHaveBeenCalledWith("1234567");
    });

    test('should return valid VehicleDTO for Kia Sportage with correct manufacturer/model separation', async () => {
      // Arrange
      const validResponse = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "13086401",
              tozeret_cd: "41",
              tozeret_nm: "KIA",
              shem_tozeret: "KIA",
              kinuy_mishari: "KIA SPORTAGE",
              shnat_yitzur: "2017",
              tzeva_rechev: "שחור",
              misgeret: "U5YPK816HHL205061",
              degem_manoa: "G4FJ"
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(validResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "13086401" });

      // Assert
      expect(result.vehicle).toEqual({
        licenseNumber: "13086401",
        manufacturer: "KIA", // From tozeret_nm
        model: "SPORTAGE", // From kinuy_mishari with KIA prefix removed
        year: 2017,
        color: "שחור",
        vin: "U5YPK816HHL205061",
        engine: "G4FJ"
      });

      expect(mockGovClient.searchVehicle).toHaveBeenCalledWith("13086401");
    });

    test('should return valid VehicleDTO for 8-digit license number', async () => {
      // Arrange
      const validResponse = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "12345678",
              tozeret_cd: "74",
              tozeret_nm: "ALFA ROMEO",
              shem_tozeret: "ALFA ROMEO",
              kinuy_mishari: "ALFA ROMEO 159",
              shnat_yitzur: "2009",
              tzeva_rechev: "שחור",
              misgeret: "ZAR93900007252501",
              degem_manoa: "939A5000"
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(validResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "12345678" });

      // Assert
      expect(result.vehicle).toEqual({
        licenseNumber: "12345678",
        manufacturer: "ALFA ROMEO", // From tozeret_nm
        model: "159", // From kinuy_mishari with ALFA ROMEO prefix removed
        year: 2009,
        color: "שחור",
        vin: "ZAR93900007252501",
        engine: "939A5000"
      });

      expect(result.telemetry.found).toBe(true);
    });

    test('should handle missing optional fields gracefully', async () => {
      // Arrange - Response with minimal data
      const minimalResponse = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "7777777",
              kinuy_mishari: "UNKNOWN VEHICLE",
              shnat_yitzur: "2020"
              // Missing: tozeret_cd, tzeva_rechev, misgeret, degem_manoa
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(minimalResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "7777777" });

      // Assert
      expect(result.vehicle).toEqual({
        licenseNumber: "7777777",
        manufacturer: null, // No tozeret_nm provided
        model: "UNKNOWN VEHICLE", // From kinuy_mishari
        year: 2020,
        color: null,
        vin: null,
        engine: null
      });
    });
  });

  describe('Vehicle not found scenarios', () => {
    test('should return null vehicle when no records found', async () => {
      // Arrange
      const notFoundResponse = {
        success: true,
        result: {
          records: []
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(notFoundResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "9999999" });

      // Assert
      expect(result.vehicle).toBeNull();
      expect(result.telemetry).toEqual(expect.objectContaining({
        carNumber: "9999999",
        found: false,
        latencyMs: expect.any(Number),
        timestamp: expect.any(String)
      }));

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          carNumber: "9999999",
          found: false
        }),
        'gov-service:getVehicle:success'
      );
    });

    test('should return null vehicle when API returns success=false', async () => {
      // Arrange
      const failureResponse = {
        success: false,
        result: {
          records: []
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(failureResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "8888888" });

      // Assert
      expect(result.vehicle).toBeNull();
      expect(result.telemetry.found).toBe(false);
    });
  });

  describe('Error handling', () => {
    test('should re-throw AppError from client', async () => {
      // Arrange
      const clientError = new AppError('UPSTREAM_ERROR', 503, 'GOV API request failed', {
        service: 'gov',
        reason: 'network_error'
      });

      mockGovClient.searchVehicle.mockRejectedValue(clientError);

      // Act & Assert
      await expect(GovService.getVehicle({ carNumber: "1111111" }))
        .rejects.toMatchObject({
          status: 503,
          code: 'UPSTREAM_ERROR',
          message: 'GOV API request failed'
        });

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          carNumber: "1111111",
          error: 'GOV API request failed',
          code: 'UPSTREAM_ERROR'
        }),
        'gov-service:getVehicle:error'
      );
    });

    test('should handle unexpected errors and wrap in AppError', async () => {
      // Arrange
      const unexpectedError = new Error('Unexpected network failure');

      mockGovClient.searchVehicle.mockRejectedValue(unexpectedError);

      // Act & Assert
      await expect(GovService.getVehicle({ carNumber: "2222222" }))
        .rejects.toMatchObject({
          status: 500,
          code: 'UPSTREAM_ERROR',
          message: 'Vehicle lookup failed'
        });
    });
  });

  describe('DTO mapping edge cases', () => {
    test('should handle non-numeric year gracefully', async () => {
      // Arrange
      const invalidYearResponse = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "5555555",
              kinuy_mishari: "TEST VEHICLE",
              shnat_yitzur: "UNKNOWN" // Non-numeric year
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(invalidYearResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "5555555" });

      // Assert
      expect(result.vehicle.year).toBeNull(); // Should handle NaN gracefully
    });

    test('should use tozeret_nm for manufacturer and kinuy_mishari for model', async () => {
      // Arrange
      const preferenceTestResponse = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "6666666",
              tozeret_cd: "99",
              tozeret_nm: "HYUNDAI",
              kinuy_mishari: "HYUNDAI TUCSON",
              shnat_yitzur: "2021"
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(preferenceTestResponse);

      // Act
      const result = await GovService.getVehicle({ carNumber: "6666666" });

      // Assert
      expect(result.vehicle.manufacturer).toBe("HYUNDAI"); // From tozeret_nm
      expect(result.vehicle.model).toBe("TUCSON"); // From kinuy_mishari with prefix removed
    });
  });

  describe('Logging and telemetry', () => {
    test('should log detailed information during processing', async () => {
      // Arrange
      const response = {
        success: true,
        result: {
          records: [
            {
              mispar_rechev: "3333333",
              tozeret_nm: "LOG TEST",
              kinuy_mishari: "LOG TEST VEHICLE",
              shnat_yitzur: "2019"
            }
          ]
        }
      };

      mockGovClient.searchVehicle.mockResolvedValue(response);

      // Act
      await GovService.getVehicle({ carNumber: "3333333" });

      // Assert
      expect(mockLogger.debug).toHaveBeenCalledWith(
        { carNumber: "3333333" },
        'gov-service:getVehicle:start'
      );

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          carNumber: "3333333",
          manufacturer: "LOG TEST",
          model: "VEHICLE",
          year: 2019,
          hasEngine: false,
          vinMasked: null
        }),
        'gov-service:vehicleDTO-mapped'
      );

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          carNumber: "3333333",
          found: true
        }),
        'gov-service:getVehicle:success'
      );
    });
  });
});
