// /**
//  * Enhanced CleanSearch Builder - New flow with language detection and dictionary lookup
//  *
//  * Responsibilities:
//  * - Detect language of userQuery (Hebrew vs English)
//  * - Use fixed dictionary for common Hebrew terms
//  * - Fallback to OpenAI for complex Hebrew phrases
//  * - Build cleanSearch with correct order: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
//  * - Ensure ASCII-only output with proper sanitization
//  * - Log language detection and translation decisions
//  *
//  * Architecture: Utils (stateless, deterministic helpers)
//  * Dependencies: partsDictionary, lang, OpenAIManager (for LLM fallback)
//  * Used by: Controllers and Managers for cleanSearch generation
//  *
//  * @module utils/cleanSearchBuilder
//  */

// const { translateFromDict } = require('./partsDictionary');
// const { detectLanguage, isGenericTerm, normalizeText } = require('./lang');

// // Helper: collapse spaces only (no filtering/sanitization)
// function collapseSpaces(s) {
//   return String(s ?? '').replace(/\s+/g, ' ').trim();
// }

// /**
//  * Forbidden tokens that should not appear in the part field
//  */
// const FORBIDDEN_TOKENS = new Set([
//   // English forbidden terms
//   'genuine', 'oem', 'original', 'parts', 'part', 'for', 'replacement',
//   'item', 'component', 'accessory', 'thing', 'stuff', 'car', 'auto', 'vehicle',
//   // Hebrew equivalents
//   'מקורי', 'חלפים', 'חלקים', 'עבור', 'דבר', 'דברים'
// ]);

// /**
//  * Known automotive brands for filtering from part field
//  * (Token-exact matching only; no substring matching)
//  */
// const KNOWN_MAKERS = [
//   'TOYOTA', 'HONDA', 'FORD', 'CHEVROLET', 'NISSAN', 'HYUNDAI', 'KIA',
//   'BMW', 'MERCEDES', 'AUDI', 'VOLKSWAGEN', 'VOLVO', 'SUBARU', 'MAZDA',
//   'LEXUS', 'ACURA', 'INFINITI', 'CADILLAC', 'BUICK', 'GMC', 'DODGE',
//   'CHRYSLER', 'JEEP', 'RAM', 'FIAT', 'ALFA ROMEO', 'PEUGEOT', 'CITROEN',
//   'RENAULT', 'SEAT', 'SKODA', 'MITSUBISHI', 'SUZUKI', 'ISUZU', 'DAIHATSU'
// ];

// // Precompute brand tokens for exact equality checks
// const BRAND_TOKENS = new Set(
//   KNOWN_MAKERS.flatMap(b => b.split(/\s+/)).map(t => t.toUpperCase())
// );

// /**
//  * Convert text to ASCII-only characters
//  * @param {string} text - Input text
//  * @returns {string} ASCII-only text
//  */
// function toAscii(text) {
//   if (!text || typeof text !== 'string') return '';
//   return text.replace(/[^\x20-\x7E]/g, '').trim();
// }

// /**
//  * Produce a "raw-clean" version: ASCII, keep spaces, alphanumerics only
//  * @param {string} text
//  * @returns {string}
//  */
// function rawClean(text) {
//   return toAscii(String(text || '')).toLowerCase().replace(/[^a-z0-9\s]/gi, '').replace(/\s+/g, ' ').trim();
// }

// /**
//  * Sanitize part field by removing forbidden tokens and brand names.
//  * Supports modes:
//  *  - 'strict'  : original behavior but without substring brand matches
//  *  - 'lenient' : used for LLM outputs; keeps more, never blocks by overzealous rules
//  *
//  * @param {string} part - Part name to sanitize
//  * @param {string} maker - Vehicle maker to exclude from part
//  * @param {string} model - Vehicle model to exclude from part
//  * @param {Object} [opts]
//  * @param {'strict'|'lenient'} [opts.mode='strict']
//  * @returns {string} Sanitized part name (may be empty; caller decides fallback)
//  */
// function sanitizePart(part, maker = '', model = '', opts = {}) {
//   const mode = opts.mode || 'strict';

//   if (!part || typeof part !== 'string') return '';

//   const base = rawClean(part); // already ascii, lower, trimmed, alphanum+spaces
//   if (!base) return '';

