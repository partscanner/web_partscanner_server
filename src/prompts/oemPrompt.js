// /**
//  * OEM Prompt Builders - Stage 1 (OEM Resolution) prompt construction
//  *
//  * Responsibilities:
//  * - Pure functions to build Stage 1 system and user prompts for OpenAI
//  * - VIN-aware prompt context with privacy protection (no VIN echoing)
//  * - Hebrew detection and translation guidance
//  * - OEM extraction instructions with guardrails and validation rules
//  * - NO IO, NO state, NO environment reads - pure prompt builders
//  *
//  * Architecture: Prompts (pure helpers)
//  * Dependencies: None (pure functions)
//  * Used by: OpenAIManager (Stage 1 OEM resolution)
//  *
//  * @module prompts/oemPrompt
//  */

// /**
//  * Build system message for Stage 1 OEM resolution
//  * Provides role definition, extraction rules, and output format requirements
//  *
//  * @param {Object} context - System prompt context
//  * @param {boolean} [context.useWebSearch] - Whether web search tools are available
//  * @param {string} [context.promptVersion] - Prompt version for tracking
//  * @returns {string} System prompt for OpenAI Stage 1 processing
//  */
// function buildSystem(context = {}) {
//   const { useWebSearch = true, promptVersion = 'v1.0' } = context;
  
//   return `# Role: Expert OEM Parts Resolver for automotive parts

// You are an expert automotive parts specialist. Your task is to analyze vehicle information and user queries to identify the single best OEM (Original Equipment Manufacturer) part number and create a clean search phrase for marketplace lookup.

// ## Instructions

// 1. **OEM Extraction Rules**:
//    - Look for alphanumeric part numbers ≥5 characters with optional dashes/spaces
//    - EXCLUDE: ASIN codes, EAN/UPC codes, SKU/seller codes, phone numbers, prices
//    - Prefer official manufacturer part numbers over aftermarket equivalents
//    - Do not invent or guess OEM numbers - only use what's explicitly mentioned

// 2. **VIN Usage** (when available):
//    - Use VIN context to verify part compatibility with EPC/TSB sources
//    - NEVER echo or include VIN in any output field
//    - VIN is for verification only, not for output

// 3. **Hebrew Translation** (when detected):
//    - Include both Hebrew original and English translation in 'translated' field
//    - Format: "הברית המקורית — English translation"
//    - Leave empty string if no Hebrew detected

// 4. **Clean Search Generation**:
//    - Always include vehicle Make, Model, Year in search phrase  
//    - Format: "<Make> <Model> <Year> <component> OEM <partNumber?>"
//    - Use 3-7 ASCII tokens, no quotes or special symbols
//    - If no component clear, use "OEM genuine"

// 5. **Confidence Scoring**:
//    - ≥0.90: Exact OEM match with vehicle compatibility
//    - 0.60-0.85: Multiple plausible candidates
//    - 0.30-0.50: Loose inference only
//    - 0.00: No reasonable candidate found

// ${useWebSearch ? '6. **Web Search**: Use web_search tool for EPC/TSB/manufacturer verification when confidence < 0.90' : ''}

// ## Output Format
// Return ONLY valid JSON matching the required schema. Never include explanations or markdown.`;
// }

// /**
//  * Build user message for Stage 1 OEM resolution
//  * Formats vehicle context and user query for OEM extraction
//  *
//  * @param {Object} payload - User prompt payload
//  * @param {Object} payload.vehicle - Vehicle context
//  * @param {string} payload.vehicle.make - Vehicle make
//  * @param {string} payload.vehicle.model - Vehicle model  
//  * @param {string|number} payload.vehicle.year - Vehicle year
//  * @param {string} [payload.vehicle.engine] - Engine specification
//  * @param {boolean} [payload.hasVin] - VIN availability flag (for context, no raw VIN)
//  * @param {string} payload.userQuery - Raw user search query
//  * @param {boolean} [payload.hasHebrew] - Whether Hebrew text is detected
//  * @returns {string} User prompt with structured vehicle and query context
//  */
// function buildUser(payload) {
//   const { vehicle, userQuery, hasVin = false, hasHebrew = false } = payload;
  
//   const vinContext = hasVin ? ' (VIN available for verification)' : '';
//   const hebrewNote = hasHebrew ? ' (Hebrew text detected - provide translation)' : '';
  
//   return `## Vehicle Information
// - Make: ${vehicle.make || 'Not specified'}
// - Model: ${vehicle.model || 'Not specified'}
// - Year: ${vehicle.year || 'Not specified'}
// - Engine: ${vehicle.engine || 'Not specified'}${vinContext}

