/**
 * Enhanced CleanSearch Builder - New flow with language detection and dictionary lookup
 * 
 * Responsibilities:
 * - Detect language of userQuery (Hebrew vs English)
 * - Use fixed dictionary for common Hebrew terms
 * - Fallback to OpenAI for complex Hebrew phrases
 * - Build cleanSearch with correct order: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
 * - Ensure ASCII-only output with proper sanitization
 * - Log language detection and translation decisions
 * 
 * Architecture: Utils (stateless, deterministic helpers)
 * Dependencies: partsDictionary, lang, OpenAIManager (for LLM fallback)
 * Used by: Controllers and Managers for cleanSearch generation
 * 
 * @module utils/cleanSearchBuilder
 */

const { translateFromDict, isInDictionary } = require('./partsDictionary');
const { detectLanguage, isGenericTerm, normalizeText } = require('./lang');

/**
 * Forbidden tokens that should not appear in the part field
 */
const FORBIDDEN_TOKENS = new Set([
  // English forbidden terms
  'genuine', 'oem', 'original', 'parts', 'part', 'for', 'replacement', 
  'item', 'component', 'accessory', 'thing', 'stuff', 'car', 'auto', 'vehicle',
  // Hebrew equivalents  
  'מקורי', 'חלפים', 'חלקים', 'עבור', 'דבר', 'דברים'
]);

/**
 * Known automotive brands for filtering from part field
 */
const KNOWN_MAKERS = [
  'TOYOTA', 'HONDA', 'FORD', 'CHEVROLET', 'NISSAN', 'HYUNDAI', 'KIA',
  'BMW', 'MERCEDES', 'AUDI', 'VOLKSWAGEN', 'VOLVO', 'SUBARU', 'MAZDA',
  'LEXUS', 'ACURA', 'INFINITI', 'CADILLAC', 'BUICK', 'GMC', 'DODGE',
  'CHRYSLER', 'JEEP', 'RAM', 'FIAT', 'ALFA ROMEO', 'PEUGEOT', 'CITROEN',
  'RENAULT', 'SEAT', 'SKODA', 'MITSUBISHI', 'SUZUKI', 'ISUZU', 'DAIHATSU'
];

/**
 * Convert text to ASCII-only characters
 * @param {string} text - Input text
 * @returns {string} ASCII-only text
 */
function toAscii(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  // Replace non-ASCII chars and keep only printable ASCII
  return text.replace(/[^\x20-\x7E]/g, '').trim();
}

/**
 * Sanitize part field by removing forbidden tokens and brand names
 * @param {string} part - Part name to sanitize
 * @param {string} maker - Vehicle maker to exclude from part
 * @param {string} model - Vehicle model to exclude from part  
 * @returns {string} Sanitized part name
 */
function sanitizePart(part, maker = '', model = '') {
  if (!part || typeof part !== 'string') {
    return '';
  }
  
  const cleanPart = toAscii(part).toLowerCase();
  const words = cleanPart.split(/\s+/);
  const upperMaker = maker.toUpperCase();
  const upperModel = model.toUpperCase();
  
  const cleanWords = words.filter(word => {
    const cleanWord = word.replace(/[^a-z0-9]/g, '');
    
    // Filter empty words
    if (!cleanWord || cleanWord.length === 0) {
      return false;
    }
    
    // Filter forbidden tokens
    if (FORBIDDEN_TOKENS.has(cleanWord)) {
      return false;
    }
    
    // Filter brand names
    const upperWord = cleanWord.toUpperCase();
    if (KNOWN_MAKERS.some(brand => brand.includes(upperWord) || upperWord.includes(brand.split(' ')[0]))) {
      return false;
    }
    
    // Filter maker and model names
    if (upperMaker && upperWord.includes(upperMaker.split(' ')[0])) {
      return false;
    }
    if (upperModel && upperWord === upperModel) {
      return false;
    }
    
    // Filter years
    if (/^\d{4}$/.test(cleanWord)) {
      return false;
    }
    
    // Filter engine codes
    if (/^[A-Z]\d[A-Z]{1,3}$/i.test(cleanWord) || /^\d{3}A\d{4}$/i.test(cleanWord)) {
      return false;
    }
    
    return true;
  });
  
  return cleanWords.join(' ').trim();
}

/**
 * Build canonical cleanSearch string with correct order
 * Template: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
 * @param {Object} parts - Vehicle parts object
 * @param {string} parts.maker - Vehicle manufacturer
 * @param {string} parts.model - Vehicle model
 * @param {string} parts.year - Vehicle year
 * @param {string} parts.part - English part name
 * @param {string} [parts.engine] - Engine code (optional)
 * @param {string} [parts.subModel] - Sub-model/trim (optional)
 * @returns {string} Canonical cleanSearch string
 */
