// TODO(Phase 08): LEGACY FILE - Replace with GoogleTranslatorService
// This file uses OpenAIService directly for Hebrew-to-English translation
// 
// Migration plan (Phase 08):
// 1. Implement services/GoogleTranslatorService.js::translateToEnglish()
// 2. Update MarketplacesController to use Google Translate directly
// 3. Delete this file after cleanSearchBuilder.js is removed
//
// Current status: LEGACY - called by cleanSearchBuilder.js (active flow)

/**
 * Part Translation - Strict translate-only LLM for Hebrew car parts
 * 
 * Responsibilities:
 * - Translate Hebrew automotive part phrases to validated English
 * - Return only ASCII English 2-40 char part names (no Hebrew, no placeholders)
 * - Validate output against strict rules (no "part", "item", "component")
 * - Retry once on invalid output with stricter prompt
 * - Throw error if validation fails after retry (no silent fallbacks)
 * 
 * Architecture: Utils (stateless helper)
 * Dependencies: OpenAIService (transport), AppError (validation failures)
 * Used by: cleanSearchBuilder (Hebrew dict-miss fallback)
 * 
 * @module utils/translatePart
 */

const OpenAIService = require('../integrations/OpenAIService');
const { AppError } = require('../errors/AppError');
const { logger } = require('./logger');
const { config } = require('../config/env');

// Forbidden generic words that are not acceptable part names
const FORBIDDEN_GENERICS = ['part', 'item', 'component', 'accessory', 'spare part', 'auto part', 'car part'];

// Hebrew character range regex
const HEBREW_REGEX = /[\u0590-\u05FF]/;

// ASCII printable characters only (space through tilde)
const ASCII_REGEX = /^[\x20-\x7E]+$/;

/**
 * Validate translated part output
 * @param {string} text - Translated text to validate
 * @returns {Object} { valid: boolean, reason: string }
 */
function validateTranslation(text) {
  if (!text || typeof text !== 'string') {
    return { valid: false, reason: 'Empty or non-string output' };
  }

  const trimmed = text.trim();
  
  // Length validation
  if (trimmed.length < 2 || trimmed.length > 40) {
    return { valid: false, reason: `Length ${trimmed.length} outside range 2-40` };
  }

  // ASCII-only validation
  if (!ASCII_REGEX.test(trimmed)) {
    return { valid: false, reason: 'Contains non-ASCII characters' };
  }

  // No Hebrew validation
  if (HEBREW_REGEX.test(trimmed)) {
    return { valid: false, reason: 'Contains Hebrew characters' };
  }

  // Forbidden generic words
  const lowerTrimmed = trimmed.toLowerCase();
  for (const forbidden of FORBIDDEN_GENERICS) {
    if (lowerTrimmed === forbidden || lowerTrimmed.includes(forbidden)) {
      return { valid: false, reason: `Contains forbidden generic: "${forbidden}"` };
    }
  }

  return { valid: true, reason: '' };
}

/**
 * Call LLM for translation
 * @param {string} text - Text to translate
 * @param {boolean} isRetry - Whether this is a retry attempt
 * @param {string} previousReason - Reason for previous failure (if retry)
 * @param {Object} context - Vehicle context for better translation
 * @returns {Promise<string>} Raw LLM response
 */
async function callLLM(text, isRetry = false, previousReason = '', context = {}) {
  const baseSystemPrompt = 
    'Translate automotive part phrases to specific English car part names for search.\n\n' +
    'STRICT RULES:\n' +
    '- Output ONLY the English part name (no quotes, no extra words)\n' +
    '- Length: 2-40 characters\n' +
    '- ASCII only (letters, spaces, hyphens)\n' +
    '- Be SPECIFIC: "brake pads" NOT "part" or "item" or "component"\n' +
    '- Examples: oil filter, brake pads, steering wheel cover, water pump, cabin air filter\n' +
    '- FORBIDDEN: part, item, component, accessory, spare part\n' +
    '- Do NOT translate numbers/codes\n' +
    '- If already English, return as-is';

  let systemPrompt = baseSystemPrompt;
  
  if (isRetry) {
    systemPrompt += `\n\n⚠️ RETRY: Your previous answer was INVALID.\nReason: ${previousReason}\nProvide a SPECIFIC car part name that meets ALL constraints.`;
  }

  // Add vehicle context if available
  let userPrompt = text;
  if (context.maker || context.model || context.year) {
    const vehicleInfo = [context.maker, context.model, context.year].filter(Boolean).join(' ');
    userPrompt = `Part: ${text}\nVehicle: ${vehicleInfo}`;
  }

  const model = config.openai.model || 'gpt-4o-mini';
  const maxTokens = isRetry ? 40 : 30;

  const response = await OpenAIService.responses.create({
    model,
    max_output_tokens: maxTokens,
    temperature: isRetry ? 0.3 : 0.0, // Slightly higher temperature on retry
    text: {
      format: { type: "text" }
    },
    input: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]
  });

  const rawText = response?.output?.[0]?.text || '';
  return String(rawText).trim().toLowerCase();
}