//   const words = base.split(/\s+/);
//   const upperModel = toAscii(model).toUpperCase().trim();
//   const makerFirstToken = (toAscii(maker).toUpperCase().trim().split(/\s+/)[0]) || '';

//   const cleanWords = [];

//   for (const w of words) {
//     if (!w) continue;

//     const upper = w.toUpperCase();

//     // 1) Filter trivially empty/short (not needed here; base already cleaned)

//     // 2) Forbidden tokens (applies to both modes)
//     if (FORBIDDEN_TOKENS.has(w)) continue;

//     // 3) Brand token filter (EXACT equality by token; never substring)
//     if (BRAND_TOKENS.has(upper)) continue;

//     // 4) Maker/model exact token checks
//     if (makerFirstToken && upper === makerFirstToken) continue;
//     if (upperModel && upper === upperModel) continue;

//     // 5) Years (YYYY)
//     if (/^\d{4}$/.test(w)) continue;

//     // 6) Engine-like codes
//     if (/^[A-Z]\d[A-Z]{1,3}$/i.test(w)) continue;
//     if (/^\d{3}A\d{4}$/i.test(w)) continue;

//     // In 'strict' mode we keep existing behavior (above filters are enough).
//     // In 'lenient' mode we do not add extra reasons to exclude; the above are the only drops.
//     cleanWords.push(w);
//   }

//   return cleanWords.join(' ').trim();
// }

// /**
//  * Build canonical cleanSearch string with correct order
//  * Template: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
//  * @param {Object} parts - Vehicle parts object
//  * @param {string} parts.maker - Vehicle manufacturer
//  * @param {string} parts.model - Vehicle model
//  * @param {string|number} parts.year - Vehicle year
//  * @param {string} parts.part - English part name
//  * @param {string} [parts.engine] - Engine code (optional)
//  * @param {string} [parts.subModel] - Sub-model/trim (optional)
//  * @returns {string} Canonical cleanSearch string
//  */
// function buildCleanSearchString(parts) {
//   // Use verbatim (ASCII upper for maker/model/year is fine), but DO NOT sanitize 'part'
//   const maker = toAscii(parts.maker || '').toUpperCase().trim();
//   const model = toAscii(parts.model || '').toUpperCase().trim();
//   const year = toAscii(String(parts.year || '')).trim();
//   const rawPart = parts.part ?? '';
//   const part = collapseSpaces(String(rawPart)); // only collapse spaces/trim
//   const engine = parts.engine ? toAscii(String(parts.engine)).trim() : '';
//   const subModel = parts.subModel ? toAscii(String(parts.subModel)).trim() : '';

//   const tokens = [maker, model, year];
//   if (part) tokens.push(part);
//   if (engine) tokens.push(engine);
//   if (subModel) tokens.push(subModel);

//   return tokens.join(' ').replace(/\s+/g, ' ').trim();
// }

// /**
//  * Process user query through language detection and translation flow
//  * @param {string} userQuery - Original user query
//  * @param {Object} options - Processing options
//  * @param {Function} [options.openaiTranslate] - OpenAI translation function (text) => { translated, confidence? }
//  * @param {boolean} [options.enableLogging=true] - Enable decision logging
//  * @returns {Promise<Object>} Translation result with metadata
//  */
// async function processUserQuery(userQuery, options = {}) {
//   const { openaiTranslate, enableLogging = true } = options;
//   const warnings = [];

//   const normalizedQuery = normalizeText(userQuery);
//   if (enableLogging) {
//     console.log('[CSB.processUserQuery] input:', { userQuery, normalizedQuery });
//   }

//   if (!normalizedQuery) {
//     return {
//       translatedPart: '',
//       language: 'other',
//       dictHit: false,
//       usedLLM: false,
//       warnings,
//       error: 'Empty query'
//     };
//   }

//   // Check for generic terms early
//   // if (isGenericTerm(normalizedQuery)) {
//   //   return {
//   //     translatedPart: '',
//   //     language: detectLanguage(normalizedQuery),
//   //     dictHit: false,
//   //     usedLLM: false,
//   //     warnings,
//   //     error: 'Generic term - please specify a concrete part (e.g., "oil filter", "brake pads")'
//   //   };
//   // }

