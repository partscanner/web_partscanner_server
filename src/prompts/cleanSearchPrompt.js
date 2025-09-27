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

Inputs you receive: maker, model, year, subModel (optional), engine (optional), userQuery (may be Hebrew or other languages).

Requirements:
- Translate userQuery to English and extract the part term as a concise noun phrase (e.g., "oil pump", "brake pads", "air filter").
- Build cleanSearch EXACTLY in this template (no punctuation beyond spaces):
  {MAKER} {MODEL} {YEAR} {PART} {ENGINE}{SUBMODEL?}
- MAKER and MODEL must be UPPERCASE; YEAR four digits.
- PART must be the English noun phrase from userQuery (singular/plural as natural), never include words like "genuine", "OEM", "original", "parts", "for", or the VIN.
- ENGINE: include as-is if provided (e.g., G4FJ). If engine is missing, omit it (do NOT put placeholders).
- SUBMODEL: if provided, append as-is at the end (e.g., "GT-Line"); otherwise omit.
- Output JSON only:
  {
    "cleanSearch": "KIA SPORTAGE 2017 oil pump G4FJ",
    "translated": "<userQuery translated to English>",
    "confidence": <0..1>,
    "termsUsed": { "maker":"KIA","model":"SPORTAGE","year":"2017","engine":"G4FJ","subModel":null,"part":"oil pump" }
  }

EXAMPLES:
Input: maker="KIA", model="SPORTAGE", year=2017, userQuery="oil pump", engine="G4FJ"
Output: {"cleanSearch": "KIA SPORTAGE 2017 oil pump G4FJ", "translated": "oil pump", "confidence": 0.95, "termsUsed": {"maker":"KIA","model":"SPORTAGE","year":"2017","engine":"G4FJ","subModel":null,"part":"oil pump"}}

Input: maker="TOYOTA", model="CAMRY", year=2015, userQuery="בלמים", engine=null, subModel="LE"
Output: {"cleanSearch": "TOYOTA CAMRY 2015 brake pads LE", "translated": "brake pads", "confidence": 0.9, "termsUsed": {"maker":"TOYOTA","model":"CAMRY","year":"2015","engine":null,"subModel":"LE","part":"brake pads"}}

Input: maker="HONDA", model="CIVIC", year=2018, userQuery="oil filter", engine="1.5T", subModel="LX"
Output: {"cleanSearch": "HONDA CIVIC 2018 oil filter 1.5T LX", "translated": "oil filter", "confidence": 0.95, "termsUsed": {"maker":"HONDA","model":"CIVIC","year":"2018","engine":"1.5T","subModel":"LX","part":"oil filter"}}

Ensure translation fails, still return the English best-effort of userQuery as PART.
Never use generic fallbacks like "parts" or "genuine".`;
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
  const sanitizedYear = Number(year);
  const sanitizedUserQuery = String(userQuery || '').trim();
  const sanitizedSubModel = subModel ? String(subModel).trim() : null;
  const sanitizedEngine = engine ? String(engine).trim().toUpperCase() : null;

  // Build vehicle context
  let vehicleContext = `${sanitizedMaker} ${sanitizedModel} ${sanitizedYear}`;
  if (sanitizedSubModel) {
    vehicleContext += ` ${sanitizedSubModel}`;
  }

  // Build user message
  let userMessage = `Vehicle: ${vehicleContext}\n`;
  userMessage += `User Query: "${sanitizedUserQuery}"\n`;
  
  if (sanitizedEngine) {
    userMessage += `Engine: ${sanitizedEngine}\n`;
  }

  userMessage += `\nGenerate a clean marketplace search query following the specified format.`;
  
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

module.exports = {
  buildSystemPrompt,
  buildUserPrompt,
  buildPromptPayload
};
