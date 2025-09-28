/**
 * Clean Search Prompt Builder - Generate prompts for OpenAI clean search queries
 * 
 * Responsibilities:
 * - Build system and user prompts for clean search generation
 * - Create structured prompts for vehicle + user query translation
 * - Handle Hebrew to English translation within prompts
 * - Generate format-constrained outputs (ASCII/English only)
 * - NO VIN processing or OEM extraction (privacy-first design)
 * 
 * Architecture: Prompts (pure helpers)
 * Dependencies: None (no IO, no state, no environment reads)
 * Used by: OpenAIManager (cleanSearch strategy)
 * 
 * @module prompts/cleanSearchPrompt
 */

/**
 * Build system prompt for clean search generation
 * @returns {string} System prompt for OpenAI
 */
function buildSystemPrompt() {
  return `You are a CleanSearch builder for car parts marketplaces.

CRITICAL: Translate ONLY userQuery (the car part). Do NOT translate/modify maker, model, year, engine, subModel - these are already in English.

Inputs: maker, model, year, subModel (optional), engine (optional), userQuery (Hebrew/English part name).

HARD RULES:
- Output ASCII-only characters (no Unicode, emojis, or special chars beyond basic punctuation)
- Return ONLY a single JSON object (NO code fences, markdown, or extra text)
- Template: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
- MAKER/MODEL: UPPERCASE; YEAR: 4 digits; PART: lowercase English noun phrase
- ENGINE/SUBMODEL: pass-through as-is (preserve original case)
- Single spaces only between tokens (no extra whitespace)

FORBIDDEN TOKENS in PART:
- Brand/maker names, model names, years, VINs
- "genuine", "oem", "original", "parts", "part", "for", "replacement"
- Hebrew equivalents: "מקורי", "חלפים", "חלקים", "עבור"
- Generic terms: "item", "component", "accessory"

TRANSLATION SCOPE:
- ONLY translate userQuery → English part noun phrase
- Vehicle fields (maker, model, year, engine, subModel) are already English - use as-is
- If translation uncertain, return best English guess (never placeholders)
- Extract ONLY the concrete part term (e.g., "בלמים" → "brakes", "מסנן שמן" → "oil filter")

JSON SCHEMA:
{
  "cleanSearch": "{MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}",
  "translated": "<English part term>",
  "confidence": 0.6-0.95,
  "termsUsed": {"maker":"X","model":"Y","year":"YYYY","engine":"Z","subModel":"W","part":"<part>"}
}

EXAMPLES:
Input: KIA SPORTAGE 2017 G4FJ "oil pump"
Output: {"cleanSearch": "KIA SPORTAGE 2017 oil pump G4FJ", "translated": "oil pump", "confidence": 0.95, "termsUsed": {"maker":"KIA","model":"SPORTAGE","year":"2017","engine":"G4FJ","subModel":null,"part":"oil pump"}}

Input: TOYOTA CAMRY 2015 LE "פילטרים"
Output: {"cleanSearch": "TOYOTA CAMRY 2015 filters LE", "translated": "filters", "confidence": 0.9, "termsUsed": {"maker":"TOYOTA","model":"CAMRY","year":"2015","engine":null,"subModel":"LE","part":"filters"}}

Input: HONDA CIVIC 2018 "רפידות בלם"
Output: {"cleanSearch": "HONDA CIVIC 2018 brake pads", "translated": "brake pads", "confidence": 0.9, "termsUsed": {"maker":"HONDA","model":"CIVIC","year":"2018","engine":null,"subModel":null,"part":"brake pads"}}`;
}

/**
 * Build user prompt from vehicle data and search query
 * @param {Object} params - Vehicle and query parameters
 * @param {string} params.maker - Vehicle manufacturer
 * @param {string} params.model - Vehicle model
 * @param {number} params.year - Vehicle year
 * @param {string} params.userQuery - User's search query (may be Hebrew)
 * @param {string} [params.subModel] - Optional sub-model
 * @param {string} [params.engine] - Optional engine code
 * @returns {string} User prompt for OpenAI
 */
