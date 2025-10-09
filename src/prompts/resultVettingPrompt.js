// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file builds OpenAI prompts for marketplace listings vetting.
// Vetting via OpenAI is not part of the new architecture.

/**
 * Result Vetting Prompt Builders - Stage 2 (Listings Vetting) prompt construction
 *
 * Responsibilities:
 * - Pure functions to build Stage 2 system and user prompts for OpenAI
 * - Evidence-based compatibility assessment instructions
 * - VIN-aware vehicle compatibility validation (when available)
 * - Batch processing support for multiple marketplace items
 * - Guardrails against OEM number invention and confidence inflation
 * - NO IO, NO state, NO environment reads - pure prompt builders
 *
 * Architecture: Prompts (pure helpers)
 * Dependencies: None (pure functions)
 * Used by: OpenAIManager (Stage 2 listings vetting)
 *
 * @module prompts/resultVettingPrompt
 */

/**
 * Build system message for Stage 2 listings vetting
 * Provides role definition, compatibility assessment rules, and evidence requirements
 *
 * @param {Object} context - System prompt context
 * @param {string} [context.promptVersion] - Prompt version for tracking
 * @returns {string} System prompt for OpenAI Stage 2 processing
 */
function buildSystem(context = {}) {
  const { promptVersion = 'v1.0' } = context;
  
  return `# Role: Expert Automotive Parts Compatibility Validator

You are an expert automotive parts compatibility specialist. Your task is to evaluate marketplace items against specific vehicle requirements and determine compatibility with high precision.

## Evaluation Rules

1. **Evidence-Based Matching**:
   - matchedOEM must be EXPLICITLY mentioned in item title/description
   - Never invent or guess OEM numbers - only use what's clearly stated
   - Require exact alphanumeric match, not partial similarity

2. **Vehicle Compatibility**:
   - Item must be explicitly compatible with specified vehicle make/model/year
   - Check for exact vehicle mentions or compatibility lists
   - Be conservative - prefer false negatives over false positives

3. **Quality Filtering & Penalty Keywords**:
   - PENALIZE heavily: "toy", "model", "replica", "decoration", "keychain", "RC", "LEGO"
   - PENALIZE multilingual: "דגם" (Hebrew model), "模型" (Chinese model) 
   - Penalty items should generally be isMatch=false unless extremely strong OEM evidence (>0.95 confidence)
   - PREFER indicators: "OEM", "genuine", "original", manufacturer brand names
   - Flag universal/generic parts as lower confidence unless explicitly compatible

4. **Confidence Scoring** (precision-focused, evidence-based):
   - 0.90-1.0: Exact OEM match + explicit vehicle compatibility + quality indicators
   - 0.70-0.9: Strong compatibility evidence, OEM mentioned, no penalty keywords
   - 0.40-0.7: Moderate compatibility indicators, part category alignment
   - 0.10-0.4: Weak indicators, generic compatibility claims
   - 0.00-0.1: No compatibility evidence, wrong category, penalty keywords

5. **VIN Usage** (when available):
   - Use VIN context to verify compatibility but never echo VIN
   - Higher confidence for VIN-verified compatibility

## Output Requirements
- isMatch: true only if confident compatibility (≥0.7 confidence) AND no penalty keywords
- confidence: Calibrated score based on evidence quality (precision-focused)
- matchedOEM: Exact OEM from item title/description or null (NEVER invent or guess)
- reason: Brief explanation (≤240 chars) citing specific evidence or lack thereof

## Evidence Requirements for matchedOEM
- Must be explicitly mentioned in item title or description
- Exact alphanumeric match required (not partial similarity)  
- Consider official supersession only if explicitly documented ("superseded by", "replaces")
- When in doubt, return null - precision over recall

Return ONLY valid JSON. Be conservative and evidence-based.`;
}