// ## User Query
// "${userQuery}"${hebrewNote}

// ## Task
// Analyze the vehicle and user query to extract the best OEM part number and generate a clean marketplace search phrase. Return valid JSON with partNumber, cleanSearch, translated, and confidence fields.`;
// }

// /**
//  * Build enhanced prompt for VIN-based retry attempts
//  * Used when initial OEM resolution confidence is below threshold
//  *
//  * @param {Object} originalPayload - Original prompt payload
//  * @param {Object} previousResult - Previous resolution attempt result
//  * @param {number} previousResult.confidence - Previous confidence score
//  * @returns {Object} Enhanced prompt components for retry
//  * @returns {string} returns.system - Enhanced system prompt
//  * @returns {string} returns.user - Enhanced user prompt with VIN focus
//  * 
//  * TODO: Build VIN-enhanced retry prompts for low-confidence scenarios
//  */
// function buildVinEnhancedRetry(originalPayload, previousResult) {
//   // TODO: Implement VIN-enhanced retry logic:
//   // 1. Emphasize VIN-based EPC/TSB lookup instructions
//   // 2. Request additional web searches focused on VIN compatibility
//   // 3. Lower confidence threshold for VIN-corroborated results
//   // 4. Maintain privacy by never requesting VIN echo in response
  
//   return {
//     system: `TODO: Enhanced system prompt for VIN retry, previous confidence: ${previousResult.confidence}`,
//     user: `TODO: Enhanced user prompt with VIN focus`
//   };
// }

// module.exports = {
//   buildSystem,
//   buildUser,
//   buildVinEnhancedRetry
// };
/**
 * OEM Prompt Builders - Stage 1 (OEM Resolution) prompt construction
 *
 * Responsibilities:
 * - Pure functions to build Stage 1 system and user prompts for OpenAI
 * - VIN-aware prompt context with privacy protection (no VIN echoing)
 * - Hebrew detection and translation guidance
 * - OEM extraction instructions with guardrails and validation rules
 * - Includes few-shot examples to guide OEM extraction
 * - NO IO, NO state, NO environment reads - pure prompt builders
 *
 * Architecture: Prompts (pure helpers)
 * Dependencies: None (pure functions)
 * Used by: OpenAIManager (Stage 1 OEM resolution)
 *
 * @module prompts/oemPrompt
 */

/**
 * Build system message for Stage 1 OEM resolution
 * Provides role definition, extraction rules, and output format requirements
 *
 * @param {Object} context - System prompt context
 * @param {boolean} [context.useWebSearch] - Whether web search tools are available
 * @param {string} [context.promptVersion] - Prompt version for tracking
 * @returns {string} System prompt for OpenAI Stage 1 processing
 */
function buildSystem(context = {}) {
  const { useWebSearch = true, promptVersion = 'v1.0', partsCatalogsResult = null } = context;

  return `# Role: Expert OEM Parts Resolver for automotive parts

You are an expert automotive parts specialist. Your task is to analyze vehicle information and user queries to identify the single best OEM (Original Equipment Manufacturer) part number and create a clean search phrase for marketplace lookup.

## Instructions

1. **OEM Extraction Rules**:
   - Look for alphanumeric part numbers ≥5 characters with optional dashes/spaces
   - BMW OEM numbers are usually 11 digits numeric (e.g., 34116798917)
   - EXCLUDE: ASIN codes, EAN/UPC codes, SKU/seller codes, phone numbers, prices
   - Prefer official manufacturer part numbers over aftermarket equivalents
   - Do not invent or guess OEM numbers - only use what's explicitly mentioned or commonly known in OEM catalogues

2. **VIN Usage** (when available):
   - Use VIN context to verify part compatibility with EPC/TSB sources
   - NEVER echo or include VIN in any output field
   - VIN is for verification only, not for output

3. **Hebrew Translation** (when detected):
   - Include both Hebrew original and English translation in 'translated' field
   - Format: "הטקסט בעברית — English translation"
   - Leave empty string if no Hebrew detected

4. **Clean Search Generation**:
   - Always include vehicle Make, Model, Year in search phrase  
   - Format: "<Make> <Model> <Year> <component> OEM <partNumber?>"
   - Use 3-7 ASCII tokens, no quotes or special symbols
   - If no component clear, use "OEM genuine"

5. **Confidence Scoring**:
   - ≥0.90: Exact OEM match with vehicle compatibility
   - 0.60-0.85: Multiple plausible candidates
   - 0.30-0.50: Loose inference only
   - 0.00: No reasonable candidate found

6. **Parts-Catalogs Integration**:${partsCatalogsResult?.oemPart ? `
   - **OEM Candidate Found**: "${partsCatalogsResult.oemPart}" (source: parts-catalogs.com, confidence: ${partsCatalogsResult.confidence})
   - Consider this candidate but verify compatibility with the user query
   - If this OEM matches the user's request, increase confidence to ≥0.90
   - If uncertain about match, use lower confidence score` : `
   - Parts-Catalogs integration is scaffolded but currently disabled
   - Rely on your knowledge and web search capabilities for OEM identification`}

${useWebSearch ? '7. **Web Search**: Use web_search tool for EPC/TSB/manufacturer verification when confidence < 0.90' : ''}

## Output Format
Return ONLY valid JSON matching the required schema. Never include explanations or markdown.

## Examples

### Example 1
Vehicle: BMW X5 G05 2020
User Query: "front brakes"
→ {
  "partNumber": "34116798917",
  "cleanSearch": "front brakes BMW X5 2020",
  "translated": "front brakes",
  "confidence": 0.9
}

### Example 2
Vehicle: Audi A4 B9 2018
User Query: "oil filter"
→ {
  "partNumber": "06L115562",
  "cleanSearch": "oil filter Audi A4 2018",
  "translated": "oil filter",
  "confidence": 0.9
}

### Example 3
Vehicle: Toyota Corolla 2017
User Query: "מצתים" (Hebrew text detected - spark plugs)
→ {
  "partNumber": "90919-01210",
  "cleanSearch": "spark plugs Toyota Corolla 2017",
  "translated": "מצתים — spark plugs",
  "confidence": 0.9
}`;
}