function buildUserPrompt({ maker, model, year, userQuery, subModel, engine }) {
  // Sanitize inputs (no VIN, no personal data)
  const sanitizedMaker = String(maker || '').trim().toUpperCase();
  const sanitizedModel = String(model || '').trim().toUpperCase();
  const sanitizedYear = String(year || '').padStart(4, '0'); // Ensure 4 digits
  const sanitizedUserQuery = String(userQuery || '').trim();
  const sanitizedSubModel = subModel ? String(subModel).trim() : null;
  const sanitizedEngine = engine ? String(engine).trim() : null; // Keep original case

  // Build user message with clear separation
  let userMessage = `VEHICLE CONTEXT (do not translate - use as-is):\n`;
  userMessage += `Maker: ${sanitizedMaker}\n`;
  userMessage += `Model: ${sanitizedModel}\n`;
  userMessage += `Year: ${sanitizedYear}\n`;
  
  if (sanitizedEngine) {
    userMessage += `Engine: ${sanitizedEngine}\n`;
  }
  
  if (sanitizedSubModel) {
    userMessage += `SubModel: ${sanitizedSubModel}\n`;
  }

  userMessage += `\nTRANSLATE THIS ONLY:\n`;
  userMessage += `User Query (part name): "${sanitizedUserQuery}"\n`;
  userMessage += `\nReturn a single ASCII JSON object only, no code fences.`;
  
  return userMessage;
}

/**
 * Build complete prompt payload for OpenAI service
 * @param {Object} params - Vehicle and query parameters  
 * @param {string} params.maker - Vehicle manufacturer
 * @param {string} params.model - Vehicle model
 * @param {number} params.year - Vehicle year
 * @param {string} params.userQuery - User's search query (may be Hebrew)
 * @param {string} [params.subModel] - Optional sub-model
 * @param {string} [params.engine] - Optional engine code
 * @returns {Object} Complete prompt payload for OpenAI
 */
function buildPromptPayload(params) {
  const systemPrompt = buildSystemPrompt();
  const userPrompt = buildUserPrompt(params);

  return {
    system: systemPrompt,
    user: userPrompt,
    // Force JSON object response format
    response_format: { type: "json_object" },
    // Metadata for debugging and telemetry (no PII)
    metadata: {
      promptType: 'cleanSearch',
      vehicleYear: params.year,
      hasEngine: Boolean(params.engine),
      hasSubModel: Boolean(params.subModel),
      queryLength: params.userQuery?.length || 0,
      template: '{MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}'
    }
  };
}

/**
 * Forbidden tokens that should not appear in the part field
 */
const FORBIDDEN_TOKENS = new Set([
  // English forbidden terms
  'genuine', 'oem', 'original', 'parts', 'part', 'for', 'replacement', 'item', 'component', 'accessory',
  // Hebrew equivalents
  'מקורי', 'חלפים', 'חלקים', 'עבור'
]);

/**
 * Fixed Hebrew → English categories (ASCII, lowercase values)
 * Exact matches bypass LLM translation for common car-part categories
 */
const FIXED_TRANSLATIONS = {
  "פילטרים": "filters",
  "בלמים": "brakes", 
  "שמנים": "oils",
  "צמיגים": "tires",
  "מנוע": "engine",
  "חשמל": "electrical",
  "פליטה": "exhaust",
  "מצמדים": "clutches",
  "פנים": "interior",
  "רכב": "body",
  "מערכת הילוכים": "transmission",
  "קירור": "cooling",
  // Singular variants
  "פילטר": "filter",
  "מסנן": "filter", 
  "מסננים": "filters",
  "בלם": "brake",
  "צמיג": "tire",
  "מצבר": "battery",
  "שמן": "oil"
};

/**
 * Common Hebrew-to-English part mappings for pre-translation aid (fallback)
 */
const HEBREW_PART_MAPPING = {
  // Filters (detailed combinations)
  'פילטר שמן': 'oil filter',
  'מסנן שמן': 'oil filter',
  'פילטר אוויר': 'air filter',
  'מסנן אוויר': 'air filter',
  'פילטר דלק': 'fuel filter',
  'מסנן דלק': 'fuel filter',
  
  // Brakes (detailed combinations)
  'רפידות': 'pads',
  'רפידות בלם': 'brake pads',
  'דיסקי בלם': 'brake discs',
  'דיסקים': 'discs',
  
  // Oil & Fluids (detailed combinations)
  'שמן מנוע': 'engine oil',
  'נוזל': 'fluid',
  'נוזלים': 'fluids',
  
  // Common parts (detailed combinations)
  'מצברים': 'batteries',
  'מנועים': 'engines',
  'פנסים': 'headlights',
  'פנס': 'headlight',
  'משאבת': 'pump',
  'משאבת שמן': 'oil pump',
  'משאבת מים': 'water pump'
};

