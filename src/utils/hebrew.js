/**
 * Hebrew Utilities - Detection and normalization for multilingual automotive queries
 *
 * Responsibilities:
 * - Detect Hebrew text in user queries and vehicle information
 * - Normalize Hebrew text for consistent processing
 * - Provide translation hints for OpenAI prompt construction
 * - Handle mixed Hebrew-English text scenarios
 * - Support RTL text processing requirements
 *
 * Architecture: Utils (stateless helpers)
 * Dependencies: None (pure JavaScript Unicode processing)
 * Used by: OpenAIManager (Stage 1 prompt construction)
 *
 * Character Ranges:
 * - Hebrew: U+0590–U+05FF (Hebrew block)
 * - Hebrew Presentation Forms: U+FB1D–U+FB4F
 * - Common mixed-language patterns in automotive context
 *
 * @module utils/hebrew
 */

// Hebrew Unicode character ranges
const HEBREW_RANGES = [
  [0x0590, 0x05FF], // Hebrew block
  [0xFB1D, 0xFB4F]  // Hebrew presentation forms
];

/**
 * Detect if text contains Hebrew characters
 * Used for prompt strategy selection and translation requirements
 * 
 * @param {string} text - Text to analyze for Hebrew content
 * @returns {boolean} True if Hebrew characters are detected
 * 
 * Detection Strategy:
 * - Check for Hebrew Unicode character ranges U+0590–U+05FF
 * - Quick regex-based detection for performance
 * - Handle mixed Hebrew-English text
 * - Return true on first Hebrew character found
 */
function hasHebrew(text) {
  if (!text || typeof text !== 'string') {
    return false;
  }
  
  // Hebrew Unicode ranges: U+0590–U+05FF (Hebrew), U+FB1D–U+FB4F (Hebrew Presentation Forms)
  const hebrewRegex = /[\u0590-\u05FF\uFB1D-\uFB4F]/;
  return hebrewRegex.test(text);
}

/**
 * Normalize Hebrew text for consistent processing
 * Handles common Hebrew text variations and formatting issues
 * 
 * @param {string} text - Hebrew text to normalize
 * @returns {string} Normalized Hebrew text
 * 
 * Normalization Steps:
 * - Trim and collapse multiple spaces
 * - Remove Hebrew nikud (diacritical marks) for consistent matching
 * - Preserve mixed Hebrew-English text
 * - Basic whitespace normalization
 */
function normalizeHebrew(text) {
  if (!text || typeof text !== 'string') {
    return text || '';
  }
  
  // Remove Hebrew nikud (vowel points) - U+05B0–U+05C7 range
  let normalized = text.replace(/[\u05B0-\u05C7]/g, '');
  
  // Normalize whitespace: trim and collapse multiple spaces
  normalized = normalized.replace(/\s+/g, ' ').trim();
  
  return normalized;
}

/**
 * Extract Hebrew and Latin text components
 * Separates Hebrew and non-Hebrew text for translation processing
 * 
 * @param {string} text - Mixed-language text to analyze
 * @returns {Object} Separated text components
 * @returns {string} returns.hebrew - Hebrew text portions
 * @returns {string} returns.latin - Latin text portions (English, numbers)
 * @returns {string} returns.mixed - Original mixed text
 * @returns {boolean} returns.hasHebrew - Whether Hebrew was detected
 * @returns {number} returns.hebrewRatio - Ratio of Hebrew to total characters
 * 
 * TODO: Implement text component separation for translation hints
 */
function separateTextComponents(text) {
  if (!text || typeof text !== 'string') {
    return {
      hebrew: '',
      latin: '',
      mixed: text || '',
      hasHebrew: false,
      hebrewRatio: 0
    };
  }
  
  // TODO: Implement text component separation:
  // 1. Scan text character by character
  // 2. Classify characters as Hebrew, Latin, numbers, punctuation
  // 3. Extract Hebrew character sequences
  // 4. Extract Latin/English character sequences
  // 5. Calculate Hebrew ratio for translation strategy
  // 6. Preserve word boundaries and context
  
  const hebrewDetected = hasHebrew(text);
  return {
    hebrew: hebrewDetected ? text : '', // Placeholder
    latin: hebrewDetected ? '' : text,  // Placeholder
    mixed: text,
    hasHebrew: hebrewDetected,
    hebrewRatio: hebrewDetected ? 0.5 : 0 // Placeholder
  };
}