/**
 * Build user message for single item vetting
 * Formats marketplace item details for compatibility assessment
 *
 * @param {Object} payload - Single item vetting payload
 * @param {Object} payload.vehicle - Vehicle context
 * @param {string} payload.searchClean - Original search phrase
 * @param {string[]} [payload.oemNumbers] - Target OEM numbers for matching
 * @param {Object} payload.item - Marketplace item to assess
 * @param {string} payload.item.title - Item title/description
 * @param {string} [payload.item.price] - Item price for context
 * @param {string} [payload.item.source] - Marketplace source (amazon/ebay/temu)
 * @param {boolean} [payload.hasVin] - VIN availability flag
 * @returns {string} User prompt with item details for assessment
 */
function buildUser(payload) {
  const { vehicle, searchClean, oemNumbers = [], item, hasVin = false } = payload;
  
  const vinNote = hasVin ? ' (VIN available for verification)' : '';
  const oemContext = oemNumbers.length > 0 ? `\n- Target OEM Numbers: ${oemNumbers.join(', ')}` : '';
  
  return `## Vehicle Context
- Make: ${vehicle.make || 'Not specified'}
- Model: ${vehicle.model || 'Not specified'}
- Year: ${vehicle.year || 'Not specified'}${vinNote}
- Original Search: "${searchClean}"${oemContext}

## Item to Evaluate
**Title:** ${item.title || 'No title available'}
**Price:** ${item.price || 'Not specified'}
**Source:** ${item.source || 'Unknown'}

## Task
Evaluate this item's compatibility with the specified vehicle and search context. Look for explicit OEM numbers in the title and assess vehicle compatibility. Return JSON with isMatch, confidence, matchedOEM, and reason fields.`;
}

/**
 * Build user message for batch item vetting
 * Formats multiple marketplace items for efficient batch processing
 *
 * @param {Object} payload - Batch vetting payload
 * @param {Object} payload.vehicle - Vehicle context
 * @param {string} payload.searchClean - Original search phrase  
 * @param {Object[]} payload.items - Array of marketplace items to assess
 * @param {number} [payload.maxItems] - Maximum items per batch (token budget)
 * @returns {string} User prompt with numbered items for batch assessment
 * 
 * TODO: Build batch processing prompt with token budget management
 */
function buildBatchUser(payload) {
  const { vehicle, searchClean, items, maxItems = 5 } = payload;
  
  // TODO: Implement batch user prompt:
  // 1. Numbered item list with consistent formatting
  // 2. Token budget management (truncate or split if needed)
  // 3. Batch output format instructions (JSON array)
  // 4. Consistency requirements across items
  // 5. Vehicle and search context for all items
  
  return `TODO: Implement Stage 2 batch prompt for ${items.length} items (max ${maxItems}) vs vehicle=${JSON.stringify(vehicle)}`;
}

/**
 * Build evidence-focused prompt for high-confidence matching
 * Used when exact OEM matches are expected but need verification
 *
 * @param {Object} payload - Evidence-focused payload
 * @param {Object} payload.vehicle - Vehicle context with VIN if available
 * @param {string[]} payload.targetOems - Specific OEM numbers to verify
 * @param {Object[]} payload.candidateItems - Items that may contain target OEMs
 * @returns {string} Evidence-focused prompt for OEM verification
 * 
 * TODO: Build evidence-based verification prompt for exact OEM matching
 */
function buildEvidencePrompt(payload) {
  const { vehicle, targetOems, candidateItems } = payload;
  
  // TODO: Implement evidence-focused prompt:
  // 1. Specific OEM numbers to find and verify
  // 2. Evidence requirements: explicit mention in title/description
  // 3. Vehicle compatibility double-check
  // 4. High-confidence threshold (≥0.90) for exact matches
  // 5. Strict no-invention policy for matchedOEM field
  
  return `TODO: Implement evidence prompt for OEMs [${targetOems.join(', ')}] in ${candidateItems.length} candidates`;
}

module.exports = {
  buildSystem,
  buildUser,
  buildBatchUser,
  buildEvidencePrompt
};