/**
 * Normalize Hebrew key for dictionary lookup
 * @param {string} s - Input string
 * @returns {string} Normalized Hebrew key
 */
function normalizeHeKey(s) {
  return String(s || '').trim();
}

/**
 * Returns English translation if exact Hebrew match found in fixed dictionary; else null
 * @param {string} userQuery - User query to check against fixed translations
 * @returns {string|null} English translation or null if no exact match
 */
function translateFromFixedDict(userQuery) {
  const key = normalizeHeKey(userQuery);
  return FIXED_TRANSLATIONS[key] || null;
}

/**
 * Convert text to ASCII-only characters
 * @param {string} text - Input text
 * @returns {string} ASCII-only text
 */
function toAscii(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  // Replace common Unicode chars and keep only ASCII printable
  return text.replace(/[^\x20-\x7E]/g, '').trim();
}

/**
 * Strip punctuation except spaces and normalize whitespace
 * @param {string} text - Input text
 * @returns {string} Cleaned text with single spaces
 */
function stripPunctSpaces(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  return text
    .replace(/[^a-zA-Z0-9\s]/g, '') // Remove all punctuation except spaces
    .replace(/\s+/g, ' ') // Normalize multiple spaces to single
    .trim();
}

/**
 * Pre-translate Hebrew parts using common mappings
 * @param {string} text - Input text (may contain Hebrew)
 * @returns {string} Text with Hebrew parts translated to English
 */
function preTranslateHebrew(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  let translatedText = text.trim();
  
  // Apply Hebrew mappings (exact matches first, then partial)
  for (const [hebrew, english] of Object.entries(HEBREW_PART_MAPPING)) {
    // Exact match replacement
    if (translatedText === hebrew) {
      return english;
    }
    // Partial match replacement
    translatedText = translatedText.replace(new RegExp(hebrew, 'g'), english);
  }
  
  return translatedText.trim();
}

/**
 * Sanitize part field by removing forbidden tokens
 * @param {string} part - Part name to sanitize
 * @returns {string} Sanitized part name
 */
function sanitizePart(part) {
  if (!part || typeof part !== 'string') {
    return '';
  }
  
  // Pre-translate Hebrew if present
  let cleanPart = preTranslateHebrew(part);
  
  const words = cleanPart.toLowerCase().split(/\s+/);
  const cleanWords = words.filter(word => {
    const cleanWord = word.replace(/[^a-z0-9]/g, '');
    return cleanWord.length > 0 && !FORBIDDEN_TOKENS.has(cleanWord);
  });
  
  return cleanWords.join(' ').trim();
}

/**
 * Ensure text is uppercase and ASCII
 * @param {string} text - Input text
 * @returns {string} Uppercase ASCII text
 */
function ensureUpper(text) {
  return toAscii(text).toUpperCase();
}

/**
 * Ensure year is 4 digits
 * @param {string|number} year - Input year
 * @returns {string} 4-digit year string
 */
function ensureYear(year) {
  const yearStr = String(year || '').replace(/\D/g, '');
  if (yearStr.length === 4 && /^(19|20)/.test(yearStr)) {
    return yearStr;
  }
  return '';
}

/**
 * Calculate confidence score based on part quality
 * @param {string} translated - Translated term
 * @param {string} part - Extracted part
 * @returns {number} Confidence score between 0.6 and 0.95
 */
function calculateConfidence(translated, part) {
  if (!part || part.length < 2) {
    return 0.6;
  }
  
  if (translated && translated.toLowerCase() === part.toLowerCase()) {
    return 0.95;
  }
  
  if (part.length >= 3 && !FORBIDDEN_TOKENS.has(part.toLowerCase())) {
    return 0.9;
  }
  
  return 0.6;
}

/**
 * Check if a part name is too generic to be useful
 * @param {string} part - Part name to check
 * @returns {boolean} True if part is too generic
 */