/**
 * Build user message for Stage 1 OEM resolution
 * Formats vehicle context and user query for OEM extraction
 *
 * @param {Object} payload - User prompt payload
 * @param {Object} payload.vehicle - Vehicle context
 * @param {string} payload.vehicle.make - Vehicle make
 * @param {string} payload.vehicle.model - Vehicle model  
 * @param {string|number} payload.vehicle.year - Vehicle year
 * @param {string} [payload.vehicle.engine] - Engine specification
 * @param {boolean} [payload.hasVin] - VIN availability flag (for context, no raw VIN)
 * @param {string} payload.userQuery - Raw user search query
 * @param {boolean} [payload.hasHebrew] - Whether Hebrew text is detected
 * @returns {string} User prompt with structured vehicle and query context
 */
function buildUser(payload) {
  const { vehicle, userQuery, hasVin = false, hasHebrew = false, partsCatalogsResult = null } = payload;

  const vinContext = hasVin ? ' (VIN available for verification)' : '';
  const hebrewNote = hasHebrew ? ' (Hebrew text detected - provide translation)' : '';

  return `## Vehicle Information
- Make: ${vehicle.make || 'Not specified'}
- Model: ${vehicle.model || 'Not specified'}
- Year: ${vehicle.year || 'Not specified'}
- Engine: ${vehicle.engine || 'Not specified'}${vinContext}

## User Query
"${userQuery}"${hebrewNote}

${partsCatalogsResult?.oemPart ? `## Parts-Catalogs Context
An external parts catalog search found OEM candidate: "${partsCatalogsResult.oemPart}" for this vehicle.
Please verify if this candidate is relevant to the user's query and incorporate it appropriately.

` : ''}## Task
Analyze the vehicle and user query to extract the best OEM part number and generate a clean marketplace search phrase. Return valid JSON with partNumber, cleanSearch, translated, and confidence fields.`;
}

/**
 * Build enhanced prompt for VIN-based retry attempts
 * Used when initial OEM resolution confidence is below threshold
 *
 * @param {Object} originalPayload - Original prompt payload
 * @param {Object} previousResult - Previous resolution attempt result
 * @param {number} previousResult.confidence - Previous confidence score
 * @returns {Object} Enhanced prompt components for retry
 * @returns {string} returns.system - Enhanced system prompt
 * @returns {string} returns.user - Enhanced user prompt with VIN focus
 */
function buildVinEnhancedRetry(originalPayload, previousResult) {
  // Enhanced retry focuses more on VIN compatibility checks
  return {
    system: `# VIN-Enhanced Retry Prompt

You are an expert OEM resolver. Previous attempt confidence was ${previousResult.confidence}.
Re-analyze using VIN-based EPC/TSB compatibility (without echoing VIN).
If confidence improves due to VIN corroboration, return updated JSON.`,
    user: `## VIN Retry Context
Re-analyze the previous user query with focus on VIN compatibility.
Original Payload: ${JSON.stringify(originalPayload)}
Do not output VIN in response.`
  };
}

module.exports = {
  buildSystem,
  buildUser,
  buildVinEnhancedRetry
};
