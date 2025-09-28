/**
 * CleanSearch Flow Integration Tests
 * 
 * Tests the new cleanSearch flow with:
 * - Language detection (Hebrew vs English)
 * - Fixed Hebrew dictionary lookup
 * - OpenAI LLM fallback for complex Hebrew terms
 * - Proper cleanSearch template order
 * - Error handling for generic terms
 * 
 * @jest-environment node
 */

const { buildCleanSearch, processUserQuery } = require('../src/utils/cleanSearchBuilder');
const { translateFromDict } = require('../src/utils/partsDictionary');
const { detectLanguage, isGenericTerm } = require('../src/utils/lang');

// Mock OpenAI adapter to avoid external API calls in tests
const mockOpenaiTranslate = jest.fn();

// Test data
const testVehicle = {
  maker: 'ALFA ROMEO',
  model: '159',
  year: 2009,
  engine: '939A5000'
};

describe('CleanSearch Flow Integration', () => {
  beforeEach(() => {
    // Reset mocks
    mockOpenaiTranslate.mockClear();
    // Silence console logs during tests
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    console.log.mockRestore();
  });

  describe('Language Detection', () => {
    test('should detect Hebrew text', () => {
      expect(detectLanguage('פילטרים')).toBe('he');
      expect(detectLanguage('בלמים')).toBe('he');
      expect(detectLanguage('מסנן שמן')).toBe('he');
    });

    test('should detect English text', () => {
      expect(detectLanguage('filters')).toBe('en');
      expect(detectLanguage('brake pads')).toBe('en');  
      expect(detectLanguage('oil filter')).toBe('en');
    });

    test('should detect generic terms', () => {
      expect(isGenericTerm('part')).toBe(true);
      expect(isGenericTerm('parts')).toBe(true);
      expect(isGenericTerm('חלפים')).toBe(true);
      expect(isGenericTerm('חלקים')).toBe(true);
      expect(isGenericTerm('filters')).toBe(false);
    });
  });

  describe('Hebrew Dictionary Translation', () => {
    test('should translate exact dictionary matches', () => {
      expect(translateFromDict('פילטרים')).toBe('filters');
      expect(translateFromDict('בלמים')).toBe('brakes');
      expect(translateFromDict('מסנן שמן')).toBe('oil filter');
      expect(translateFromDict('רפידות בלם')).toBe('brake pads');
    });

    test('should return null for non-dictionary terms', () => {
      expect(translateFromDict('חיישן חמצן')).toBe(null); // oxygen sensor - not in dict
      expect(translateFromDict('רפידות בלם קדמיות')).toBe(null); // front brake pads - not exact match
      expect(translateFromDict('filters')).toBe(null); // English text
    });
  });

  describe('Happy Path - English Input', () => {
    test('should process English query without LLM', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'filters'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 filters 939A5000');
      expect(result.metadata.language).toBe('en');
      expect(result.metadata.dictHit).toBe(false);
      expect(result.metadata.usedLLM).toBe(false);
      expect(mockOpenaiTranslate).not.toHaveBeenCalled();
    });

    test('should handle English with engine and subModel', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'brake pads',
        subModel: 'Veloce'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 brake pads 939A5000 Veloce');
      expect(result.metadata.language).toBe('en');
    });
  });

  describe('Happy Path - Hebrew Dictionary Hits', () => {
    test('should translate פילטרים via dictionary', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'פילטרים'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 filters 939A5000');
      expect(result.metadata.language).toBe('he');
      expect(result.metadata.dictHit).toBe(true);
      expect(result.metadata.usedLLM).toBe(false);
      expect(result.metadata.translatedPart).toBe('filters');
      expect(mockOpenaiTranslate).not.toHaveBeenCalled();
    });

    test('should translate מסנן שמן via dictionary', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'מסנן שמן'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 oil filter 939A5000');
      expect(result.metadata.language).toBe('he');
      expect(result.metadata.dictHit).toBe(true);
      expect(result.metadata.usedLLM).toBe(false);
    });

    test('should translate רפידות בלם via dictionary', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'רפידות בלם'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 brake pads 939A5000');
      expect(result.metadata.language).toBe('he');
      expect(result.metadata.dictHit).toBe(true);
    });
  });

  describe('LLM Fallback - Complex Hebrew', () => {
    test('should use LLM for complex Hebrew not in dictionary', async () => {
      mockOpenaiTranslate.mockResolvedValue({
        translated: 'oxygen sensor',
        confidence: 0.85,
        success: true
      });

      const input = {
        ...testVehicle,
        userQuery: 'חיישן חמצן' // oxygen sensor - not in dictionary
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 oxygen sensor 939A5000');
      expect(result.metadata.language).toBe('he');
      expect(result.metadata.dictHit).toBe(false);
      expect(result.metadata.usedLLM).toBe(true);
      expect(result.metadata.llmConfidence).toBe(0.85);
      expect(mockOpenaiTranslate).toHaveBeenCalledWith('חיישן חמצן');
    });

    test('should use LLM for front brake pads phrase', async () => {
      mockOpenaiTranslate.mockResolvedValue({
        translated: 'front brake pads',
        confidence: 0.88,
        success: true
      });

      const input = {
        ...testVehicle,
        userQuery: 'רפידות בלם קדמיות'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 front brake pads 939A5000');
      expect(result.metadata.usedLLM).toBe(true);
    });
  });

  describe('Template Order Validation', () => {
    test('should follow correct order: MAKER MODEL YEAR PART ENGINE SUBMODEL', async () => {
      const input = {
        maker: 'BMW',
        model: 'X5',
        year: 2020,
        userQuery: 'filters',
        engine: 'N57D30',
        subModel: 'xDrive40d'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('BMW X5 2020 filters N57D30 xDrive40d');
    });

    test('should omit engine when null', async () => {
      const input = {
        maker: 'TOYOTA',
        model: 'CAMRY',
        year: 2015,
        userQuery: 'brake pads',
        engine: null,
        subModel: 'LE'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('TOYOTA CAMRY 2015 brake pads LE');
    });

    test('should omit subModel when empty', async () => {
      const input = {
        maker: 'HONDA',
        model: 'CIVIC',
        year: 2018,
        userQuery: 'oil filter',
        engine: '1.5T',
        subModel: ''
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('HONDA CIVIC 2018 oil filter 1.5T');
    });
  });

  describe('Error Handling - Generic Terms', () => {
    test('should reject Hebrew generic term חלפים', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'חלפים'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.error).toContain('Generic term');
      expect(result.cleanSearch).toBe('');
      expect(result.metadata.language).toBe('he');
    });

    test('should reject English generic term parts', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'parts'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.error).toContain('Generic term');
      expect(result.cleanSearch).toBe('');
    });

    test('should reject empty query', async () => {
      const input = {
        ...testVehicle,
        userQuery: ''
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.error).toBe('Empty query');
    });
  });

  describe('Forbidden Token Filtering', () => {
    test('should filter forbidden tokens from English', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'genuine OEM oil filter parts'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 oil filter 939A5000');
      expect(result.metadata.translatedPart).toBe('oil filter');
    });

    test('should filter brand names from part field', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'TOYOTA brake pads for car'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.cleanSearch).toBe('ALFA ROMEO 159 2009 brake pads 939A5000');
      expect(result.metadata.translatedPart).toBe('brake pads');
    });
  });

  describe('LLM Error Handling', () => {
    test('should handle LLM failure gracefully', async () => {
      mockOpenaiTranslate.mockRejectedValue(new Error('OpenAI API error'));

      const input = {
        ...testVehicle,
        userQuery: 'חיישן טמפרטורה' // temperature sensor - not in dict
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      expect(result.error).toContain('Translation failed');
      expect(result.cleanSearch).toBe('');
      expect(result.metadata.usedLLM).toBe(false);
    });

    test('should handle missing OpenAI function', async () => {
      const input = {
        ...testVehicle,
        userQuery: 'חיישן מהירות' // speed sensor - not in dict
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: null, // No LLM available
        enableLogging: false
      });

      expect(result.error).toContain('not in dictionary and no translation service available');
      expect(result.cleanSearch).toBe('');
    });
  });

  describe('ASCII Output Validation', () => {
    test('should ensure ASCII-only output', async () => {
      const input = {
        maker: 'MERCEDES-BENZ', // Test hyphen handling
        model: 'C-CLASS',
        year: 2019,
        userQuery: 'filters'
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      // Should contain only ASCII characters
      expect(/^[\x20-\x7E]*$/.test(result.cleanSearch)).toBe(true);
      expect(result.cleanSearch).toBe('MERCEDES-BENZ C-CLASS 2019 filters');
    });

    test('should handle Unicode in maker/model gracefully', async () => {
      const input = {
        maker: 'BMW', // German brand
        model: 'X5',
        year: 2020,
        userQuery: 'türschloss' // German: door lock
      };

      const result = await buildCleanSearch(input, {
        openaiTranslate: mockOpenaiTranslate,
        enableLogging: false
      });

      // Non-ASCII characters should be filtered out
      expect(/^[\x20-\x7E]*$/.test(result.cleanSearch)).toBe(true);
    });
  });
});

describe('Process User Query Unit Tests', () => {
  test('should process English query directly', async () => {
    const result = await processUserQuery('brake pads', { enableLogging: false });
    
    expect(result.translatedPart).toBe('brake pads');
    expect(result.language).toBe('en');
    expect(result.dictHit).toBe(false);
    expect(result.usedLLM).toBe(false);
  });

  test('should hit dictionary for Hebrew', async () => {
    const result = await processUserQuery('פילטרים', { enableLogging: false });
    
    expect(result.translatedPart).toBe('filters');
    expect(result.language).toBe('he');
    expect(result.dictHit).toBe(true);
    expect(result.usedLLM).toBe(false);
  });

  test('should normalize input text', async () => {
    const result = await processUserQuery('  filters  ', { enableLogging: false });
    
    expect(result.translatedPart).toBe('filters');
    expect(result.language).toBe('en');
  });
});