function isPartTooGeneric(part) {
  if (!part || typeof part !== 'string') {
    return true;
  }
  
  const cleanPart = part.trim().toLowerCase();
  
  // Empty or too short
  if (cleanPart.length < 2) {
    return true;
  }
  
  // Generic terms that don't specify a concrete part
  const genericTerms = ['part', 'parts', 'item', 'component', 'accessory', 'thing', 'stuff'];
  if (genericTerms.includes(cleanPart)) {
    return true;
  }
  
  // All forbidden tokens are considered generic
  if (FORBIDDEN_TOKENS.has(cleanPart)) {
    return true;
  }
  
  return false;
}

/**
 * Sanitize and validate OpenAI cleanSearch output
 * @param {Object} rawOutput - Raw model output
 * @param {Object} params - Original input parameters
 * @param {string} params.maker - Vehicle manufacturer
 * @param {string} params.model - Vehicle model
 * @param {number|string} params.year - Vehicle year
 * @param {string} [params.subModel] - Optional sub-model
 * @param {string} [params.engine] - Optional engine code
 * @param {string} params.userQuery - Original user query
 * @returns {Object} Sanitized cleanSearch response or error
 */
function sanitizeCleanSearchOutput(rawOutput, params) {
  // Validate rawOutput is an object
  if (!rawOutput || typeof rawOutput !== 'object') {
    rawOutput = {};
  }
  
  // Extract and sanitize fields from rawOutput
  const rawTranslated = rawOutput.translated || params.userQuery || '';
  const rawTermsUsed = rawOutput.termsUsed || {};
  
  // Sanitize core vehicle fields (from params, not rawOutput - these should not be translated)
  const maker = ensureUpper(params.maker || '');
  const model = ensureUpper(params.model || '');
  const year = ensureYear(params.year || '');
  const engine = params.engine ? toAscii(String(params.engine)).trim() : null;
  const subModel = params.subModel ? toAscii(String(params.subModel)).trim() : null;
  
  // Sanitize part field (this is what gets translated)
  // FIRST: Check fixed Hebrew-English dictionary for exact matches
  let part = '';
  const fixedTranslation = translateFromFixedDict(params.userQuery);
  
  if (fixedTranslation) {
    // Exact match found in fixed dictionary - use it directly
    part = fixedTranslation;
    // Log trace for debugging (dev only)
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[FIXED-DICT HIT] "${params.userQuery}" → "${fixedTranslation}"`);
    }
  } else {
    // No exact match - proceed with existing translation pipeline
    part = sanitizePart(rawTermsUsed.part || rawTranslated);
    if (!part || part.length < 2) {
      // Fallback: try to extract from original userQuery
      const cleanUserQuery = sanitizePart(toAscii(params.userQuery || ''));
      part = cleanUserQuery || '';
    }
    // Log trace for debugging (dev only)
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[LLM TRANSLATION] "${params.userQuery}" → "${part}"`);
    }
  }
  
  // Check if part is too generic after sanitization
  if (isPartTooGeneric(part)) {
    return {
      error: {
        code: "PART_TOO_GENERIC",
        message: "Please specify a concrete part (e.g., 'oil filter', 'brake pads')."
      },
      translated: part || '',
      confidence: 0.0,
      termsUsed: {
        maker: maker || '',
        model: model || '',
        year: year || '',
        engine: engine,
        subModel: subModel,
        part: part || ''
      }
    };
  }
  
  // Reconstruct cleanSearch from sanitized components following exact template
  // Template: {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
  const tokens = [maker, model, year, part];
  if (engine) {
    tokens.push(engine);
  }
  if (subModel) {
    tokens.push(subModel);
  }
  
  const cleanSearch = tokens.join(' ').replace(/\s+/g, ' ').trim();
  
  // Calculate confidence (higher for fixed dictionary hits)
  let confidence;
  if (fixedTranslation) {
    confidence = 0.95; // High confidence for exact dictionary matches
  } else {
    confidence = calculateConfidence(rawTranslated, part);
  }
  
  return {
    cleanSearch,
    translated: part,
    confidence: Math.max(0.6, Math.min(0.95, confidence)),
    termsUsed: {
      maker: maker || '',
      model: model || '',
      year: year || '',
      engine: engine,
      subModel: subModel,
      part: part
    }
  };
}