/**
 * Translate automotive part phrase to English using LLM with strict validation
 * @param {string} text - Hebrew or mixed-language part phrase
 * @param {Object} [options] - Translation options
 * @param {boolean} [options.enableLogging=true] - Enable debug logging
 * @param {string} [options.maker] - Vehicle maker for context
 * @param {string} [options.model] - Vehicle model for context
 * @param {number} [options.year] - Vehicle year for context
 * @param {string} [options.engine] - Engine code for context
 * @returns {Promise<string>} Validated English part phrase (2-40 chars, ASCII only)
 * @throws {AppError} TRANSLATION_FAILED if validation fails after retry
 */
async function translatePartToEnglish(text, options = {}) {
  const { enableLogging = true, maker, model, year, engine } = options;
  const traceEnabled = process.env.CLEAN_SEARCH_TRACE === '1';
  
  if (traceEnabled) console.log('[TRACE:HEB-MISS:ENTER]', { userQuery: text });
  
  if (!text || typeof text !== 'string') {
    throw new AppError('TRANSLATION_FAILED', 400, 'Invalid input: empty or non-string query');
  }

  const trimmedText = text.trim();
  if (!trimmedText) {
    throw new AppError('TRANSLATION_FAILED', 400, 'Invalid input: empty query after trimming');
  }

  // Check if OpenAI is enabled
  const openaiEnabled = config.openai.enabled;
  if (!openaiEnabled) {
    throw new AppError('TRANSLATION_FAILED', 503, 'OpenAI service is disabled');
  }

  const context = { maker, model, year, engine };
  const normalizedQuery = trimmedText;
  if (traceEnabled) console.log('[TRACE:HEB-MISS:LLM:REQ]', { q: normalizedQuery, context });

  try {
    // First attempt
    let llmRaw = await callLLM(normalizedQuery, false, '', context);
    if (traceEnabled) console.log('[TRACE:HEB-MISS:LLM:RESP]', { llmRaw, attempt: 1 });
    
    let validation = validateTranslation(llmRaw);
    if (traceEnabled) console.log('[TRACE:HEB-MISS:VALID]', { partEn: llmRaw, valid: validation.valid, reason: validation.reason, attempt: 1 });
    
    // Retry once if validation fails
    if (!validation.valid) {
      if (enableLogging) {
        console.log(`[LLM-TRANSLATE-RETRY] First attempt invalid: ${validation.reason}`);
      }
      
      llmRaw = await callLLM(normalizedQuery, true, validation.reason, context);
      if (traceEnabled) console.log('[TRACE:HEB-MISS:LLM:RESP]', { llmRaw, attempt: 2 });
      
      validation = validateTranslation(llmRaw);
      if (traceEnabled) console.log('[TRACE:HEB-MISS:VALID]', { partEn: llmRaw, valid: validation.valid, reason: validation.reason, attempt: 2 });
    }

    // If still invalid after retry, throw error (NO placeholders)
    if (!validation.valid) {
      const error = new AppError(
        'TRANSLATION_FAILED',
        400,
        `Unable to translate "${trimmedText}" to valid English part name after retry: ${validation.reason}`
      );
      
      if (enableLogging) {
        console.error(`[LLM-TRANSLATE-FAILED] "${trimmedText}" -> ${validation.reason}`);
        logger.error({
          input: trimmedText,
          output: llmRaw,
          reason: validation.reason,
          attempts: 2
        }, 'translatePart:validation-failed');
      }
      
      throw error;
    }

    // Success: return validated English part
    const partEn = llmRaw;
    if (traceEnabled) console.log('[TRACE:HEB-MISS:OUT]', { partEn });
    
    if (enableLogging) {
      console.log(`[LLM-TRANSLATE] "${trimmedText}" -> "${partEn}"`);
      logger.info({
        input: trimmedText,
        output: partEn,
        attempts: validation.valid ? 1 : 2
      }, 'translatePart:success');
    }

    return partEn;

  } catch (error) {
    // If it's already an AppError from validation, re-throw
    if (error.name === 'AppError') {
      throw error;
    }
    
    // Network/API errors
    if (enableLogging) {
      console.error(`[LLM-TRANSLATE-ERROR] "${trimmedText}" -> ${error?.message}`);
      logger.error({
        input: trimmedText,
        error: error.message,
        errorCode: error.code
      }, 'translatePart:api-error');
    }

    throw new AppError(
      'TRANSLATION_FAILED',
      503,
      `Translation service error: ${error.message}`
    );
  }
}

module.exports = {
  translatePartToEnglish,
  validateTranslation, // Export for testing
  FORBIDDEN_GENERICS // Export for testing
};

