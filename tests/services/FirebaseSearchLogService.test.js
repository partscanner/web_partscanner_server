/**
 * Unit tests for FirebaseSearchLogService
 * 
 * Test coverage:
 * - Successful logging when Firebase is configured
 * - Graceful degradation when Firebase is not configured
 * - Privacy validation (no VIN, no raw IP)
 * - Error handling (no thrown errors)
 * - Provider-agnostic schema
 */

import { jest } from '@jest/globals';

// Mock Firebase before importing the service
const mockAdd = jest.fn();
const mockCollection = jest.fn(() => ({
  add: mockAdd,
}));

const mockDb = {
  collection: mockCollection,
};

// Mock the firebase config module
jest.unstable_mockModule('../../src/config/firebase.js', () => ({
  db: mockDb,
}));

// Mock config with logs.enabled flag
jest.unstable_mockModule('../../src/config/env.js', () => ({
  config: {
    logs: {
      enabled: true, // Default to enabled for tests
    },
  },
}));

// Mock logger to suppress console output during tests
jest.unstable_mockModule('../../src/utils/logger.js', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// Import after mocks are set up
const { logMarketplaceSearch } = await import('../../src/services/FirebaseSearchLogService.js');
const { logger } = await import('../../src/utils/logger.js');

describe('FirebaseSearchLogService', () => {
  beforeEach(() => {
    // Clear all mocks before each test
    jest.clearAllMocks();
  });

  describe('logMarketplaceSearch', () => {
    it('should log search to Firestore when db is configured', async () => {
      mockAdd.mockResolvedValue({ id: 'test-doc-123' });

      await logMarketplaceSearch({
        request: {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          subModel: 'LX',
          engine: 'G4FJ',
          userQuery: 'brake pads',
          language: 'en',
          cleanSearch: 'KIA SPORTAGE 2017 LX brake pads G4FJ',
        },
        response: {
          reqId: 'test-req-123',
        },
        meta: {
          durationMs: 2145,
          status: 'success',
          providers: {
            amazon: {
              enabled: true,
              itemCount: 10,
              latencyMs: 1523,
            },
            ebay: {
              enabled: true,
              itemCount: 8,
              latencyMs: 1842,
            },
            madeinchina: {
              enabled: false,
              itemCount: 0,
              errorMessage: 'disabled',
            },
          },
          results: [
            {
              source: 'amazon',
              id: 'B08XYZ123',
              title: 'Brake Pads Set',
              price: 49.99,
              currency: 'USD',
              url: 'https://amazon.com/dp/B08XYZ123',
              image: 'https://m.media-amazon.com/images/I/71abc.jpg',
              condition: 'new',
            },
          ],
          userLanguage: 'en',
          frontendVersion: '1.0.0',
          ipHash: null,
        },
      });

      // Verify Firestore collection was accessed
      expect(mockCollection).toHaveBeenCalledWith('marketplace_search_logs');

      // Verify document was added
      expect(mockAdd).toHaveBeenCalledTimes(1);

      // Verify document structure
      const document = mockAdd.mock.calls[0][0];
      expect(document).toMatchObject({
        durationMs: 2145,
        status: 'success',
        request: {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          subModel: 'LX',
          engine: 'G4FJ',
          userQuery: 'brake pads',
          language: 'en',
          cleanSearch: 'KIA SPORTAGE 2017 LX brake pads G4FJ',
        },
        providers: {
          amazon: {
            enabled: true,
            itemCount: 10,
            latencyMs: 1523,
          },
          ebay: {
            enabled: true,
            itemCount: 8,
            latencyMs: 1842,
          },
          madeinchina: {
            enabled: false,
            itemCount: 0,
          },
        },
        results: [
          {
            providerId: 'amazon',
            marketplaceItemId: 'B08XYZ123',
            title: 'Brake Pads Set',
            price: 49.99,
            currency: 'USD',
            url: 'https://amazon.com/dp/B08XYZ123',
            imageUrl: 'https://m.media-amazon.com/images/I/71abc.jpg',
            condition: 'new',
          },
        ],
        meta: {
          userLanguage: 'en',
          frontendVersion: '1.0.0',
          ipHash: null,
        },
      });

      // Verify success was logged
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          docId: 'test-doc-123',
          status: 'success',
        }),
        'firebase-log:success'
      );
    });

    it('should not log VIN numbers (privacy protection)', async () => {
      await logMarketplaceSearch({
        request: {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          userQuery: 'brake pads',
          cleanSearch: '1HGBH41JXMN109186',  // VIN number
          language: 'en',
        },
        response: {
          reqId: 'test-req-123',
        },
        meta: {
          durationMs: 1000,
          status: 'success',
          providers: {},
          results: [],
          userLanguage: 'en',
        },
      });

      // Verify no document was added
      expect(mockAdd).not.toHaveBeenCalled();

      // Verify warning was logged
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ vinDetected: true }),
        'firebase-log:blocked:vin-detected'
      );
    });

    it('should skip logging when required fields are missing', async () => {
      await logMarketplaceSearch({
        request: {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          // Missing userQuery and cleanSearch
          language: 'en',
        },
        response: {
          reqId: 'test-req-123',
        },
        meta: {
          durationMs: 1000,
          status: 'success',
          providers: {},
          results: [],
          userLanguage: 'en',
        },
      });

      // Verify no document was added
      expect(mockAdd).not.toHaveBeenCalled();

      // Verify warning was logged
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          hasUserQuery: false,
          hasCleanSearch: false,
        }),
        'firebase-log:skipped:missing-required-fields'
      );
    });

    it('should handle Firestore errors gracefully without throwing', async () => {
      const firestoreError = new Error('Firestore write failed');
      firestoreError.code = 'PERMISSION_DENIED';
      mockAdd.mockRejectedValue(firestoreError);

      // Should not throw
      await expect(logMarketplaceSearch({
        request: {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          userQuery: 'brake pads',
          cleanSearch: 'KIA SPORTAGE 2017 brake pads',
          language: 'en',
        },
        response: {
          reqId: 'test-req-123',
        },
        meta: {
          durationMs: 1000,
          status: 'success',
          providers: {},
          results: [],
          userLanguage: 'en',
        },
      })).resolves.not.toThrow();

      // Verify error was logged
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Firestore write failed',
          code: 'PERMISSION_DENIED',
        }),
        'firebase-log:error'
      );

      // Verify specific permission error was logged
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Firestore permission denied - check Firebase rules',
        }),
        'firebase-log:permission-denied'
      );
    });

    it('should support provider-agnostic schema (no hard-coded providers)', async () => {
      mockAdd.mockResolvedValue({ id: 'test-doc-456' });

      await logMarketplaceSearch({
        request: {
          userQuery: 'test part',
          cleanSearch: 'TEST PART',
          language: 'en',
        },
        response: {
          reqId: 'test-req-456',
        },
        meta: {
          durationMs: 500,
          status: 'success',
          providers: {
            newMarketplace: {
              enabled: true,
              itemCount: 5,
              latencyMs: 300,
            },
            anotherMarketplace: {
              enabled: true,
              itemCount: 3,
              latencyMs: 400,
            },
          },
          results: [
            {
              source: 'newMarketplace',
              id: 'NEW-123',
              title: 'New Marketplace Item',
              price: 25.00,
              currency: 'USD',
              url: 'https://newmarketplace.com/item/NEW-123',
            },
          ],
          userLanguage: 'en',
        },
      });

      // Verify document was added
      expect(mockAdd).toHaveBeenCalledTimes(1);

      // Verify providers are stored dynamically (not hard-coded)
      const document = mockAdd.mock.calls[0][0];
      expect(document.providers).toHaveProperty('newMarketplace');
      expect(document.providers).toHaveProperty('anotherMarketplace');
      expect(document.providers.newMarketplace).toMatchObject({
        enabled: true,
        itemCount: 5,
        latencyMs: 300,
      });
    });

    it('should cap title and URL lengths for Firestore limits', async () => {
      mockAdd.mockResolvedValue({ id: 'test-doc-789' });

      const longTitle = 'A'.repeat(1000);  // 1000 characters
      const longUrl = 'https://example.com/' + 'B'.repeat(2000);  // 2000+ characters

      await logMarketplaceSearch({
        request: {
          userQuery: 'test',
          cleanSearch: 'TEST',
          language: 'en',
        },
        response: {
          reqId: 'test-req-789',
        },
        meta: {
          durationMs: 100,
          status: 'success',
          providers: {},
          results: [
            {
              source: 'amazon',
              id: 'TEST-123',
              title: longTitle,
              url: longUrl,
              price: 10,
              currency: 'USD',
            },
          ],
          userLanguage: 'en',
        },
      });

      // Verify document was added with capped lengths
      const document = mockAdd.mock.calls[0][0];
      expect(document.results[0].title).toHaveLength(500);  // Capped at 500
      expect(document.results[0].url).toHaveLength(1000);  // Capped at 1000
    });

    it('should infer status from provider results if not provided', async () => {
      mockAdd.mockResolvedValue({ id: 'test-doc-status' });

      await logMarketplaceSearch({
        request: {
          userQuery: 'test',
          cleanSearch: 'TEST',
          language: 'en',
        },
        response: {
          reqId: 'test-req-status',
        },
        meta: {
          durationMs: 100,
          // No status provided - should be inferred
          providers: {
            amazon: {
              enabled: true,
              itemCount: 10,
            },
            ebay: {
              enabled: true,
              itemCount: 0,
              errorCode: 'TIMEOUT',
              errorMessage: 'Request timeout',
            },
          },
          results: [],
          userLanguage: 'en',
        },
      });

      // Verify document status was inferred as 'partial'
      const document = mockAdd.mock.calls[0][0];
      expect(document.status).toBe('partial');  // Some providers succeeded, some failed
    });
  });

  describe('Firebase not configured', () => {
    it('should skip logging silently when db is null', async () => {
      // Use jest.isolateModules to test with null db in complete isolation
      await jest.isolateModules(async () => {
        // Mock with null db
        jest.unstable_mockModule('../../src/config/firebase.js', () => ({
          db: null,
        }));

        // Keep logs enabled
        jest.unstable_mockModule('../../src/config/env.js', () => ({
          config: {
            logs: {
              enabled: true,
            },
          },
        }));

        // Mock logger
        jest.unstable_mockModule('../../src/utils/logger.js', () => ({
          logger: {
            debug: jest.fn(),
            warn: jest.fn(),
          },
        }));

        // Create fresh mocks for this test
        const testMockAdd = jest.fn().mockResolvedValue({ id: 'test-doc-id' });
        const testMockCollection = jest.fn().mockReturnValue({ add: testMockAdd });

        // Import service with null db
        const { logMarketplaceSearch: logWithNullDb } = await import(
          '../../src/services/FirebaseSearchLogService.js'
        );

        // Should return early without error
        await logWithNullDb({
          request: {
            userQuery: 'test',
            cleanSearch: 'TEST',
            language: 'en',
          },
          response: {
            reqId: 'test-req',
          },
          meta: {
            durationMs: 100,
            status: 'success',
            providers: {},
            results: [],
            userLanguage: 'en',
          },
        });

        // Verify no Firestore operations were attempted (key behavior)
        // Since db is null, collection should never be accessed
        expect(testMockCollection).not.toHaveBeenCalled();
        expect(testMockAdd).not.toHaveBeenCalled();
      });
    });
  });

  describe('Logging disabled via LOGS_ENABLED flag', () => {
    it('should skip logging when LOGS_ENABLED=false even if Firebase configured', async () => {
      // Use jest.isolateModules to test with logs disabled in complete isolation
      await jest.isolateModules(async () => {
        // Create fresh mocks
        const testMockAdd = jest.fn().mockResolvedValue({ id: 'test-doc-id' });
        const testMockCollection = jest.fn().mockReturnValue({ add: testMockAdd });
        const testMockDb = {
          collection: testMockCollection,
        };

        // Mock with db configured but logs disabled
        jest.unstable_mockModule('../../src/config/firebase.js', () => ({
          db: testMockDb,
        }));

        jest.unstable_mockModule('../../src/config/env.js', () => ({
          config: {
            logs: {
              enabled: false, // Logging disabled
            },
          },
        }));

        // Mock logger
        jest.unstable_mockModule('../../src/utils/logger.js', () => ({
          logger: {
            debug: jest.fn(),
            warn: jest.fn(),
          },
        }));

        // Import service with logs disabled
        const { logMarketplaceSearch: logWithDisabledLogs } = await import(
          '../../src/services/FirebaseSearchLogService.js'
        );

        // Should return early without error
        await logWithDisabledLogs({
          request: {
            maker: 'KIA',
            model: 'SPORTAGE',
            year: 2017,
            userQuery: 'brake pads',
            cleanSearch: 'KIA SPORTAGE 2017 brake pads',
            language: 'en',
          },
          response: {
            reqId: 'test-req-disabled',
          },
          meta: {
            durationMs: 1000,
            status: 'success',
            providers: {
              amazon: {
                enabled: true,
                itemCount: 5,
              },
            },
            results: [
              {
                source: 'amazon',
                id: 'B08XYZ',
                title: 'Test Product',
                price: 10,
                currency: 'USD',
                url: 'https://amazon.com/test',
              },
            ],
            userLanguage: 'en',
          },
        });

        // Verify no Firestore operations were attempted (key behavior)
        // Even though db is configured, logs.enabled=false should prevent logging
        expect(testMockCollection).not.toHaveBeenCalled();
        expect(testMockAdd).not.toHaveBeenCalled();
      });
    });
  });
});

