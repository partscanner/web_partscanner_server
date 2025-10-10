/**
 * Unit Tests - GoogleTranslatorService
 * 
 * Phase 09: Testing & Validation (No Network Calls)
 * 
 * Scope:
 * - Mock provider injection (no real Google API calls)
 * - Translation success scenarios
 * - Service unavailable (503) scenarios
 * - Validation errors (400)
 * - Configuration checks
 * 
 * @module tests/services/GoogleTranslatorService
 */

import {
  translateToEnglish,
  isAvailable,
  isConfigured,
  setMockProvider,
  resetMockProvider,
} from '../../src/services/GoogleTranslatorService.js';

describe('GoogleTranslatorService', () => {
  // Save original env vars
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Reset mock provider before each test
    resetMockProvider();
    
    // Reset env to clean state
    delete process.env.GOOGLE_TRANSLATE_ENABLED;
    delete process.env.GOOGLE_TRANSLATE_PROJECT_ID;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  });

  afterEach(() => {
    // Cleanup after each test
    resetMockProvider();
    
    // Restore original env
    process.env = { ...originalEnv };
  });

  describe('isConfigured', () => {
    it('returns false when GOOGLE_TRANSLATE_ENABLED is not set', () => {
      const result = isConfigured();
      expect(result).toBe(false);
    });

    it('returns false when GOOGLE_TRANSLATE_ENABLED is false', () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'false';
      const result = isConfigured();
      expect(result).toBe(false);
    });

    it('returns false when enabled but no credentials', () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
      const result = isConfigured();
      expect(result).toBe(false);
    });

    it('returns true when enabled with PROJECT_ID', () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
      process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';
      const result = isConfigured();
      expect(result).toBe(true);
    });

    it('returns true when enabled with CREDENTIALS', () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
      process.env.GOOGLE_APPLICATION_CREDENTIALS = '/path/to/creds.json';
      const result = isConfigured();
      expect(result).toBe(true);
    });
  });

  describe('isAvailable', () => {
    it('returns false when not configured', async () => {
      const result = await isAvailable();
      expect(result).toBe(false);
    });

    it('returns true when configured (optimistic)', async () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
      process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';
      const result = await isAvailable();
      expect(result).toBe(true);
    });
  });

  describe('translateToEnglish', () => {
    describe('validation errors', () => {
      beforeEach(() => {
        // Enable service for validation tests
        process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
        process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';
      });

      it('throws 400 AppError for empty string', async () => {
        await expect(translateToEnglish('')).rejects.toMatchObject({
          code: 'VALIDATION_ERROR',
          status: 400,
          message: 'Translation text cannot be empty',
        });
      });

      it('throws 400 AppError for null input', async () => {
        await expect(translateToEnglish(null)).rejects.toMatchObject({
          code: 'VALIDATION_ERROR',
          status: 400,
        });
      });

      it('throws 400 AppError for whitespace-only string', async () => {
        await expect(translateToEnglish('   ')).rejects.toMatchObject({
          code: 'VALIDATION_ERROR',
          status: 400,
        });
      });
    });

    describe('service unavailable (503)', () => {
      it('throws 503 AppError when service not configured', async () => {
        // Service disabled
        process.env.GOOGLE_TRANSLATE_ENABLED = 'false';

        await expect(translateToEnglish('בלמים')).rejects.toMatchObject({
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
          message: 'Translation service is not configured or enabled',
        });
      });

      it('throws 503 AppError when service enabled but no credentials', async () => {
        // Enabled but missing credentials
        process.env.GOOGLE_TRANSLATE_ENABLED = 'true';

        await expect(translateToEnglish('בלמים')).rejects.toMatchObject({
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
        });
      });

      it('throws 503 AppError when provider throws (simulated outage)', async () => {
        // Configure service
        process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
        process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';

        // Mock provider that throws (simulate API outage)
        setMockProvider(async () => {
          throw new Error('Network timeout');
        });

        await expect(translateToEnglish('בלמים')).rejects.toMatchObject({
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
          message: 'Translation service failed',
        });
      });
    });

    describe('successful translation', () => {
      beforeEach(() => {
        // Enable service
        process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
        process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';
      });

      it('returns translated string when provider resolves', async () => {
        // Mock provider that returns Hebrew → English
        setMockProvider(async (text) => {
          const translations = {
            'בלמים': 'brakes',
            'מנוע': 'engine',
            'כיסוי הגה': 'steering wheel cover',
          };
          return translations[text] || `translated_${text}`;
        });

        const result = await translateToEnglish('בלמים');
        expect(result).toBe('brakes');
      });

      it('handles complex Hebrew phrases', async () => {
        setMockProvider(async (text) => {
          if (text === 'רפידות בלם קדמיות') {
            return 'front brake pads';
          }
          return text;
        });

        const result = await translateToEnglish('רפידות בלם קדמיות');
        expect(result).toBe('front brake pads');
      });

      it('passes options to provider', async () => {
        let capturedOptions = null;

        setMockProvider(async (text, options) => {
          capturedOptions = options;
          return 'translated';
        });

        await translateToEnglish('test', { sourceLanguage: 'he' });
        
        expect(capturedOptions).toEqual({ sourceLanguage: 'he' });
      });

      it('handles multi-token translation', async () => {
        setMockProvider(async (text) => {
          // Simulate token-by-token translation
          const words = {
            'חדש': 'new',
            'חלק': 'part',
          };
          return words[text] || text;
        });

        const result1 = await translateToEnglish('חדש');
        const result2 = await translateToEnglish('חלק');

        expect(result1).toBe('new');
        expect(result2).toBe('part');
      });
    });

    describe('edge cases', () => {
      beforeEach(() => {
        process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
        process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';
      });

      it('handles single character strings', async () => {
        setMockProvider(async (text) => `translated_${text}`);
        
        const result = await translateToEnglish('א');
        expect(result).toBe('translated_א');
      });

      it('handles very long strings', async () => {
        const longText = 'בלמים '.repeat(100); // 700 chars
        
        setMockProvider(async (text) => {
          expect(text.length).toBeGreaterThan(500);
          return 'brakes '.repeat(100).trim();
        });

        const result = await translateToEnglish(longText);
        expect(result).toContain('brakes');
      });

      it('handles strings with mixed punctuation', async () => {
        setMockProvider(async (text) => {
          if (text === 'בלמים!!!') return 'brakes!!!';
          return text;
        });

        const result = await translateToEnglish('בלמים!!!');
        expect(result).toBe('brakes!!!');
      });

      it('trims leading and trailing whitespace from result', async () => {
        setMockProvider(async (text) => '  brake pads  ');
        
        const result = await translateToEnglish('בלמים');
        expect(result).toBe('brake pads');
        expect(result).not.toMatch(/^\s/);
        expect(result).not.toMatch(/\s$/);
      });

      it('handles large input within schema limits', async () => {
        // Schema allows up to 200 chars for userQuery
        const largeInput = 'בלמים קדמיים אחוריים מגבי שמשות מסנן אוויר מסנן שמן רדיאטור צינור קירור משאבת מים תרמוסטט חגורת טיימינג גלגלי שיניים סרן פרפר גז חיישן חמצן פלאגים ממסרים נתיכים';
        
        setMockProvider(async (text) => {
          expect(text.length).toBeLessThanOrEqual(200);
          return 'front rear brakes wipers air filter oil filter radiator cooling hose water pump thermostat timing belt gears axle throttle oxygen sensor spark plugs relays fuses';
        });

        const result = await translateToEnglish(largeInput);
        expect(result).toContain('brakes');
        expect(result).toContain('radiator');
      });

      it('maps non-standard provider errors to 503 with details', async () => {
        setMockProvider(async (text) => {
          const error = new Error('Unexpected provider failure');
          error.code = 'PROVIDER_WEIRD_ERROR';
          throw error;
        });

        await expect(translateToEnglish('בלמים')).rejects.toMatchObject({
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
          message: expect.stringContaining('Translation service failed'),
          details: expect.objectContaining({
            originalError: expect.stringContaining('Unexpected provider failure'),
          }),
        });
      });
    });
  });

  describe('mock provider lifecycle', () => {
    it('allows setting and resetting mock provider', async () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
      process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';

      // Set mock
      setMockProvider(async () => 'mocked');
      let result = await translateToEnglish('test');
      expect(result).toBe('mocked');

      // Reset mock
      resetMockProvider();
      
      // Should throw (no provider)
        await expect(translateToEnglish('test')).rejects.toMatchObject({
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
        });
    });

    it('allows replacing mock provider', async () => {
      process.env.GOOGLE_TRANSLATE_ENABLED = 'true';
      process.env.GOOGLE_TRANSLATE_PROJECT_ID = 'test-project';

      // First mock
      setMockProvider(async () => 'first');
      let result1 = await translateToEnglish('test');
      expect(result1).toBe('first');

      // Replace with second mock
      setMockProvider(async () => 'second');
      let result2 = await translateToEnglish('test');
      expect(result2).toBe('second');
    });
  });
});

