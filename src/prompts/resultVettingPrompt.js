/**
 * Pure helper to build Stage 2 (result vetting) prompt/messages. No IO, no env reads.
 * 
 * Responsibilities:
 * - Pure functions that build strings/objects used by OpenAIManager
 * - Stage 2: Validate marketplace items against vehicle context + searchClean  
 * - NO IO, NO state, NO environment reads
 * - Return prompt components for OpenAIManager to use with OpenAI API
 * 
 * Input: Vehicle context + search context + marketplace items
 * Output: Prompt strings/objects for AI consumption
 * 
 * Layer: Prompts (pure helpers)
 * Used by: Managers (OpenAIManager Stage 2)
 * 
 * @module prompts/resultVettingPrompt
 */

/**
 * Build system message for result vetting (Stage 2)
 * @param {Object} context - Vetting context
 * @param {string} context.make - Vehicle make
 * @param {string} context.model - Vehicle model  
 * @param {string} context.year - Vehicle year
 * @param {string} context.searchClean - Clean search query used
 * @param {string[]} [context.oemNumbers] - Detected OEM numbers
 * @returns {string} System prompt for OpenAI
 */
function buildResultVettingSystemMessage(context) {
  const { make, model, year, searchClean, oemNumbers } = context;
  
  return `# Role: Expert Automotive Parts Validator

You are an expert automotive parts compatibility validator. Your task is to evaluate marketplace items against specific vehicle requirements and determine compatibility.

## Vehicle Context
- Make: ${make || 'Not specified'}
- Model: ${model || 'Not specified'} 
- Year: ${year || 'Not specified'}
- Search Query: "${searchClean}"
- Target OEM Numbers: ${Array.isArray(oemNumbers) ? oemNumbers.join(', ') : 'None specified'}

## Evaluation Criteria
1. **OEM Exactness**: Does the item mention exact OEM part numbers?
2. **Vehicle Compatibility**: Is the item explicitly compatible with the specified vehicle?
3. **Title Relevance**: Does the product title match the search intent?
4. **Part Category**: Does the part type match what was searched for?

## Output Format
Return JSON object with:
- "isMatch": boolean (true if item is compatible with vehicle/search)
- "confidence": number 0.0-1.0 (confidence in the match assessment)
- "matchedOEM": string or null (detected OEM number if found)
- "reason": string (brief explanation of assessment)

## Confidence Scoring
- 0.9-1.0: Exact OEM match + explicit vehicle compatibility
- 0.7-0.9: Strong compatibility indicators (model/year match, similar OEM)
- 0.4-0.7: Moderate match (part category correct, some compatibility)
- 0.0-0.4: Poor match (wrong part type, incompatible vehicle)`;
}

/**
 * Build user message with marketplace item to vet
 * @param {Object} params - Vetting parameters
 * @param {Object} params.vehicle - Vehicle context (make, model, year)
 * @param {string} params.searchClean - Original search query
 * @param {Object} params.item - Marketplace item to validate
 * @param {string} params.item.title - Product title
 * @param {string} params.item.price - Product price
 * @param {string} params.item.link - Product URL
 * @returns {string} User prompt with item details
 */
function buildResultVettingUserMessage({ vehicle, searchClean, item }) {
  return `Evaluate this marketplace item for compatibility:

**Item to Evaluate:**
- Title: "${item.title || 'No title'}"
- Price: ${item.price || 'Not specified'}
- Source: ${item.source || 'Amazon'}
- URL: ${item.link || 'Not provided'}

**Search Context:** "${searchClean}"
**Vehicle:** ${vehicle?.make || 'Unknown'} ${vehicle?.model || ''} ${vehicle?.year || ''}

Please assess compatibility and return the JSON response format specified in the system message.`;
}

/**
 * Build batch vetting user message for multiple items
 * @param {Object} params - Batch vetting parameters  
 * @param {Object} params.vehicle - Vehicle context
 * @param {string} params.searchClean - Original search query
 * @param {Object[]} params.items - Array of marketplace items
 * @returns {string} User prompt for batch validation
 */
function buildBatchVettingUserMessage({ vehicle, searchClean, items }) {
  const itemsList = items.map((item, index) => 
    `${index + 1}. "${item.title || 'No title'}" - ${item.price || 'No price'} - ${item.source || 'Unknown source'}`
  ).join('\n');

  return `Evaluate these ${items.length} marketplace items for compatibility:

**Search Context:** "${searchClean}"
**Vehicle:** ${vehicle?.make || 'Unknown'} ${vehicle?.model || ''} ${vehicle?.year || ''}

**Items to Evaluate:**
${itemsList}

Return an array of JSON objects, one for each item in the same order, using the format specified in the system message. Each object should assess that specific item's compatibility.`;
}

module.exports = {
  buildResultVettingSystemMessage,
  buildResultVettingUserMessage,
  buildBatchVettingUserMessage
};