function buildCleanSearchString(parts) {
  // Sanitize and format core fields
  const maker = toAscii(parts.maker || '').toUpperCase().trim();
  const model = toAscii(parts.model || '').toUpperCase().trim();  
  const year = toAscii(String(parts.year || '')).trim(); // Convert to string first
  const part = sanitizePart(parts.part || '', maker, model);
  const engine = parts.engine ? toAscii(String(parts.engine)).trim() : '';
  const subModel = parts.subModel ? toAscii(String(parts.subModel)).trim() : '';
  
  // Build tokens in correct order: MAKER MODEL YEAR PART ENGINE SUBMODEL
  const tokens = [maker, model, year, part];
  
  // Add optional ENGINE if present
  if (engine) {
    tokens.push(engine);
  }
  
  // Add optional SUBMODEL if present  
  if (subModel) {
    tokens.push(subModel);
  }
  
  // Join with single spaces and normalize
  return tokens.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Process user query through language detection and translation flow
 * @param {string} userQuery - Original user query
 * @param {Object} options - Processing options
 * @param {Function} [options.openaiTranslate] - OpenAI translation function
 * @param {boolean} [options.enableLogging=true] - Enable decision logging
 * @returns {Promise<Object>} Translation result with metadata
 */
async function processUserQuery(userQuery, options = {}) {
  const { openaiTranslate, enableLogging = true } = options;
  
  const normalizedQuery = normalizeText(userQuery);
  
  if (!normalizedQuery) {
    return {
      translatedPart: '',
      language: 'other',
      dictHit: false,
      usedLLM: false,
      error: 'Empty query'
    };
  }
  
  // Check for generic terms early
  if (isGenericTerm(normalizedQuery)) {
    return {
      translatedPart: '',
      language: detectLanguage(normalizedQuery),
      dictHit: false,
      usedLLM: false,
      error: 'Generic term - please specify a concrete part (e.g., "oil filter", "brake pads")'
    };
  }
  
  const language = detectLanguage(normalizedQuery);
  
  // Handle English/ASCII input directly
  if (language === 'en') {
    const sanitized = sanitizePart(normalizedQuery);
    if (enableLogging) {
      console.log(`[LANG] English detected: "${normalizedQuery}" → "${sanitized}"`);
    }
    
    return {
      translatedPart: sanitized,
      language: 'en',
      dictHit: false,
      usedLLM: false
    };
  }
  
  // Handle Hebrew input
  if (language === 'he') {
    // Try dictionary first
    const dictTranslation = translateFromDict(normalizedQuery);
    
    if (dictTranslation) {
      if (enableLogging) {
        console.log(`[DICT-HIT] Hebrew "${normalizedQuery}" → "${dictTranslation}"`);
      }
      
      return {
        translatedPart: dictTranslation,
        language: 'he', 
        dictHit: true,
        usedLLM: false
      };
    }
    
    // Dictionary miss - try OpenAI if available
    if (openaiTranslate && typeof openaiTranslate === 'function') {
      try {
        if (enableLogging) {
          console.log(`[LLM-FALLBACK] Hebrew "${normalizedQuery}" not in dictionary, calling OpenAI`);
        }
        
        const llmResult = await openaiTranslate(normalizedQuery);
        
        if (llmResult && llmResult.translated) {
          const sanitized = sanitizePart(llmResult.translated);
          
          if (enableLogging) {
            console.log(`[LLM-SUCCESS] Hebrew "${normalizedQuery}" → "${sanitized}"`);
          }
          
          return {
            translatedPart: sanitized,
            language: 'he',
            dictHit: false,
            usedLLM: true,
            llmConfidence: llmResult.confidence
          };
        }
      } catch (error) {
        if (enableLogging) {
          console.error(`[LLM-ERROR] Failed to translate "${normalizedQuery}": ${error.message}`);
        }
        
        return {
          translatedPart: '',
          language: 'he',
          dictHit: false,
          usedLLM: false,
          error: `Translation failed: ${error.message}`
        };
      }
    }
    
    // No OpenAI available or failed
    if (enableLogging) {
      console.log(`[DICT-MISS] Hebrew "${normalizedQuery}" not found in dictionary, no LLM available`);
    }
    
    return {
      translatedPart: '',
      language: 'he',
      dictHit: false,
      usedLLM: false,
      error: 'Hebrew term not in dictionary and no translation service available'
    };
  }
  
  // Handle other languages
  const sanitized = sanitizePart(toAscii(normalizedQuery));
  if (enableLogging) {
    console.log(`[OTHER-LANG] "${normalizedQuery}" → "${sanitized}"`);
  }
  
  return {
    translatedPart: sanitized,
    language: 'other',
    dictHit: false,
    usedLLM: false
  };
}

/**
 * Build complete cleanSearch from input with new flow
 * @param {Object} input - CleanSearch input
 * @param {string} input.maker - Vehicle manufacturer
 * @param {string} input.model - Vehicle model  
 * @param {string} input.year - Vehicle year
 * @param {string} input.userQuery - User's part query
 * @param {string} [input.engine] - Engine code
 * @param {string} [input.subModel] - Sub-model/trim
 * @param {Object} [options] - Build options
 * @param {Function} [options.openaiTranslate] - OpenAI translation function
 * @param {boolean} [options.enableLogging=true] - Enable decision logging
 * @returns {Promise<Object>} CleanSearch result with metadata
 */
async function buildCleanSearch(input, options = {}) {
  const { openaiTranslate, enableLogging = true } = options;
  
  // Process user query through language detection and translation
  const queryResult = await processUserQuery(input.userQuery, { openaiTranslate, enableLogging });
  
  // Handle errors in query processing
  if (queryResult.error) {
    return {
      cleanSearch: '',
      error: queryResult.error,
      metadata: {
        language: queryResult.language,
        dictHit: queryResult.dictHit,
        usedLLM: queryResult.usedLLM
      }
    };
  }
  
  // Build cleanSearch with processed part
  const parts = {
    maker: input.maker,
    model: input.model,
    year: input.year,
    part: queryResult.translatedPart,
    engine: input.engine,
    subModel: input.subModel
  };
  
  const cleanSearch = buildCleanSearchString(parts);
  
  return {
    cleanSearch,
    parts,
    metadata: {
      language: queryResult.language,
      dictHit: queryResult.dictHit,
      usedLLM: queryResult.usedLLM,
      llmConfidence: queryResult.llmConfidence,
      originalQuery: input.userQuery,
      translatedPart: queryResult.translatedPart
    }
  };
}

module.exports = {
  buildCleanSearch,
  buildCleanSearchString,
  processUserQuery,
  sanitizePart,
  toAscii
};