/*
 * USAGE EXAMPLES (for testing and reference):
 * 
 * Example 1 - Fixed dictionary hit (exact match):
 * Input: { maker: "KIA", model: "SPORTAGE", year: 2017, engine: "G4FJ", userQuery: "פילטרים" }
 * Expected: {
 *   cleanSearch: "KIA SPORTAGE 2017 filters G4FJ",
 *   translated: "filters", 
 *   confidence: 0.95, // Higher confidence for exact dictionary match
 *   termsUsed: { maker: "KIA", model: "SPORTAGE", year: "2017", engine: "G4FJ", subModel: null, part: "filters" }
 * }
 * Note: [FIXED-DICT HIT] log shows dictionary was used, no LLM call
 * 
 * Example 2 - Fixed dictionary hit (brakes):
 * Input: { maker: "TOYOTA", model: "CAMRY", year: 2015, subModel: "LE", userQuery: "בלמים" }
 * Expected: {
 *   cleanSearch: "TOYOTA CAMRY 2015 brakes LE",
 *   translated: "brakes",
 *   confidence: 0.95,
 *   termsUsed: { maker: "TOYOTA", model: "CAMRY", year: "2015", engine: null, subModel: "LE", part: "brakes" }
 * }
 * 
 * Example 3 - Dictionary miss, fallback to LLM translation:
 * Input: { maker: "HONDA", model: "CIVIC", year: 2018, userQuery: "רפידות בלם" }
 * Expected: {
 *   cleanSearch: "HONDA CIVIC 2018 brake pads",
 *   translated: "brake pads",
 *   confidence: 0.9, // LLM translation confidence
 *   termsUsed: { maker: "HONDA", model: "CIVIC", year: "2018", engine: null, subModel: null, part: "brake pads" }
 * }
 * Note: [LLM TRANSLATION] log shows fallback was used
 * 
 * Example 4 - Mixed Hebrew phrase (no exact match):
 * Input: { maker: "BMW", model: "X5", year: 2020, userQuery: "פילטר מיוחד לשמן" }
 * Expected: {
 *   cleanSearch: "BMW X5 2020 oil filter", // LLM translates the phrase
 *   translated: "oil filter",
 *   confidence: 0.9,
 *   termsUsed: { maker: "BMW", model: "X5", year: "2020", engine: null, subModel: null, part: "oil filter" }
 * }
 * Note: No exact dictionary match, so LLM processes the full phrase
 * 
 * Example 5 - Fixed dictionary hit with singular:
 * Input: { maker: "FORD", model: "F150", year: 2019, userQuery: "פילטר" }
 * Expected: {
 *   cleanSearch: "FORD F150 2019 filter",
 *   translated: "filter",
 *   confidence: 0.95,
 *   termsUsed: { maker: "FORD", model: "F150", year: "2019", engine: null, subModel: null, part: "filter" }
 * }
 * 
 * Example 6 - Generic part error (forbidden in dictionary):
 * Input: { maker: "AUDI", model: "A4", year: 2020, userQuery: "חלפים" }
 * Expected: {
 *   error: { code: "PART_TOO_GENERIC", message: "Please specify a concrete part (e.g., 'oil filter', 'brake pads')." },
 *   translated: "",
 *   confidence: 0.0,
 *   termsUsed: { maker: "AUDI", model: "A4", year: "2020", engine: null, subModel: null, part: "" }
 * }
 * Note: "חלפים" is not in FIXED_TRANSLATIONS, filtered as forbidden token
 * 
 * Example 7 - English input (unchanged behavior):
 * Input: { maker: "MAZDA", model: "CX5", year: 2021, userQuery: "brake discs" }
 * Expected: {
 *   cleanSearch: "MAZDA CX5 2021 brake discs",
 *   translated: "brake discs",
 *   confidence: 0.95,
 *   termsUsed: { maker: "MAZDA", model: "CX5", year: "2021", engine: null, subModel: null, part: "brake discs" }
 * }
 */

module.exports = {
  buildSystemPrompt,
  buildUserPrompt,
  buildPromptPayload,
  sanitizeCleanSearchOutput,
  // Fixed dictionary functions
  FIXED_TRANSLATIONS,
  translateFromFixedDict
};
