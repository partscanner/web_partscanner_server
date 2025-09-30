/**
 * CleanSearch Builder Unit Tests
 * 
 * Tests the buildCleanSearch function in isolation with mocked translation.
 */

const { buildCleanSearch } = require('../src/utils/cleanSearchBuilder');

describe('cleanSearchBuilder', () => {
  describe('buildCleanSearch with LLM translation', () => {
    it('applies translated term into cleanSearch and parts', async () => {
      // Mock translator that returns English translation
      const openaiTranslate = async (text) => ({ 
        translated: 'turbo', 
        language: 'he', 
        usedLLM: true,
        confidence: 0.85
      });
      
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'טורבו' 
        },
        { openaiTranslate }
      );

      // Validate parts structure
      expect(out.parts).toBeDefined();
      expect(out.parts.part).toBe('turbo');
      expect(out.parts.maker).toBe('BMW');
      expect(out.parts.model).toBe('X5');
      expect(out.parts.year).toBe(2020);
      expect(out.parts.engine).toBe('N55');
      
      // Validate cleanSearch format
      expect(out.cleanSearch).toBe('BMW X5 2020 turbo N55');
      
      // Validate translated field
      expect(out.translated).toBe('turbo');
      
      // Validate telemetry
      expect(out.telemetry).toBeDefined();
      expect(out.telemetry.fallbackUsed).toBe(true);
      expect(out.telemetry.language).toBe('he');
      expect(out.telemetry.dictHit).toBe(false);
    });

    it('uses English term directly without translation', async () => {
      // No translator needed for English
      const openaiTranslate = jest.fn();
      
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'turbo' 
        },
        { openaiTranslate }
      );

      // Should use English term as-is
      expect(out.parts.part).toBe('turbo');
      expect(out.cleanSearch).toBe('BMW X5 2020 turbo N55');
      
      // Should NOT use LLM
      expect(out.translated).toBeNull();
      expect(out.telemetry.fallbackUsed).toBe(false);
      expect(out.telemetry.language).toBe('en');
      
      // Translator should NOT be called
      expect(openaiTranslate).not.toHaveBeenCalled();
    });

    it('handles missing engine gracefully', async () => {
      const openaiTranslate = async () => ({ 
        translated: 'turbo', 
        language: 'he', 
        usedLLM: true 
      });
      
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          // No engine
          userQuery: 'טורבו' 
        },
        { openaiTranslate }
      );

      // Should still build valid cleanSearch without engine
      expect(out.parts.part).toBe('turbo');
      expect(out.cleanSearch).toBe('BMW X5 2020 turbo');
      expect(out.translated).toBe('turbo');
    });

    it('handles translator returning null/empty', async () => {
      // Translator returns empty result
      const openaiTranslate = async () => ({ 
        translated: null, 
        language: 'he', 
        usedLLM: false 
      });
      
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'טורבו' 
        },
        { openaiTranslate }
      );

      // Should fallback to original (normalized)
      expect(out.parts.part).toBeDefined();
      expect(out.cleanSearch).toContain('BMW');
      expect(out.cleanSearch).toContain('X5');
      expect(out.cleanSearch).toContain('2020');
    });
  });

  describe('buildCleanSearch without translator', () => {
    it('handles missing translator for Hebrew input', async () => {
      const out = await buildCleanSearch(
        { 
          maker: 'BMW', 
          model: 'X5', 
          year: 2020, 
          engine: 'N55', 
          userQuery: 'טורבו' 
        },
        { openaiTranslate: null }
      );

      // Should use original Hebrew term (best effort)
      expect(out.parts).toBeDefined();
      expect(out.cleanSearch).toContain('BMW');
      expect(out.cleanSearch).toContain('X5');
      expect(out.cleanSearch).toContain('2020');
      expect(out.telemetry.fallbackUsed).toBe(false);
    });
  });
});
