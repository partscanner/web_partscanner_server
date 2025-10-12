/**
 * Clean Search Canonicalization Utility - Space-Delimited Format
 *
 * Phase 08: Updated to be the PRIMARY cleanSearch utility per architecture
 *
 * Responsibilities:
 * - Normalize marketplace search queries to canonical space-delimited format
 * - Extract structured parts from inputs
 * - Generate consistent "Maker Model Year Submodel UserQueryEn Engine" format
 * - Handle field extraction with defensive heuristics
 * - English-only output with ASCII validation
 * - NO VIN processing (privacy-first design)
 *
 * Canonical format (per tools/BackendArchitecture.md):
 * "Maker Model Year [Submodel?] userQuery Engine"
 * - Space-delimited, Submodel optional
 * - userQuery always in English (translation handled by controller)
 *
 * Architecture: Utils (stateless, deterministic helpers)
 * Dependencies: None (no IO, no state, no environment reads)
 * Used by: MarketplacesController, MarketplacesManager
 *
 * @module utils/cleanSearch
 */

/**
 * @typedef {Object} SearchInput
 * @property {string} [maker] - Vehicle manufacturer
 * @property {string} [model] - Vehicle model
 * @property {string|number} [year] - Vehicle year
 * @property {string} [submodel] - Vehicle submodel/trim
 * @property {string} [engineName] - Engine code/name
 * @property {string} [userQuery] - User's search query (part term)
 * @property {string} [translated] - English translation from chat layer
 * @property {string} [cleanSearch] - Legacy free-text search string
 */

/**
 * @typedef {Object} CanonicalResult
 * @property {string} cleanSearch - Canonical search string
 * @property {Object} parts - Resolved parts for debugging
 * @property {string} parts.maker - Extracted/provided maker
 * @property {string} parts.model - Extracted/provided model  
 * @property {string} parts.year - Extracted/provided year
 * @property {string} parts.submodel - Extracted/provided submodel
 * @property {string} parts.engineName - Extracted/provided engine
 * @property {string} parts.userQuery - Extracted/provided user query
 * @property {string} userQueryEn - English user query term
 */

// Common automotive brands for extraction heuristics
const KNOWN_MAKERS = [
  'TOYOTA', 'HONDA', 'FORD', 'CHEVROLET', 'NISSAN', 'HYUNDAI', 'KIA',
  'BMW', 'MERCEDES', 'AUDI', 'VOLKSWAGEN', 'VOLVO', 'SUBARU', 'MAZDA',
  'LEXUS', 'ACURA', 'INFINITI', 'CADILLAC', 'BUICK', 'GMC', 'DODGE',
  'CHRYSLER', 'JEEP', 'RAM', 'FIAT', 'ALFA ROMEO', 'PEUGEOT', 'CITROEN',
  'RENAULT', 'SEAT', 'SKODA', 'MITSUBISHI', 'SUZUKI', 'ISUZU', 'DAIHATSU'
];

// Engine code patterns (alphanumeric with common separators)
const ENGINE_PATTERNS = [
  /\b[A-Z]\d[A-Z]{1,3}\b/g, // G4FJ, K24A, etc.
  /\b\d[A-Z]{2,4}[-]?[A-Z]*\b/g, // 2ZR-FE, 1NZ-FE, 2ZR, etc.
  /\b[A-Z]{2,3}\d{2,4}[A-Z]?\d*\b/g, // 939A5000, etc.
  /\b\d\.\d[LT]?\b/g, // 1.5T, 2.4L, etc.
  /\b\d{3}A\d{4}\b/g // 939A5000 specific pattern
];

/**
 * Check if text contains only ASCII printable characters
 * @param {string} text - Text to validate
 * @returns {boolean} True if text is ASCII-only
 */
function isAsciiOnly(text) {
  if (!text || typeof text !== 'string') {
    return true; // Empty/null is considered valid
  }
  return /^[\x20-\x7E]*$/.test(text);
}

/**
 * Pick English user query from userQuery and translated fields
 * @param {string} userQuery - Original user query (may be Hebrew/other languages)
 * @param {string} translated - English translation from chat layer
 * @returns {string} English user query term
 */
