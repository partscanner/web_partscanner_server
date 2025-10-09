/**
 * Unit tests for translatePart.js - Strict validation and forbidden words
 */

const { translatePartToEnglish, validateTranslation, FORBIDDEN_GENERICS } = require('../src/utils/translatePart');
const { AppError } = require('../src/errors/AppError');

// Mock OpenAIService
jest.mock('../src/integrations/OpenAIService', () => ({
  responses: {
    create: jest.fn()
  }
}));

// Mock config
jest.mock('../src/config/env', () => ({
  config: {
    openai: {
      enabled: true,
      model: 'gpt-4o-mini'
    }
  }
}));

const OpenAIService = require('../src/integrations/OpenAIService');

describe('translatePart - Strict Validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('validateTranslation', () => {
    it('accepts valid English part names', () => {
      expect(validateTranslation('brake pads').valid).toBe(true);
      expect(validateTranslation('oil filter').valid).toBe(true);
      expect(validateTranslation('steering wheel cover').valid).toBe(true);
      expect(validateTranslation('water pump').valid).toBe(true);
    });

    it('rejects empty or too short strings', () => {
      expect(validateTranslation('').valid).toBe(false);
      expect(validateTranslation('a').valid).toBe(false);
    });

    it('rejects too long strings', () => {
      const longString = 'a'.repeat(41);
      expect(validateTranslation(longString).valid).toBe(false);
    });

    it('rejects non-ASCII characters', () => {
      expect(validateTranslation('brake pads™').valid).toBe(false);
      expect(validateTranslation('filtre à huile').valid).toBe(false);
    });

    it('rejects Hebrew characters', () => {
      expect(validateTranslation('כיסוי הגה').valid).toBe(false);
      expect(validateTranslation('brake כיסוי').valid).toBe(false);
    });

    it('rejects forbidden generic words', () => {
      FORBIDDEN_GENERICS.forEach(forbidden => {
        const result = validateTranslation(forbidden);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('forbidden generic');
      });
    });

    it('rejects strings containing forbidden words', () => {
      expect(validateTranslation('auto part filter').valid).toBe(false);
      expect(validateTranslation('spare part').valid).toBe(false);
      expect(validateTranslation('car part').valid).toBe(false);
    });
  });

  describe('translatePartToEnglish - Success cases', () => {
    it('translates כיסוי הגה to steering wheel cover', async () => {
      OpenAIService.responses.create.mockResolvedValue({
        output: [{ text: 'steering wheel cover' }]
      });

      const result = await translatePartToEnglish('כיסוי הגה', { enableLogging: false });
      
      expect(result).toBe('steering wheel cover');
      expect(OpenAIService.responses.create).toHaveBeenCalledTimes(1);
    });

    it('translates רפידות בלם to brake pads', async () => {
      OpenAIService.responses.create.mockResolvedValue({
        output: [{ text: 'brake pads' }]
      });

      const result = await translatePartToEnglish('רפידות בלם', { enableLogging: false });
      
      expect(result).toBe('brake pads');
    });

    it('translates משאבת מים to water pump', async () => {
      OpenAIService.responses.create.mockResolvedValue({
        output: [{ text: 'water pump' }]
      });

      const result = await translatePartToEnglish('משאבת מים', { enableLogging: false });
      
      expect(result).toBe('water pump');
    });

    it('includes vehicle context in LLM request', async () => {
      OpenAIService.responses.create.mockResolvedValue({
        output: [{ text: 'brake pads' }]
      });

      await translatePartToEnglish('רפידות', {
        enableLogging: false,
        maker: 'BMW',
        model: 'X5',
        year: 2020
      });

      const callArgs = OpenAIService.responses.create.mock.calls[0][0];
      expect(callArgs.input[1].content).toContain('BMW X5 2020');
    });
  });

  describe('translatePartToEnglish - Retry logic', () => {
    it('retries once if first attempt returns forbidden word', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: 'part' }] }) // First attempt: invalid
        .mockResolvedValueOnce({ output: [{ text: 'brake pads' }] }); // Retry: valid

      const result = await translatePartToEnglish('רפידות בלם', { enableLogging: false });
      
      expect(result).toBe('brake pads');
      expect(OpenAIService.responses.create).toHaveBeenCalledTimes(2);
      
      // Check retry prompt contains reason
      const retryCall = OpenAIService.responses.create.mock.calls[1][0];
      expect(retryCall.input[0].content).toContain('RETRY');
      expect(retryCall.input[0].content).toContain('forbidden generic');
    });

    it('retries once if first attempt returns Hebrew', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: 'כיסוי הגה' }] }) // First: Hebrew
        .mockResolvedValueOnce({ output: [{ text: 'steering wheel cover' }] }); // Retry: valid

      const result = await translatePartToEnglish('כיסוי הגה', { enableLogging: false });
      
      expect(result).toBe('steering wheel cover');
      expect(OpenAIService.responses.create).toHaveBeenCalledTimes(2);
    });

    it('retries with higher temperature', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: 'component' }] })
        .mockResolvedValueOnce({ output: [{ text: 'brake pads' }] });

      await translatePartToEnglish('רפידות', { enableLogging: false });
      
      const firstCall = OpenAIService.responses.create.mock.calls[0][0];
      const retryCall = OpenAIService.responses.create.mock.calls[1][0];
      
      expect(firstCall.temperature).toBe(0.0);
      expect(retryCall.temperature).toBe(0.3);
    });
  });

  describe('translatePartToEnglish - Failure cases', () => {
    it('throws AppError after retry if still invalid', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: 'part' }] }) // First: invalid
        .mockResolvedValueOnce({ output: [{ text: 'item' }] }); // Retry: still invalid

      await expect(translatePartToEnglish('כיסוי', { enableLogging: false }))
        .rejects.toThrow(AppError);
    });

    it('throws AppError if LLM returns empty string after retry', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: '' }] })
        .mockResolvedValueOnce({ output: [{ text: '' }] });

      await expect(translatePartToEnglish('test', { enableLogging: false }))
        .rejects.toThrow(AppError);
    });

    it('throws AppError if input is empty', async () => {
      await expect(translatePartToEnglish('', { enableLogging: false }))
        .rejects.toThrow(AppError);
      
      await expect(translatePartToEnglish('   ', { enableLogging: false }))
        .rejects.toThrow(AppError);
    });

    it('throws AppError if OpenAI is disabled', async () => {
      // Re-mock config with OpenAI disabled
      jest.resetModules();
      jest.doMock('../src/config/env', () => ({
        config: {
          openai: {
            enabled: false
          }
        }
      }));

      // Re-require to get new config
      const { translatePartToEnglish: translateDisabled } = require('../src/utils/translatePart');
      
      await expect(translateDisabled('test', { enableLogging: false }))
        .rejects.toThrow('OpenAI service is disabled');
    });

    it('wraps API errors in AppError', async () => {
      OpenAIService.responses.create.mockRejectedValue(new Error('API timeout'));

      try {
        await translatePartToEnglish('test', { enableLogging: false });
        fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect(error.code).toBe('TRANSLATION_FAILED');
        expect(error.status).toBe(503);
        expect(error.message).toContain('Translation service error');
      }
    });
  });

  describe('No placeholder guarantee', () => {
    it('NEVER returns "part" as output', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: 'part' }] })
        .mockResolvedValueOnce({ output: [{ text: 'part' }] }); // Even after retry

      try {
        await translatePartToEnglish('test', { enableLogging: false });
        fail('Should have thrown instead of returning "part"');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect(error.code).toBe('TRANSLATION_FAILED');
        expect(error.message).toContain('forbidden generic');
      }
    });

    it('NEVER returns Hebrew as output', async () => {
      OpenAIService.responses.create
        .mockResolvedValueOnce({ output: [{ text: 'כיסוי' }] })
        .mockResolvedValueOnce({ output: [{ text: 'כיסוי' }] });

      try {
        await translatePartToEnglish('כיסוי', { enableLogging: false });
        fail('Should have thrown instead of returning Hebrew');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect(error.code).toBe('TRANSLATION_FAILED');
        expect(error.message).toContain('non-ASCII'); // Hebrew triggers non-ASCII validation
      }
    });
  });
});

