/**
 * CleanSearch Builder Unit Tests
 * 
 * Tests the buildCleanSearch function with translate-only LLM fallback.
 * Covers: English passthrough, Hebrew dict-hit, Hebrew dict-miss with LLM.
 */

const { buildCleanSearch } = require('../src/utils/cleanSearchBuilder');

// Mock the translatePart module
jest.mock('../src/utils/translatePart', () => ({
  translatePartToEnglish: jest.fn()
}));

const { translatePartToEnglish } = require('../src/utils/translatePart');

describe('cleanSearchBuilder - translate-only LLM fallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('English queries (passthrough, no LLM)', () => {
    it('uses English term directly without translation', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'turbo' 
        },
        { enableLogging: false }
      );

      // Should use English term as-is
      expect(out.parts.part).toBe('turbo');
      expect(out.cleanSearch).toBe('BMW X5 2020 turbo N55');
      
      // Should NOT use LLM
      expect(out.translated).toBeNull();
      expect(out.telemetry.fallbackUsed).toBe(false);
      expect(out.telemetry.language).toBe('en');
      
      // Translator should NOT be called
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });

    it('handles multi-word English queries', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'TOYOTA', 
          model: 'CAMRY', 
          year: 2015, 
          userQuery: 'oil filter' 
        },
        { enableLogging: false }
      );

      expect(out.parts.part).toBe('oil filter');
      expect(out.cleanSearch).toBe('TOYOTA CAMRY 2015 oil filter');
      expect(out.translated).toBeNull();
      expect(out.telemetry.fallbackUsed).toBe(false);
      expect(out.telemetry.language).toBe('en');
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });

    it('handles missing engine gracefully', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          // No engine
          userQuery: 'turbo' 
        },
        { enableLogging: false }
      );

      expect(out.parts.part).toBe('turbo');
      expect(out.cleanSearch).toBe('BMW X5 2020 turbo');
      expect(out.translated).toBeNull();
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });
  });

  describe('Hebrew queries with dictionary hit (no LLM)', () => {
    it('uses dictionary translation for known Hebrew term', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'בלמים' // Hebrew for "brakes"
        },
        { enableLogging: false }
      );

      // Should use dictionary translation
      expect(out.parts.part).toBe('brakes');
      expect(out.cleanSearch).toBe('BMW X5 2020 brakes N55');
      
      // Should NOT use LLM (dict hit)
      expect(out.translated).toBeNull();
      expect(out.telemetry.fallbackUsed).toBe(false);
      expect(out.telemetry.dictHit).toBe(true);
      expect(out.telemetry.language).toBe('he');
      
      // Translator should NOT be called
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });

    it('uses dictionary for "מסנן שמן" (oil filter)', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'TOYOTA', 
          model: 'CAMRY', 
          year: 2015, 
          userQuery: 'מסנן שמן' // Hebrew for "oil filter"
        },
        { enableLogging: false }
      );

      expect(out.parts.part).toBe('oil filter');
      expect(out.cleanSearch).toBe('TOYOTA CAMRY 2015 oil filter');
      expect(out.translated).toBeNull();
      expect(out.telemetry.fallbackUsed).toBe(false);
      expect(out.telemetry.dictHit).toBe(true);
      expect(out.telemetry.language).toBe('he');
      expect(translatePartToEnglish).not.toHaveBeenCalled();
    });
  });

  describe('Hebrew queries with dictionary miss (LLM fallback)', () => {
    it('calls LLM translate-only for unknown Hebrew phrase', async () => {
      // Mock LLM to return English translation
      translatePartToEnglish.mockResolvedValue('brake pads');
      
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'רפידות בלם מיוחדות' // Not in dictionary
        },
        { enableLogging: false }
      );

      // Should use LLM translation
      expect(out.parts.part).toBe('brake pads');
      expect(out.cleanSearch).toBe('BMW X5 2020 brake pads N55');
      
      // Should mark as LLM-translated
      expect(out.translated).toBe('brake pads');
      expect(out.telemetry.fallbackUsed).toBe(true);
      expect(out.telemetry.dictHit).toBe(false);
      expect(out.telemetry.language).toBe('he');
      
      // Translator should be called once
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
      expect(translatePartToEnglish).toHaveBeenCalledWith(
        'רפידות בלם מיוחדות',
        { enableLogging: false }
      );
    });

    it('translates complex Hebrew phrase with LLM', async () => {
      translatePartToEnglish.mockResolvedValue('cabin air filter');
      
      const out = await buildCleanSearch(
        { 
          maker: 'ALFA ROMEO', 
          model: '159', 
          year: 2009, 
          engine: '939A5000', 
          userQuery: 'מסנן אוויר תא נוסעים' // Complex phrase
        },
        { enableLogging: false }
      );

      expect(out.parts.part).toBe('cabin air filter');
      expect(out.cleanSearch).toBe('ALFA ROMEO 159 2009 cabin air filter 939A5000');
      expect(out.translated).toBe('cabin air filter');
      expect(out.telemetry.fallbackUsed).toBe(true);
      expect(out.telemetry.dictHit).toBe(false);
      expect(out.telemetry.language).toBe('he');
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    });

    it('handles LLM returning multi-word translation', async () => {
      translatePartToEnglish.mockResolvedValue('oil filter');
      
      const out = await buildCleanSearch(
        { 
          maker: 'TOYOTA', 
          model: 'CAMRY', 
          year: 2015, 
          userQuery: 'פילטר של שמן' // Dict miss (different phrasing)
        },
        { enableLogging: false }
      );

      expect(out.parts.part).toBe('oil filter');
      expect(out.cleanSearch).toBe('TOYOTA CAMRY 2015 oil filter');
      expect(out.translated).toBe('oil filter');
      expect(out.telemetry.fallbackUsed).toBe(true);
      expect(translatePartToEnglish).toHaveBeenCalledTimes(1);
    });
  });

  describe('LLM error handling', () => {
    it('propagates AppError when LLM fails validation', async () => {
      // Mock LLM to throw AppError (validation failed)
      const { AppError } = require('../src/errors/AppError');
      translatePartToEnglish.mockRejectedValue(
        new AppError('TRANSLATION_FAILED', 400, 'Unable to translate to valid English part name')
      );
      
      await expect(buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'חלק לא ידוע' // Unknown Hebrew
        },
        { enableLogging: false }
      )).rejects.toThrow('Unable to translate');
      
      try {
        await buildCleanSearch(
          { 
            maker: 'BMW', 
            model: 'X5', 
            year: 2020, 
            userQuery: 'חלק לא ידוע'
          },
          { enableLogging: false }
        );
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect(error.code).toBe('TRANSLATION_FAILED');
      }
    });

    it('propagates AppError when LLM returns forbidden generic', async () => {
      const { AppError } = require('../src/errors/AppError');
      translatePartToEnglish.mockRejectedValue(
        new AppError('TRANSLATION_FAILED', 400, 'Contains forbidden generic: "part"')
      );
      
      await expect(buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'שאילתה'
        },
        { enableLogging: false }
      )).rejects.toThrow('forbidden generic');
    });

    it('wraps unexpected errors in AppError', async () => {
      // Mock unexpected error (not AppError)
      translatePartToEnglish.mockRejectedValue(new Error('Network timeout'));
      
      await expect(buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'חלק'
        },
        { enableLogging: false }
      )).rejects.toThrow('Unexpected translation error');
    });
  });

  describe('Telemetry validation', () => {
    it('sets correct telemetry for English queries', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'turbo' 
        },
        { enableLogging: false }
      );

      expect(out.telemetry).toEqual({
        fallbackUsed: false,
        dictHit: false,
        language: 'en'
      });
    });

    it('sets correct telemetry for Hebrew dict-hit', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'בלמים'
        },
        { enableLogging: false }
      );

      expect(out.telemetry).toEqual({
        fallbackUsed: false,
        dictHit: true,
        language: 'he'
      });
    });

    it('sets correct telemetry for Hebrew dict-miss with LLM', async () => {
      translatePartToEnglish.mockResolvedValue('brake pads');
      
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          userQuery: 'רפידות מיוחדות' // Not in dictionary
        },
        { enableLogging: false }
      );

      expect(out.telemetry).toEqual({
        fallbackUsed: true, // LLM was used
        dictHit: false,
        language: 'he'
      });
    });
  });
});