function pickUserQueryEn(userQuery, translated) {
  // Prefer translated if available and ASCII
  if (translated && typeof translated === 'string') {
    const translatedTrimmed = translated.trim();
    if (translatedTrimmed && isAsciiOnly(translatedTrimmed)) {
      // Extract just the part term from translated (remove vehicle info)
      const words = translatedTrimmed.split(/\s+/);
      
      // Look for non-vehicle words (remove years, known makers/models)
      const partWords = words.filter(word => {
        const upperWord = word.toUpperCase();
        return !(
          /^\d{4}$/.test(word) || // Not a year
          KNOWN_MAKERS.some(maker => maker.includes(upperWord) || upperWord.includes(maker.split(' ')[0])) || // Not a maker
          /^[A-Z]\d[A-Z]{1,3}$/.test(upperWord) || // Not an engine code
          /^\d{3}A\d{4}$/.test(upperWord) // Not an engine code like 939A5000
        );
      });
      
      if (partWords.length > 0) {
        return partWords.join(' ').toLowerCase();
      }
      
      // Fallback to last few words if no clear part words found
      return words.slice(-2).join(' ').toLowerCase();
    }
  }
  
  // Fallback to userQuery if translated is not available or not ASCII
  if (userQuery && typeof userQuery === 'string') {
    const userQueryTrimmed = userQuery.trim();
    if (userQueryTrimmed && isAsciiOnly(userQueryTrimmed)) {
      return userQueryTrimmed.toLowerCase();
    }
  }
  
  // DEPRECATED: No longer return 'part' fallback - use cleanSearchBuilder instead
  // Default fallback
  return ''; // Empty string instead of 'part'
}

/**
 * Extract year from text using pattern matching
 * @param {string} text - Text to search for year
 * @returns {string} Extracted 4-digit year or empty string
 */
function extractYear(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  const yearMatch = text.match(/\b(19[8-9]\d|20[0-3]\d)\b/);
  return yearMatch ? yearMatch[1] : '';
}

/**
 * Extract engine code from text using pattern matching
 * @param {string} text - Text to search for engine codes
 * @returns {string} Extracted engine code or empty string
 */
function extractEngine(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  const upperText = text.toUpperCase();
  
  for (const pattern of ENGINE_PATTERNS) {
    const matches = upperText.match(pattern);
    if (matches && matches.length > 0) {
      // Return first reasonable match (not too long)
      const candidate = matches[0];
      if (candidate.length >= 3 && candidate.length <= 10) {
        return candidate;
      }
    }
  }
  
  return '';
}

/**
 * Extract maker from text using known brands
 * @param {string} text - Text to search for maker
 * @returns {string} Extracted maker or empty string
 */
function extractMaker(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  const upperText = text.toUpperCase();
  
  // Look for exact brand matches (handle multi-word brands like ALFA ROMEO)
  for (const brand of KNOWN_MAKERS) {
    if (upperText.includes(brand)) {
      return brand;
    }
  }
  
  // Fallback: use first token if it looks brand-like (all letters, 2+ chars)
  const tokens = upperText.split(/\s+/);
  const firstToken = tokens[0];
  if (firstToken && /^[A-Z]{2,}$/.test(firstToken)) {
    return firstToken;
  }
  
  return '';
}

/**
 * Extract model from text relative to known maker
 * @param {string} text - Text to search for model
 * @param {string} maker - Known maker to help locate model
 * @returns {string} Extracted model or empty string
 */
function extractModel(text, maker) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  const upperText = text.toUpperCase();
  
  // If maker is known and present, get the token after it
  if (maker && maker !== '' && upperText.includes(maker)) {
    const tokens = upperText.split(/\s+/);
    
    // Handle multi-word makers like "ALFA ROMEO"
    const makerWords = maker.split(/\s+/);
    let makerEndIndex = -1;
    
    // Find where the maker ends in the token array
    for (let i = 0; i <= tokens.length - makerWords.length; i++) {
      let matchesAll = true;
      for (let j = 0; j < makerWords.length; j++) {
        if (tokens[i + j] !== makerWords[j]) {
          matchesAll = false;
          break;
        }
      }
      if (matchesAll) {
        makerEndIndex = i + makerWords.length - 1;
        break;
      }
    }
    
    // Get the token immediately after the maker
    if (makerEndIndex >= 0 && makerEndIndex + 1 < tokens.length) {
      const candidateModel = tokens[makerEndIndex + 1];
      // Model should be alphanumeric, not a year
      if (candidateModel && !/^\d{4}$/.test(candidateModel) && /^[A-Z0-9]+$/i.test(candidateModel)) {
        return candidateModel;
      }
    }
  }
  
  // Fallback: look for a token that's not a year, not too long, alphanumeric
  const tokens = upperText.split(/\s+/);
  for (const token of tokens) {
    if (token && 
        token.length >= 2 && 
        token.length <= 15 && 
        !/^\d{4}$/.test(token) && // Not a year
        /^[A-Z0-9]+$/i.test(token) && // Alphanumeric only
        !KNOWN_MAKERS.some(brand => brand.includes(token) || token.includes(brand.split(' ')[0]))) { // Not part of a maker
      return token;
    }
  }
  
  return '';
}