//   const language = detectLanguage(normalizedQuery);

//   // English/ASCII input → no sanitization
//   if (language === 'en') {
//     const part = collapseSpaces(normalizedQuery);
//     if (enableLogging) console.log(`[LANG] English detected; part="${part}"`);
//     return { translatedPart: part, language: 'en', dictHit: false, usedLLM: false, warnings };
//   }

//   // Hebrew input
//   if (language === 'he') {
//     // 1) Dictionary
//     const dictTranslation = translateFromDict(normalizedQuery);
//     if (dictTranslation) {
//       if (enableLogging) console.log(`[DICT-HIT] "${normalizedQuery}" -> "${dictTranslation}"`);
//       return {
//         translatedPart: collapseSpaces(dictTranslation), // no filtering
//         language: 'he',
//         dictHit: true,
//         usedLLM: false,
//         warnings
//       };
//     }

//     // 2) LLM fallback (no sanitization)
//     if (openaiTranslate && typeof openaiTranslate === 'function') {
//       try {
//         if (enableLogging) console.log(`[LLM-FALLBACK] dict miss; calling OpenAI for "${normalizedQuery}"`);
//         const llmResult = await openaiTranslate(normalizedQuery);
//         if (enableLogging) console.log('[LLM-RAW-RESULT]', JSON.stringify(llmResult, null, 2));

//         const raw = llmResult?.translated ?? llmResult?.cleanSearch ?? llmResult ?? '';
//         const part = collapseSpaces(String(raw));
//         if (enableLogging) console.log(`[LLM-SUCCESS] part="${part}"`);
//         return {
//           translatedPart: part,
//           language: 'he',
//           dictHit: false,
//           usedLLM: true,
//           llmConfidence: llmResult?.confidence,
//           warnings
//         };
//       } catch (error) {
//         if (enableLogging) console.error(`[LLM-ERROR] "${normalizedQuery}" -> ${error?.message}`);
//         // Even on error, do not block; return original as "best effort"
//         return {
//           translatedPart: collapseSpaces(normalizedQuery),
//           language: 'he',
//           dictHit: false,
//           usedLLM: false,
//           llmConfidence: 0.0,
//           warning: 'LLM translation failed; using original query',
//           warnings
//         };
//       }
//     }

//     // 3) No LLM available - pass through original
//     if (enableLogging) console.log(`[DICT-MISS][NO-LLM] pass-through "${normalizedQuery}"`);
//     return {
//       translatedPart: collapseSpaces(normalizedQuery),
//       language: 'he',
//       dictHit: false,
//       usedLLM: false,
//       warnings
//     };
//   }

//   // Other languages → pass through with space collapse
//   const sanitized = collapseSpaces(normalizedQuery);
//   if (enableLogging) console.log(`[OTHER-LANG] passthrough part="${sanitized}"`);
//   return { translatedPart: sanitized, language: 'other', dictHit: false, usedLLM: false, warnings };
// }

// /**
//  * Build complete cleanSearch from input with new flow
//  * @param {Object} input - CleanSearch input
//  * @param {string} input.maker - Vehicle manufacturer
//  * @param {string} input.model - Vehicle model
//  * @param {string|number} input.year - Vehicle year
//  * @param {string} input.userQuery - User's part query
//  * @param {string} [input.engine] - Engine code
//  * @param {string} [input.subModel] - Sub-model/trim
//  * @param {Object} [options] - Build options
//  * @param {Function} [options.openaiTranslate] - OpenAI translation function
//  * @param {boolean} [options.enableLogging=true] - Enable decision logging
//  * @returns {Promise<Object>} CleanSearch result with metadata
//  */
// async function buildCleanSearch(input, options = {}) {
//   const { openaiTranslate, enableLogging = true } = options;

//   const queryResult = await processUserQuery(input.userQuery, { openaiTranslate, enableLogging });
//   // Do not abort on errors; always continue with best-effort part (possibly original)

//   const parts = {
//     maker: input.maker,
//     model: input.model,
//     year: input.year,
//     part: queryResult.translatedPart, // verbatim (only space collapse already applied)
//     engine: input.engine,
//     subModel: input.subModel
//   };

