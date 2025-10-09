/**
 * Language Detection - Detect Hebrew vs English/ASCII text
 * 
 * Responsibilities:
 * - Identify Hebrew characters in user queries
 * - Detect English/ASCII text for direct processing
 * - Provide simple heuristics for language-based flow control
 * - Support cleanSearch language routing decisions
 * 
 * Architecture: Utils (stateless, deterministic helpers)
 * Dependencies: None (no IO, no state, no environment reads)
 * Used by: cleanSearch flow for language-based routing
 * 
 * @module utils/lang
 */

/**
 * Hebrew Unicode range: U+0590 to U+05FF
 * Includes Hebrew letters, vowel points, and punctuation
 */
const HEBREW_UNICODE_RANGE = /[\u0590-\u05FF]/;

/**
 * ASCII printable range: U+0020 to U+007F
 * Covers English letters, numbers, basic punctuation, spaces
 */
const ASCII_PRINTABLE_RANGE = /^[\x00-\x7F]+$/;

/**
 * Check if text contains Hebrew characters
 * @param {string} text - Text to check for Hebrew
 * @returns {boolean} True if text contains Hebrew characters
 */
function isHebrew(text) {
  if (!text || typeof text !== 'string') {
    return false;
  }
  
  return HEBREW_UNICODE_RANGE.test(text);
}

/**
 * Check if text is English (ASCII-only characters)
 * Primary function for language detection per tools/BackendArchitecture.md
 * @param {string} text - Text to check for English
 * @returns {boolean} True if text contains only ASCII printable characters
 */
function isEnglish(text) {
  if (!text || typeof text !== 'string') {
    return false;
  }
  
  return ASCII_PRINTABLE_RANGE.test(text.trim());
}

/**
 * Alias for isEnglish - kept for backward compatibility
 * @param {string} text - Text to check for ASCII
 * @returns {boolean} True if text contains only ASCII characters
 * @deprecated Use isEnglish instead
 */
function isEnglishLikely(text) {
  return isEnglish(text);
}

/**
 * Detect primary language of text (simple heuristic)
 * @param {string} text - Text to analyze
 * @returns {string} Language code: 'he' | 'en' | 'other'
 */
function detectLanguage(text) {
  if (!text || typeof text !== 'string') {
    return 'other';
  }
  
  const trimmedText = text.trim();
  
  if (isHebrew(trimmedText)) {
    return 'he';
  }
  
  if (isEnglishLikely(trimmedText)) {
    return 'en';
  }
  
  return 'other';
}

/**
 * Check if text is likely a generic/meaningless term
 * @param {string} text - Text to check
 * @returns {boolean} True if text appears to be generic
 */
function isGenericTerm(text) {
  if (!text || typeof text !== 'string') {
    return true;
  }
  
  const cleanText = text.trim().toLowerCase();
  
  // Empty or too short
  if (cleanText.length < 2) {
    return true;
  }
  
  // English generic terms
  const englishGeneric = [
    'part', 'parts', 'item', 'items', 'component', 'components',
    'accessory', 'accessories', 'thing', 'stuff', 'piece', 'pieces'
  ];
  
  // Hebrew generic terms
  const hebrewGeneric = [
    'חלק', 'חלקים', 'חלפים', 'דבר', 'דברים', 'פריט', 'פריטים'
  ];
  
  return englishGeneric.includes(cleanText) || hebrewGeneric.includes(cleanText);
}

/**
 * Normalize text for language processing (trim, basic cleanup)
 * @param {string} text - Text to normalize
 * @returns {string} Normalized text
 */
function normalizeText(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  return text.trim();
}

module.exports = {
  isEnglish,         // Primary function per architecture
  isHebrew,
  isEnglishLikely,   // Deprecated alias
  detectLanguage,
  isGenericTerm,
  normalizeText
};