/**
 * Build cleanSearch in canonical format per tools/BackendArchitecture.md
 * Primary function for creating marketplace search strings
 * 
 * Canonical Format: "Maker Model Year [Submodel?] userQuery Engine"
 * - Submodel is omitted if absent (not replaced with placeholder)
 * - userQuery must be in English (translation handled by controller)
 * - Casing: Maker, Model, Submodel, Engine uppercase; userQuery lowercase
 * - Normalization: trim, collapse multiple spaces
 * 
 * @param {Object} params - Search parameters
 * @param {string} params.maker - Vehicle manufacturer
 * @param {string} params.model - Vehicle model
 * @param {string|number} params.year - Vehicle year
 * @param {string} [params.subModel] - Optional submodel/trim
 * @param {string} params.userQuery - English user query (part term)
 * @param {string} params.engine - Engine code/name
 * @returns {string} Canonical cleanSearch string
 */
function buildCleanSearch({ maker, model, year, subModel, userQuery, engine }) {
  // Normalize inputs: uppercase for vehicle attributes, lowercase for part term
  const makerNorm = (maker || '').toString().trim().toUpperCase();
  const modelNorm = (model || '').toString().trim().toUpperCase();
  const yearNorm = (year || '').toString().trim();
  const subModelNorm = (subModel || '').toString().trim().toUpperCase();
  const engineNorm = (engine || '').toString().trim().toUpperCase();
  const userQueryNorm = (userQuery || '').toString().trim().toLowerCase();
  
  // Build canonical format: Maker Model Year [Submodel?] userQuery Engine
  // Omit subModel token entirely if not provided (per architecture)
  const tokens = [];
  
  if (makerNorm) tokens.push(makerNorm);
  if (modelNorm) tokens.push(modelNorm);
  if (yearNorm) tokens.push(yearNorm);
  if (subModelNorm) tokens.push(subModelNorm);  // Optional - omit if empty
  if (userQueryNorm) tokens.push(userQueryNorm);
  if (engineNorm) tokens.push(engineNorm);
  
  // Join with single spaces and collapse any multiple spaces
  return tokens.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Generate canonical cleanSearch string from parts and English user query
 * Legacy function - use buildCleanSearch for new code
 * @param {Object} parts - Structured vehicle parts
 * @param {string} parts.maker - Vehicle manufacturer
 * @param {string} parts.model - Vehicle model
 * @param {string} parts.year - Vehicle year
 * @param {string} parts.submodel - Vehicle submodel/trim
 * @param {string} parts.engineName - Engine code/name
 * @param {string} userQueryEn - English user query term
 * @returns {string} Canonical space-delimited cleanSearch string
 * @deprecated Use buildCleanSearch instead
 */
function toCanonicalCleanSearch(parts, userQueryEn) {
  // Delegate to canonical buildCleanSearch function
  return buildCleanSearch({
    maker: parts.maker,
    model: parts.model,
    year: parts.year,
    subModel: parts.submodel,
    userQuery: userQueryEn, // Note: userQuery parameter (not userQueryEn)
    engine: parts.engineName,
  });
}

/**
 * Simple text normalization utility
 * Uppercases, trims, and collapses multiple spaces
 * @param {string} text - Text to normalize
 * @returns {string} Normalized text
 */
function canonicalize(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  return text.trim().toUpperCase().replace(/\s+/g, ' ');
}

/**
 * Canonicalize search input to standard space-delimited format
 * @param {SearchInput} input - Input search parameters
 * @returns {CanonicalResult} Canonical search string and resolved parts
 * @private
 */
function canonicalizeSearchInput(input) {
  // Start with provided structured fields
  let maker = (input.maker || '').toString().trim().toUpperCase();
  let model = (input.model || '').toString().trim().toUpperCase();
  let year = (input.year || '').toString().trim();
  let submodel = (input.submodel || '').toString().trim().toUpperCase();
  let engineName = (input.engineName || '').toString().trim().toUpperCase();
  let userQuery = (input.userQuery || '').toString().trim();
  
  // Fallback text for extraction (prefer translated, then cleanSearch)
  const fallbackText = input.translated || input.cleanSearch || '';
  
  // Extract missing fields from fallback text
  if (!maker) {
    maker = extractMaker(fallbackText);
  }
  
  if (!model) {
    model = extractModel(fallbackText, maker);
  }
  
  if (!year || !/^\d{4}$/.test(year)) {
    year = extractYear(fallbackText);
  }
  
  if (!engineName) {
    engineName = extractEngine(fallbackText);
  }
  
  // Pick English user query
  const userQueryEn = pickUserQueryEn(userQuery, input.translated);
  
  // Build parts object (preserve empty fields as empty strings)
  const parts = {
    maker: maker || '',
    model: model || '', 
    year: year || '',
    submodel: submodel || '',
    engineName: engineName || '',
    userQuery: userQueryEn || ''
  };
  
  // Generate canonical cleanSearch string
  const cleanSearch = toCanonicalCleanSearch(parts, userQueryEn);
  
  return {
    cleanSearch,
    parts,
    userQueryEn
  };
}

/**
 * Finalize cleanSearch string normalization
 * Simple string normalization for marketplace services
 * Uppercases, trims, and collapses multiple spaces
 * @param {string|Object} input - CleanSearch string or DTO object
 * @returns {string|Object} Normalized cleanSearch string or updated DTO
 */
function finalizeCleanSearch(input) {
  // If string, normalize and uppercase
  if (typeof input === 'string') {
    return input.trim().toUpperCase().replace(/\s+/g, ' ');
  }
  
  // If object (DTO), process as before
  return finalizeCleanSearchDTO(input);
}

/**
 * Finalize cleanSearch format for marketplace services (DTO version)
 * Called by Manager before sending to services
 * @param {Object} dto - Data transfer object
 * @param {string} dto.cleanSearch - Input cleanSearch
 * @param {Object} dto.parts - Structured parts
 * @param {string} dto.translated - Translated query
 * @returns {Object} Finalized DTO with canonical cleanSearch
 * @private
 */
function finalizeCleanSearchDTO(dto) {
  // Ensure we have parts
  if (!dto.parts) {
    dto.parts = {};
  }
  
  // Extract English user query from cleanSearch if needed
  let userQueryEn = dto.parts.userQuery;
  
  if (!userQueryEn && dto.cleanSearch) {
    // Extract from space-delimited cleanSearch (6th position)
    const tokens = dto.cleanSearch.split(/\s+/);
    if (tokens.length >= 6) {
      userQueryEn = tokens.slice(5).join(' ').trim(); // Everything from 6th position onward
    }
  }
  
  // Fallback to translated field
  if (!userQueryEn && dto.translated) {
    userQueryEn = pickUserQueryEn('', dto.translated);
  }
  
  // Ensure ASCII-only
  if (!isAsciiOnly(userQueryEn)) {
    // DEPRECATED: No longer fallback to 'part' - use cleanSearchBuilder instead
    userQueryEn = ''; // Empty string instead of 'part'
  }
  
  // Update parts with English user query
  dto.parts.userQuery = userQueryEn;
  
  // Regenerate canonical cleanSearch with updated parts
  dto.cleanSearch = toCanonicalCleanSearch(dto.parts, userQueryEn);
  
  // Set translated to match userQueryEn for consistency
  dto.translated = userQueryEn;
  
  return dto;
}

export {
  buildCleanSearch,      // Primary function per architecture
  canonicalize,          // Simple text normalization
  finalizeCleanSearch,   // Legacy function for managers
  toCanonicalCleanSearch, // Legacy alias
  pickUserQueryEn,
  isAsciiOnly,
  extractYear,
  extractEngine,
  extractMaker,
  extractModel,
};