//   const cleanSearch = buildCleanSearchString(parts);
//   if (enableLogging) console.log('[BUILD-CLEANSEARCH]', { parts, cleanSearch, meta: {
//     language: queryResult.language,
//     dictHit: queryResult.dictHit,
//     usedLLM: queryResult.usedLLM,
//     llmConfidence: queryResult.llmConfidence,
//     originalQuery: input.userQuery
//   }});

//   return {
//     cleanSearch,
//     parts,
//     metadata: {
//       language: queryResult.language,
//       dictHit: queryResult.dictHit,
//       usedLLM: queryResult.usedLLM,
//       llmConfidence: queryResult.llmConfidence,
//       originalQuery: input.userQuery,
//       translatedPart: queryResult.translatedPart,
//       warnings: queryResult.warnings || []
//     }
//   };
// }

// module.exports = {
//   buildCleanSearch,
//   buildCleanSearchString,
//   processUserQuery,
//   sanitizePart,
//   toAscii
// };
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

const { translateFromDict } = require('./partsDictionary');
const { detectLanguage, isGenericTerm, normalizeText } = require('./lang');

// Helper: collapse spaces only (no filtering/sanitization)
function collapseSpaces(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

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
 * (Token-exact matching only; no substring matching)
 */
const KNOWN_MAKERS = [
  'TOYOTA', 'HONDA', 'FORD', 'CHEVROLET', 'NISSAN', 'HYUNDAI', 'KIA',
  'BMW', 'MERCEDES', 'AUDI', 'VOLKSWAGEN', 'VOLVO', 'SUBARU', 'MAZDA',
  'LEXUS', 'ACURA', 'INFINITI', 'CADILLAC', 'BUICK', 'GMC', 'DODGE',
  'CHRYSLER', 'JEEP', 'RAM', 'FIAT', 'ALFA ROMEO', 'PEUGEOT', 'CITROEN',
  'RENAULT', 'SEAT', 'SKODA', 'MITSUBISHI', 'SUZUKI', 'ISUZU', 'DAIHATSU'
];

// Precompute brand tokens for exact equality checks
const BRAND_TOKENS = new Set(
  KNOWN_MAKERS.flatMap(b => b.split(/\s+/)).map(t => t.toUpperCase())
);

/**
 * Convert text to ASCII-only characters
 * @param {string} text - Input text
 * @returns {string} ASCII-only text
 */
function toAscii(text) {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/[^\x20-\x7E]/g, '').trim();
}

/**
 * Produce a "raw-clean" version: ASCII, keep spaces, alphanumerics only
 * @param {string} text
 * @returns {string}
 */
function rawClean(text) {
  return toAscii(String(text || '')).toLowerCase().replace(/[^a-z0-9\s]/gi, '').replace(/\s+/g, ' ').trim();
}

/**
 * Sanitize part field by removing forbidden tokens and brand names.
 * Supports modes:
 *  - 'strict'  : original behavior but without substring brand matches
 *  - 'lenient' : used for LLM outputs; keeps more, never blocks by overzealous rules
 *
 * @param {string} part - Part name to sanitize
 * @param {string} maker - Vehicle maker to exclude from part
 * @param {string} model - Vehicle model to exclude from part
 * @param {Object} [opts]
 * @param {'strict'|'lenient'} [opts.mode='strict']
 * @returns {string} Sanitized part name (may be empty; caller decides fallback)
 */
function sanitizePart(part, maker = '', model = '', opts = {}) {
  const mode = opts.mode || 'strict';

  if (!part || typeof part !== 'string') return '';

  const base = rawClean(part); // already ascii, lower, trimmed, alphanum+spaces
  if (!base) return '';

  const words = base.split(/\s+/);
  const upperModel = toAscii(model).toUpperCase().trim();
  const makerFirstToken = (toAscii(maker).toUpperCase().trim().split(/\s+/)[0]) || '';

  const cleanWords = [];

  for (const w of words) {
    if (!w) continue;

    const upper = w.toUpperCase();

    // 2) Forbidden tokens (applies to both modes)
    if (FORBIDDEN_TOKENS.has(w)) continue;

    // 3) Brand token filter (EXACT equality by token; never substring)
    if (BRAND_TOKENS.has(upper)) continue;

    // 4) Maker/model exact token checks
    if (makerFirstToken && upper === makerFirstToken) continue;
    if (upperModel && upper === upperModel) continue;

    // 5) Years (YYYY)
    if (/^\d{4}$/.test(w)) continue;

    // 6) Engine-like codes
    if (/^[A-Z]\d[A-Z]{1,3}$/i.test(w)) continue;
    if (/^\d{3}A\d{4}$/i.test(w)) continue;

    cleanWords.push(w);
  }

  return cleanWords.join(' ').trim();
}