/**
 * Generate translation hint for OpenAI prompts
 * Provides context for Hebrew-to-English translation in automotive context
 * 
 * @param {string} hebrewText - Hebrew text to provide translation context for
 * @param {Object} [context] - Additional context for translation hints
 * @param {string} [context.domain='automotive'] - Domain context for translation
 * @param {boolean} [context.includeTransliteration=true] - Include phonetic hints
 * @returns {string} Translation hint text for OpenAI prompts
 * 
 * Translation Strategies:
 * - Automotive parts terminology (common Hebrew car parts names)
 * - Phonetic transliteration hints for technical terms
 * - Context preservation (keep English brand names, model numbers)
 * - Cultural adaptation (Israeli automotive market specifics)
 * 
 * TODO: Implement automotive-focused translation hints
 */
function generateTranslationHint(hebrewText, context = {}) {
  const { domain = 'automotive', includeTransliteration = true } = context;
  
  if (!hebrewText || !hasHebrew(hebrewText)) {
    return '';
  }
  
  // TODO: Implement translation hint generation:
  // 1. Identify automotive terminology patterns
  // 2. Generate domain-specific translation context
  // 3. Include transliteration hints for technical terms
  // 4. Provide cultural context (Israeli market specifics)
  // 5. Format as instructional text for OpenAI prompts
  // 6. Handle mixed Hebrew-English automotive terms
  
  return `[Hebrew automotive text detected - provide Hebrew original + English translation in 'translated' field]`;
}

/**
 * Validate Hebrew text for OEM prompt inclusion
 * Ensures Hebrew text is appropriate for automotive parts context
 * 
 * @param {string} text - Hebrew text to validate
 * @returns {Object} Validation result with recommendations
 * @returns {boolean} returns.isValid - Whether text passes validation
 * @returns {string} returns.normalized - Normalized version of text
 * @returns {string[]} returns.issues - Array of validation issues found
 * @returns {string[]} returns.recommendations - Suggested improvements
 * 
 * Validation Checks:
 * - Text length appropriate for automotive queries (not too long/short)
 * - Contains meaningful content (not just punctuation)
 * - Appropriate character distribution (not corrupted encoding)
 * - Automotive context relevance (avoid non-automotive Hebrew)
 * 
 * TODO: Implement Hebrew text validation for OEM context
 */
function validateHebrewForOem(text) {
  // TODO: Implement Hebrew validation:
  // 1. Check text length bounds (5-200 characters typical)
  // 2. Validate character distribution (avoid encoding issues)
  // 3. Check for meaningful content (not just punctuation/spaces)
  // 4. Apply automotive domain filters (avoid inappropriate content)
  // 5. Normalize text and suggest improvements
  // 6. Return structured validation result
  
  return {
    isValid: true,
    normalized: normalizeHebrew(text),
    issues: [],
    recommendations: []
  };
}

/**
 * Create RTL-aware text formatting for logging and debugging
 * Handles Hebrew text display in logs without breaking formatting
 * 
 * @param {string} text - Hebrew text to format for logging
 * @param {Object} [options] - Formatting options
 * @param {boolean} [options.preserveRtl=false] - Preserve RTL markers
 * @param {number} [options.maxLength=100] - Maximum text length for logs
 * @returns {string} Formatted text suitable for logging
 * 
 * TODO: Implement RTL-aware formatting for development and debugging
 */
function formatForLogging(text, options = {}) {
  const { preserveRtl = false, maxLength = 100 } = options;
  
  if (!text || !hasHebrew(text)) {
    return text;
  }
  
  // TODO: Implement RTL-aware logging format:
  // 1. Add RTL/LTR directional markers if preserveRtl
  // 2. Truncate text to maxLength with Hebrew-aware breaks
  // 3. Escape special characters that break log formatting
  // 4. Add Hebrew detection indicator for debugging
  // 5. Handle mixed Hebrew-English text properly
  
  return text.length > maxLength 
    ? `${text.substring(0, maxLength)}... [Hebrew:${hasHebrew(text)}]`
    : `${text} [Hebrew:${hasHebrew(text)}]`;
}

module.exports = {
  hasHebrew,
  normalizeHebrew,
  separateTextComponents,
  generateTranslationHint,
  validateHebrewForOem,
  formatForLogging
};
