/**
 * Integration Tests - MarketplacesController
 * 
 * Phase 09: Testing & Validation (No Network Calls)
 * 
 * Scope:
 * - End-to-end controller flow with mocked dependencies
 * - Language detection and translation path
 * - Dictionary fallback vs GoogleTranslatorService
 * - Telemetry contract validation
 * - Error scenarios (503, 400)
 * - Response structure (backward compatibility)
 * 
 * Mocked:
 * - GoogleTranslatorService (mock provider)
 * - Marketplace services (Amazon, eBay, MadeInChina)
 * - MarketplacesManager (aggregation)
 * 
 * Reference: tools/BackendArchitecture.md
 * 
 * @module tests/controllers/marketplaces.controller.int
 */

import request from 'supertest';
import express from 'express';
import { jest } from '@jest/globals';

// Controller under test
import * as MarketplacesController from '../../src/controllers/MarketplacesController.js';

// Dependencies to mock
import * as GoogleTranslatorService from '../../src/services/GoogleTranslatorService.js';
import * as MarketplacesManager from '../../src/managers/MarketplacesManager.js';

// Middleware
import { validateBody } from '../../src/middlewares/validation.js';
import { MarketplacesSearchSchema } from '../../src/schemas/marketplaces.schema.js';

describe('MarketplacesController Integration Tests', () => {
  let app;

  // Spy on MarketplacesManager
  let aggregateSpy;

  beforeAll(() => {
    // Create Express app for testing
    app = express();
    app.use(express.json());

    // Add request ID middleware (simple version)
    app.use((req, res, next) => {
      req.id = `test-${Date.now()}`;
      next();
    });

    // Mount the route with validation
    app.post(
      '/api/marketplaces',
      validateBody(MarketplacesSearchSchema),
      MarketplacesController.search
    );

    // Error handler
    app.use((err, req, res, next) => {
      res.status(err.statusCode || 500).json({
        error: {
          code: err.code || 'INTERNAL_ERROR',
          message: err.message,
          details: err.details || {},
        },
      });
    });
  });

  beforeEach(() => {
    // Reset GoogleTranslatorService mock provider
    GoogleTranslatorService.resetMockProvider();

    // Mock aggregateMarketplaces to return deterministic results
    aggregateSpy = jest.spyOn(MarketplacesManager, 'aggregateMarketplaces');
    aggregateSpy.mockResolvedValue({
      results: {
        amazon: [{ id: 'amz1', title: 'Brake Pads' }],
        ebay: [{ id: 'ebay1', title: 'Brake Pads Set' }],
        madeinchina: [{ id: 'mic1', title: 'Brake Pads OEM' }],
      },
      errors: {},
      telemetry: {
        providersQueried: 3,
        providersSucceeded: 3,
        totalItems: 3,
        totalLatencyMs: 150,
      },
    });

    // Enable GoogleTranslatorService
    process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
    process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';
  });

  afterEach(() => {
    // Cleanup
    GoogleTranslatorService.resetMockProvider();
    aggregateSpy.mockRestore();
    
    // Clean env
    delete process.env.GOOGLE_TRANSLATE_ENABLED;
    delete process.env.GOOGLE_TRANSLATE_PROJECT_ID;
  });

  describe('English query (no translation)', () => {
    it('returns 200 with correct telemetry (languageDetected: "en", translatedUsed: false)', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          engine: '2.5L',
          userQuery: 'brake pads',
        })
        .expect(200);

      // Telemetry assertions
      expect(response.body.telemetry).toBeDefined();
      expect(response.body.telemetry.languageDetected).toBe('en');
      expect(response.body.telemetry.translatedUsed).toBe(false);
      expect(response.body.telemetry.cleanSearch).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');

      // Backward compatibility: cleanSearch at root
      expect(response.body.cleanSearch).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');

      // Results aggregated
      expect(response.body.results).toBeDefined();
      expect(response.body.results.amazon).toHaveLength(1);
      expect(response.body.results.ebay).toHaveLength(1);
      expect(response.body.results.madeinchina).toHaveLength(1);

      // Manager called with correct cleanSearch
      expect(aggregateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          cleanSearch: 'TOYOTA CAMRY 2020 brake pads 2.5L',
        })
      );
    });

    it('omits subModel when not provided', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'HONDA',
          model: 'ACCORD',
          year: 2018,
          engine: 'K24',
          userQuery: 'oil filter',
        })
        .expect(200);

      expect(response.body.cleanSearch).toBe('HONDA ACCORD 2018 oil filter K24');
      expect(response.body.cleanSearch).not.toContain('  '); // No double spaces
    });

    it('includes subModel when provided', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          subModel: 'LX',
          engine: 'G4FJ',
          userQuery: 'air filter',
        })
        .expect(200);

      expect(response.body.cleanSearch).toBe('KIA SPORTAGE 2017 LX air filter G4FJ');
    });
  });

  describe('Hebrew query (dictionary hit)', () => {
    it('returns 200 with translated userQuery (languageDetected: "non-en", translatedUsed: true)', async () => {
      // Dictionary should handle "בלמים" → "brakes" (no GoogleTranslator call)
      
      // Set up spy to ensure GoogleTranslator is NOT called
      let translatorCalled = false;
      GoogleTranslatorService.setMockProvider(async () => {
        translatorCalled = true;
        throw new Error('GoogleTranslator should not be called for dictionary hits');
      });

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          subModel: 'LX',
          engine: 'G4FJ',
          userQuery: 'בלמים', // Hebrew: "brakes" (in dictionary)
        })
        .expect(200);

      // Telemetry assertions
      expect(response.body.telemetry.languageDetected).toBe('non-en');
      expect(response.body.telemetry.translatedUsed).toBe(true);
      expect(response.body.telemetry.cleanSearch).toBe('KIA SPORTAGE 2017 LX brakes G4FJ');

      // CleanSearch contains translated term
      expect(response.body.cleanSearch).toBe('KIA SPORTAGE 2017 LX brakes G4FJ');

      // GoogleTranslator was NOT called (dictionary hit)
      expect(translatorCalled).toBe(false);
    });

    it('handles multi-word Hebrew dictionary terms', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'BMW',
          model: 'X5',
          year: 2019,
          engine: 'B58',
          userQuery: 'רפידות בלם', // "brake pads" in dictionary
        })
        .expect(200);

      expect(response.body.cleanSearch).toContain('brake pads');
      expect(response.body.telemetry.translatedUsed).toBe(true);
    });
  });

  describe('Hebrew query (dictionary miss → GoogleTranslator)', () => {
    it('falls back to GoogleTranslatorService for unknown Hebrew terms', async () => {
      // Mock GoogleTranslator to return translation
      GoogleTranslatorService.setMockProvider(async (text) => {
        if (text === 'חלק חדש') return 'new part';
        return `translated_${text}`;
      });

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'AUDI',
          model: 'A4',
          year: 2021,
          engine: 'DETA',
          userQuery: 'חלק חדש', // Not in dictionary
        })
        .expect(200);

      expect(response.body.telemetry.languageDetected).toBe('non-en');
      expect(response.body.telemetry.translatedUsed).toBe(true);
      expect(response.body.cleanSearch).toContain('new part');
    });

    it('translates token-by-token for mixed script queries', async () => {
      // Mock GoogleTranslator for non-English tokens
      GoogleTranslatorService.setMockProvider(async (text) => {
        const translations = {
          'כיסוי': 'cover',
        };
        return translations[text] || text;
      });

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'BMW',
          model: 'X5',
          year: 2019,
          engine: 'B58',
          userQuery: 'brake כיסוי', // Mixed: English + Hebrew
        })
        .expect(200);

      // "brake" stays as-is (English), "כיסוי" → "cover"
      expect(response.body.cleanSearch).toBe('BMW X5 2019 brake cover B58');
      expect(response.body.telemetry.translatedUsed).toBe(true);
    });
  });

  describe('translation service unavailable (503)', () => {
    it('returns 503 when GoogleTranslatorService is disabled', async () => {
      // Disable service
      process.env.GOOGLE_TRANSLATE_ENABLED = 'false';

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'FORD',
          model: 'F150',
          year: 2022,
          engine: '5.0L',
          userQuery: 'חלק', // Hebrew, not in dictionary
        })
        .expect(503);

      expect(response.body.error).toBeDefined();
      expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(response.body.error.message).toContain('Translation service');
    });

    it('returns 503 when GoogleTranslator throws (simulated outage)', async () => {
      // Mock translator to throw
      GoogleTranslatorService.setMockProvider(async () => {
        throw new Error('Network timeout');
      });

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'MAZDA',
          model: 'CX5',
          year: 2020,
          engine: 'SKYACTIV',
          userQuery: 'חלק', // Not in dictionary, translator will fail
        })
        .expect(503);

      expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    });
  });

  describe('validation errors (400)', () => {
    it('returns 400 for userQuery > 200 characters', async () => {
      const longQuery = 'a'.repeat(201);

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          engine: '2.5L',
          userQuery: longQuery,
        })
        .expect(400);

      expect(response.body.error).toBeDefined();
      expect(response.body.error.message).toContain('200 characters');
    });

    it('returns 400 for empty userQuery', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          engine: '2.5L',
          userQuery: '',
        })
        .expect(400);

      expect(response.body.error).toBeDefined();
    });

    it('returns 400 for missing maker', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          model: 'CAMRY',
          year: 2020,
          engine: '2.5L',
          userQuery: 'brake pads',
        })
        .expect(400);

      expect(response.body.error).toBeDefined();
    });
  });

  describe('telemetry contract', () => {
    it('includes all required telemetry fields', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'HONDA',
          model: 'CIVIC',
          year: 2019,
          engine: 'K20',
          userQuery: 'oil filter',
        })
        .expect(200);

      const { telemetry } = response.body;

      // Required fields
      expect(telemetry).toHaveProperty('languageDetected');
      expect(telemetry).toHaveProperty('translatedUsed');
      expect(telemetry).toHaveProperty('cleanSearch');

      // Type checks
      expect(typeof telemetry.languageDetected).toBe('string');
      expect(['en', 'non-en']).toContain(telemetry.languageDetected);
      expect(typeof telemetry.translatedUsed).toBe('boolean');
      expect(typeof telemetry.cleanSearch).toBe('string');
    });

    it('does NOT include legacy fields (dictHit, fallbackUsed)', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          engine: '2.5L',
          userQuery: 'brake pads',
        })
        .expect(200);

      const { telemetry } = response.body;

      // Legacy fields should NOT be present
      expect(telemetry).not.toHaveProperty('dictHit');
      expect(telemetry).not.toHaveProperty('fallbackUsed');
      expect(telemetry).not.toHaveProperty('language');
    });

    it('includes cleanSearch both at root and in telemetry', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          engine: 'G4FJ',
          userQuery: 'air filter',
        })
        .expect(200);

      // Backward compatibility: root
      expect(response.body.cleanSearch).toBe('KIA SPORTAGE 2017 air filter G4FJ');

      // Architecture spec: inside telemetry
      expect(response.body.telemetry.cleanSearch).toBe('KIA SPORTAGE 2017 air filter G4FJ');

      // Both should match
      expect(response.body.cleanSearch).toBe(response.body.telemetry.cleanSearch);
    });
  });

  describe('response structure (backward compatibility)', () => {
    it('includes results, errors, reqId, cleanSearch, telemetry', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'FORD',
          model: 'MUSTANG',
          year: 2021,
          engine: '5.0L',
          userQuery: 'spark plugs',
        })
        .expect(200);

      // Required root fields
      expect(response.body).toHaveProperty('cleanSearch');
      expect(response.body).toHaveProperty('results');
      expect(response.body).toHaveProperty('errors');
      expect(response.body).toHaveProperty('reqId');
      expect(response.body).toHaveProperty('telemetry');

      // Results structure
      expect(response.body.results).toHaveProperty('amazon');
      expect(response.body.results).toHaveProperty('ebay');
      expect(response.body.results).toHaveProperty('madeinchina');

      // Errors object
      expect(typeof response.body.errors).toBe('object');
    });

    it('handles partial marketplace failures gracefully', async () => {
      // Mock manager to return errors for some marketplaces
      aggregateSpy.mockResolvedValue({
        results: {
          amazon: [{ id: 'amz1', title: 'Item 1' }],
          ebay: [],
          madeinchina: [],
        },
        errors: {
          ebay: 'Connection timeout',
          madeinchina: 'API rate limit',
        },
        telemetry: {
          providersQueried: 3,
          providersSucceeded: 1,
          totalItems: 1,
          totalLatencyMs: 200,
        },
      });

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'BMW',
          model: 'M3',
          year: 2022,
          engine: 'S58',
          userQuery: 'oil filter',
        })
        .expect(200);

      // Should still return 200 with partial results
      expect(response.body.results.amazon).toHaveLength(1);
      expect(response.body.results.ebay).toHaveLength(0);
      expect(response.body.errors.ebay).toBe('Connection timeout');
      expect(response.body.errors.madeinchina).toBe('API rate limit');
    });
  });

  describe('edge cases', () => {
    it('handles very short userQuery (1 character)', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'AUDI',
          model: 'A4',
          year: 2021,
          engine: 'DETA',
          userQuery: 'a',
        })
        .expect(200);

      expect(response.body.cleanSearch).toContain('a');
    });

    it('handles userQuery at max length (200 characters)', async () => {
      const maxQuery = 'brake pads '.repeat(18).trim(); // ~198 chars

      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          engine: '2.5L',
          userQuery: maxQuery,
        })
        .expect(200);

      expect(response.body.cleanSearch).toContain(maxQuery);
    });

    it('handles special characters in userQuery', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'BMW',
          model: 'X5',
          year: 2019,
          engine: 'B58',
          userQuery: 'oil filter (OEM) #12345',
        })
        .expect(200);

      expect(response.body.cleanSearch).toContain('oil filter (OEM) #12345');
    });

    it('handles hyphenated vehicle names', async () => {
      const response = await request(app)
        .post('/api/marketplaces')
        .send({
          maker: 'MERCEDES-BENZ',
          model: 'E-CLASS',
          year: 2020,
          engine: 'M264',
          userQuery: 'brake pads',
        })
        .expect(200);

      expect(response.body.cleanSearch).toBe('MERCEDES-BENZ E-CLASS 2020 brake pads M264');
    });
  });
});