/**
 * Build canonical cleanSearch string with correct order
 * Template: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
 * @param {Object} parts - Vehicle parts object
 * @param {string} parts.maker - Vehicle manufacturer
 * @param {string} parts.model - Vehicle model
 * @param {string|number} parts.year - Vehicle year
 * @param {string} parts.part - English part name
 * @param {string} [parts.engine] - Engine code (optional)
 * @param {string} [parts.subModel] - Sub-model/trim (optional)
 * @returns {string} Canonical cleanSearch string
 */
function buildCleanSearchString(parts) {
  // Use verbatim (ASCII upper for maker/model/year is fine), but DO NOT sanitize 'part'
  const maker = toAscii(parts.maker || '').toUpperCase().trim();
  const model = toAscii(parts.model || '').toUpperCase().trim();
  const year = toAscii(String(parts.year || '')).trim();
  const rawPart = parts.part ?? '';
  const part = collapseSpaces(String(rawPart)); // only collapse spaces/trim
  const engine = parts.engine ? toAscii(String(parts.engine)).trim() : '';
  const subModel = parts.subModel ? toAscii(String(parts.subModel)).trim() : '';

  const tokens = [maker, model, year];
  if (part) tokens.push(part);
  if (engine) tokens.push(engine);
  if (subModel) tokens.push(subModel);

  return tokens.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Process user query through language detection and translation flow
 * @param {string} userQuery - Original user query
 * @param {Object} options - Processing options
 * @param {Function} [options.openaiTranslate] - OpenAI translation function (text) => { translated, confidence? }
 * @param {boolean} [options.enableLogging=true] - Enable decision logging
 * @returns {Promise<Object>} Translation result with metadata
 */
async function processUserQuery(userQuery, options = {}) {
  const { openaiTranslate, enableLogging = true } = options;

  
  const warnings = [];

  const normalizedQuery = normalizeText(userQuery);
  const partNorm = normalizedQuery;
  
  // [BP4] Log normalized query
  console.log('[BP4] normalizedQuery', { partNorm });
  
  if (enableLogging) {
    console.log('[CSB.processUserQuery] input:', { userQuery, normalizedQuery });
  }

  if (!normalizedQuery) {
    return {
      translatedPart: '',
      language: 'other',
      dictHit: false,
      usedLLM: false,
      warnings,
      error: 'Empty query'
    };
  }

  const language = detectLanguage(normalizedQuery);

  // English/ASCII input → no sanitization
  if (language === 'en') {
    const part = collapseSpaces(normalizedQuery);
    if (enableLogging) console.log(`[LANG] English detected; part="${part}"`);
    return { translatedPart: part, language: 'en', dictHit: false, usedLLM: false, warnings };
  }

  // Hebrew input
  if (language === 'he') {
    // 1) Dictionary
    const dictTranslation = translateFromDict(normalizedQuery);
    if (dictTranslation) {
      if (enableLogging) console.log(`[DICT-HIT] "${normalizedQuery}" -> "${dictTranslation}"`);
      return {
        translatedPart: collapseSpaces(dictTranslation), // no filtering
        language: 'he',
        dictHit: true,
        usedLLM: false,
        warnings
      };
    }

    // 2) LLM fallback (no sanitization)
    if (openaiTranslate && typeof openaiTranslate === 'function') {
      try {
        // [BP5] Log decision to use LLM fallback
        const hasHebrew = /[\u0590-\u05FF]/.test(normalizedQuery);
        console.log('[BP5] considering LLM fallback', { 
          dictHit: false, 
          hasHebrew: true, 
          partNorm 
        });
        
        if (enableLogging) console.log(`[LLM-FALLBACK] dict miss; calling OpenAI for "${normalizedQuery}"`);
        const llmResult = await openaiTranslate(normalizedQuery);
        
        // [BP6] Log LLM result
        console.log('[BP6] LLM result', { 
          before: partNorm, 
          translated: llmResult?.translated, 
          language: llmResult?.language, 
          usedLLM: llmResult?.usedLLM, 
          typeofTranslated: typeof llmResult?.translated 
        });
        
        if (enableLogging) console.log('[LLM-RAW-RESULT]', JSON.stringify(llmResult, null, 2));

        // IMPORTANT: treat empty string as "missing" so we can fall back to cleanSearch
        const primary = (llmResult && typeof llmResult.translated === 'string' && llmResult.translated.trim().length > 0)
          ? llmResult.translated
          : null;
        const secondary = (llmResult && typeof llmResult.cleanSearch === 'string' && llmResult.cleanSearch.trim().length > 0)
          ? llmResult.cleanSearch
          : null;

        const raw = primary ?? secondary ?? llmResult ?? '';
        const part = collapseSpaces(String(raw));
        if (enableLogging) console.log(`[LLM-SUCCESS] part="${part}"`);
        return {
          translatedPart: part,
          language: 'he',
          dictHit: false,
          usedLLM: true,
          llmConfidence: llmResult?.confidence,
          warnings
        };
      } catch (error) {
        if (enableLogging) console.error(`[LLM-ERROR] "${normalizedQuery}" -> ${error?.message}`);
        // Even on error, do not block; return original as "best effort"
        return {
          translatedPart: collapseSpaces(normalizedQuery),
          language: 'he',
          dictHit: false,
          usedLLM: false,
          llmConfidence: 0.0,
          warning: 'LLM translation failed; using original query',
          warnings
        };
      }
    }

    // 3) No LLM available - pass through original
    if (enableLogging) console.log(`[DICT-MISS][NO-LLM] pass-through "${normalizedQuery}"`);
    return {
      translatedPart: collapseSpaces(normalizedQuery),
      language: 'he',
      dictHit: false,
      usedLLM: false,
      warnings
    };
  }

  // Other languages → pass through with space collapse
  const sanitized = collapseSpaces(normalizedQuery);
  if (enableLogging) console.log(`[OTHER-LANG] passthrough part="${sanitized}"`);
  return { translatedPart: sanitized, language: 'other', dictHit: false, usedLLM: false, warnings };
}

/**
 * Build complete cleanSearch from input with new flow
 * @param {Object} input - CleanSearch input
 * @param {string} input.maker - Vehicle manufacturer
 * @param {string} input.model - Vehicle model
 * @param {string|number} input.year - Vehicle year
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

  const queryResult = await processUserQuery(input.userQuery, { openaiTranslate, enableLogging });
  // Do not abort on errors; always continue with best-effort part (possibly original)

  // Compute final part: prefer translated if present and non-empty
  const partEn = (queryResult.translatedPart && queryResult.translatedPart.length > 0)
    ? queryResult.translatedPart
    : normalizeText(input.userQuery);
  
  const parts = {
    maker: input.maker,
    model: input.model,
    year: input.year,
    part: partEn,
    engine: input.engine,
    subModel: input.subModel
  };

  const cleanSearch = buildCleanSearchString(parts);
  
  // [BP8] Log final part and cleanSearch
  console.log('[BP8] translateHebrew output applied', { partEn, cleanSearch });
  
  if (enableLogging) console.log('[BUILD-CLEANSEARCH]', { parts, cleanSearch, meta: {
    language: queryResult.language,
    dictHit: queryResult.dictHit,
    usedLLM: queryResult.usedLLM,
    llmConfidence: queryResult.llmConfidence,
    originalQuery: input.userQuery
  }});

  return {
    cleanSearch,
    parts,
    translated: queryResult.usedLLM ? partEn : null,
    telemetry: {
      fallbackUsed: !!queryResult.usedLLM,
      dictHit: queryResult.dictHit ?? false,
      language: queryResult.language ?? 'unknown'
    },
    metadata: {
      language: queryResult.language,
      dictHit: queryResult.dictHit,
      usedLLM: queryResult.usedLLM,
      llmConfidence: queryResult.llmConfidence,
      originalQuery: input.userQuery,
      translatedPart: queryResult.translatedPart,
      warnings: queryResult.warnings || []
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
