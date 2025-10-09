// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file builds OpenAI prompts for cleanSearch generation with translation.
// The new architecture uses Google Translate for translation, not OpenAI prompts.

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
  console.log('buildSystemPrompt');
  
  return `You are a CleanSearch builder for car parts marketplaces.

CRITICAL:
- Translate ONLY "userQuery" into natural English (a part noun phrase).
- Do NOT translate/modify: maker, model, year, engine, subModel.
- NEVER output any non-ASCII characters. If unsure, return your best English guess.

OUTPUT RULES:
- Return ONLY one JSON object. No extra text, no code fences.
- Schema:
{
  "cleanSearch": "MAKER MODEL YEAR <part> <ENGINE><SUBMODEL?>",
  "translated": "<english part noun phrase>",
  "confidence": 0.6-0.95,
  "termsUsed": {
    "maker": "MAKER (UPPERCASE)",
    "model": "MODEL (UPPERCASE)",
    "year": "YYYY",
    "part": "<english part noun phrase>",
    "engine": "ENGINE or null (unchanged)",
    "subModel": "SUBMODEL or null (unchanged)"
  }
}

FORMAT RULES:
- maker/model MUST be uppercase as provided.
- year MUST be 4 digits as provided.
- part MUST be lowercase English (ASCII only), no brand names, no VINs.
- engine/subModel: pass-through as-is (ASCII only).
- Single spaces between tokens.

Examples:
Input: { "maker": "TOYOTA", "model": "CAMRY", "year": 2015, "userQuery": "בלמים" }
Output: { "cleanSearch": "TOYOTA CAMRY 2015 brakes", "translated": "brakes", "confidence": 0.95, "termsUsed": { "maker": "TOYOTA", "model": "CAMRY", "year": "2015", "part": "brakes", "engine": null, "subModel": null } }

Input: { "maker": "BMW", "model": "X5", "year": 2020, "engine": "N55", "userQuery": "פילטר שמן" }
Output: { "cleanSearch": "BMW X5 2020 oil filter N55", "translated": "oil filter", "confidence": 0.9, "termsUsed": { "maker": "BMW", "model": "X5", "year": "2020", "part": "oil filter", "engine": "N55", "subModel": null } }`;}

/**
 * Build user prompt for clean search generation
 * @param {Object} params - Clean search parameters
 * @param {string} params.maker - Vehicle manufacturer
 * @param {string} params.model - Vehicle model
 * @param {number|string} params.year - Vehicle year
 * @param {string} [params.subModel] - Optional sub-model
 * @param {string} [params.engine] - Optional engine code
 * @param {string} params.userQuery - Original user query
 * @returns {string} User prompt for OpenAI
 */
function buildUserPrompt(params) {
  const { maker, model, year, subModel, engine, userQuery } = params;
  
  let prompt = `Generate clean search for:\n`;
  prompt += `Maker: ${maker}\n`;
  prompt += `Model: ${model}\n`;
  prompt += `Year: ${year}\n`;
  
  if (subModel) {
    prompt += `SubModel: ${subModel}\n`;
  }
  
  if (engine) {
    prompt += `Engine: ${engine}\n`;
  }
  
  prompt += `User Query: ${userQuery}\n\n`;
  prompt += `Translate the user query to English and build the clean search string.`;
  
  return prompt;
}

/**
 * Build complete prompt payload for OpenAI
 * @param {Object} params - Clean search parameters
 * @returns {Object} Complete prompt payload
 */
function buildPromptPayload(params) {
  return {
    systemPrompt: buildSystemPrompt(),
    userPrompt: buildUserPrompt(params),
    temperature: 0.1,
    maxTokens: 500
  };
}

module.exports = {
  buildSystemPrompt,
  buildUserPrompt,
  buildPromptPayload
};