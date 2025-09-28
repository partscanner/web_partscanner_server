/**
 * Parts Dictionary - Fixed Hebrew to English translations for car parts
 * 
 * Responsibilities:
 * - Provide exact Hebrew-to-English mappings for common car parts
 * - Enable deterministic translations without LLM calls for known terms
 * - Support both singular and plural forms
 * - Return null for non-matching terms to trigger LLM fallback
 * 
 * Architecture: Utils (stateless, deterministic helpers)
 * Dependencies: None (no IO, no state, no environment reads)
 * Used by: cleanSearch flow for Hebrew term detection and translation
 * 
 * @module utils/partsDictionary
 */

/**
 * Fixed Hebrew → English dictionary for common car parts
 * Keys are Hebrew terms (exact match required)
 * Values are lowercase English part names (no generic terms)
 */
const HE_EN_DICTIONARY = {
  // Filters
  "פילטרים": "filters",
  "פילטר": "filter",
  "מסנן": "filter",
  "מסננים": "filters",
  "מסנן שמן": "oil filter",
  "פילטר שמן": "oil filter",
  "פילטר אוויר": "air filter",
  "מסנן אוויר": "air filter",
  "פילטר דלק": "fuel filter",
  "מסנן דלק": "fuel filter",
  
  // Brakes
  "רפידות בלם": "brake pads",
  "בלמים": "brakes",
  "בלם": "brake",
  "דיסקי בלם": "brake discs",
  "דיסקים": "discs",
  "רפידות": "pads",
  
  // Engine & Transmission
  "מצמדים": "clutches",
  "מצמד": "clutch",
  "מנוע": "engine",
  "מערכת הילוכים": "transmission",
  "גיר": "gear",
  "גירים": "gears",
  
  // Electrical
  "חשמל": "electrical",
  "מצבר": "battery",
  "מצברים": "batteries",
  "פנסים": "headlights",
  "פנס": "headlight",
  "נורות": "bulbs",
  "נורה": "bulb",
  
  // Body & Interior
  "צמיגים": "tires",
  "צמיג": "tire",
  "גלגלים": "wheels",
  "גלגל": "wheel",
  "פליטה": "exhaust",
  "פנים": "interior",
  "רכב": "body",
  "מושבים": "seats",
  "מושב": "seat",
  
  // Cooling & Fluids
  "קירור": "cooling",
  "רדיאטור": "radiator",
  "משאבת מים": "water pump",
  "משאבת שמן": "oil pump",
  "משאבה": "pump",
  "שמן": "oil",
  "שמנים": "oils",
  "נוזלים": "fluids",
  "נוזל": "fluid"
};

/**
 * Translate Hebrew term to English using fixed dictionary
 * @param {string} query - Hebrew query to translate
 * @returns {string|null} English translation if exact match found, null otherwise
 */
function translateFromDict(query) {
  if (!query || typeof query !== 'string') {
    return null;
  }
  
  const key = query.trim();
  return HE_EN_DICTIONARY[key] || null;
}

/**
 * Check if a term exists in the Hebrew dictionary (for validation)
 * @param {string} query - Query to check
 * @returns {boolean} True if term exists in dictionary
 */
function isInDictionary(query) {
  if (!query || typeof query !== 'string') {
    return false;
  }
  
  const key = query.trim();
  return HE_EN_DICTIONARY.hasOwnProperty(key);
}

/**
 * Get all Hebrew keys for debugging/testing purposes
 * @returns {string[]} Array of all Hebrew keys in dictionary
 */
function getAllHebrewKeys() {
  return Object.keys(HE_EN_DICTIONARY);
}

module.exports = {
  HE_EN_DICTIONARY,
  translateFromDict,
  isInDictionary,
  getAllHebrewKeys
};
