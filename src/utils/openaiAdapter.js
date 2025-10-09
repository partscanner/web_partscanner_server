// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file is already commented out and represents the old OpenAI translation approach.
// Translation will use Google Translate service in the new architecture.

// /**
//  * OpenAI Translation Adapter - Bridge to existing OpenAI functionality
//  * 
//  * Responsibilities:
//  * - Provide simple translation interface for cleanSearchBuilder
//  * - Adapt existing OpenAIManager.cleanSearch for Hebrew translation
//  * - Handle OpenAI service configuration and error handling
//  * - Extract just the translated part from OpenAI responses
//  * 
//  * Architecture: Utils (adapter layer)
//  * Dependencies: OpenAIManager (existing)
//  * Used by: cleanSearchBuilder for Hebrew translation fallback
//  * 
//  * @module utils/openaiAdapter
//  */

// const OpenAIManager = require('../managers/OpenAIManager');
// const { logger } = require('./logger');

// /**
//  * Translate Hebrew text using existing OpenAI cleanSearch functionality
//  * @param {string} hebrewText - Hebrew text to translate
//  * @param {Object} [context] - Optional context for better translation
//  * @param {string} [context.maker] - Vehicle maker
//  * @param {string} [context.model] - Vehicle model
//  * @param {string} [context.year] - Vehicle year
//  * @returns {Promise<Object>} Translation result
//  */
// async function translateHebrew(hebrewText, context = {}) {
//   try {
//     // Build minimal vehicle context for OpenAI
//     const vehicle = {
//       make: context.maker || 'UNKNOWN',
//       model: context.model || 'UNKNOWN', 
//       year: context.year || new Date().getFullYear()
//     };
    
//     console.log('[ADAPTER.translateHebrew] input:', { text: hebrewText, ctx: context });
    
//     // Add defensive guard to prevent future regressions
//     if (!OpenAIManager?.generateCleanSearch) {
//       throw new Error('OpenAIManager.generateCleanSearch is not available');
//     }
    
//     // Call existing OpenAI generateCleanSearch function  
//     const result = await OpenAIManager.generateCleanSearch({
//       maker: vehicle.make,
//       model: vehicle.model, 
//       year: vehicle.year,
//       userQuery: hebrewText,
//       subModel: null,
//       engine: null,
//       correlationId: `translate-${Date.now()}`
//     });
    
//     console.log('[ADAPTER.translateHebrew] output:', JSON.stringify(result, null, 2));
    
//     // Extract translated part from cleanSearch result
//     let translatedPart = '';
    
//     if (result && result.translated) {
//       translatedPart = result.translated.trim().toLowerCase();
//     } else if (result && result.termsUsed && result.termsUsed.part) {
//       translatedPart = result.termsUsed.part.trim().toLowerCase();
//     }
    
//     return {
//       translated: translatedPart,
//       confidence: result.confidence || 0.75,
//       cleanSearch: result.cleanSearch || '',
//       success: true
//     };
    
//   } catch (error) {
//     logger.error({
//       hebrewText,
//       context,
//       error: error.message
//     }, 'openai-adapter:translate-hebrew:error');
    
//     return {
//       translated: '',
//       confidence: 0.0,
//       cleanSearch: '',
//       success: false,
//       error: error.message
//     };
//   }
// }

// /**
//  * Check if OpenAI translation is available
//  * @returns {boolean} True if OpenAI is enabled and configured
//  */
// function isTranslationAvailable() {
//   const enabled = process.env.OPENAI_ENABLED !== 'false';
//   const mode = process.env.OPENAI_MODE || 'mock';
//   const apiKey = process.env.OPENAI_API_KEY;
  
//   // Available if enabled and either in mock mode or has API key
//   return enabled && (mode === 'mock' || Boolean(apiKey));
// }

// /**
//  * Get OpenAI configuration status for logging
//  * @returns {Object} Configuration status
//  */
// function getConfigStatus() {
//   return {
//     enabled: process.env.OPENAI_ENABLED !== 'false',
//     mode: process.env.OPENAI_MODE || 'mock',
//     hasApiKey: Boolean(process.env.OPENAI_API_KEY),
//     model: process.env.OPENAI_MODEL || 'gpt-4o'
//   };
// }

// module.exports = {
//   translateHebrew,
//   isTranslationAvailable,
//   getConfigStatus
// };
/**
 * OpenAI Translation Adapter - Bridge to existing OpenAI functionality
 * 
 * Responsibilities:
 * - Provide simple translation interface for cleanSearchBuilder
 * - Adapt existing OpenAIManager.cleanSearch for Hebrew translation
 * - Handle OpenAI service configuration and error handling
 * - Extract just the translated part from OpenAI responses
 * 
 * Architecture: Utils (adapter layer)
 * Dependencies: OpenAIManager (existing)
 * Used by: cleanSearchBuilder for Hebrew translation fallback
 * 
 * @module utils/openaiAdapter
 */

const OpenAIManager = require('../managers/OpenAIManager');
const { logger } = require('./logger');

/**
 * Translate Hebrew text using existing OpenAI cleanSearch functionality
 * @param {string} hebrewText - Hebrew text to translate
 * @param {Object} [context] - Optional context for better translation
 * @param {string} [context.maker] - Vehicle maker
 * @param {string} [context.model] - Vehicle model
 * @param {string|number} [context.year] - Vehicle year
 * @param {string} [context.engine] - Optional engine (used only for fallback parsing)
 * @param {string} [context.subModel] - Optional subModel (used only for fallback parsing)
 * @returns {Promise<Object>} Translation result
 */
async function translateHebrew(hebrewText, context = {}) {
  try {
    // Build minimal vehicle context for OpenAI
    const vehicle = {
      make: context.maker || 'UNKNOWN',
      model: context.model || 'UNKNOWN',
      year: context.year || new Date().getFullYear(),
      engine: context.engine || null,
      subModel: context.subModel || null
    };

    // [BP7] Log input to translateHebrew
    console.log('[BP7] translateHebrew input', { text: hebrewText, meta: context });
    
    // [BP7a] Log ENV sanity check (model after trim)
    console.log('[BP7a] ENV sanity', {
      OPENAI_MODEL_RAW: process.env.OPENAI_MODEL,
      OPENAI_MODEL_TRIMMED: (process.env.OPENAI_MODEL || '').trim()
    });

    console.log('[ADAPTER.translateHebrew] input:', { text: hebrewText, ctx: vehicle });

    // Defensive guard
    if (!OpenAIManager?.generateCleanSearch) {
      throw new Error('OpenAIManager.generateCleanSearch is not available');
    }

    // Call existing OpenAI generateCleanSearch function
    const result = await OpenAIManager.generateCleanSearch({
      maker: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      userQuery: hebrewText,
      subModel: vehicle.subModel,
      engine: vehicle.engine,
      correlationId: `translate-${Date.now()}`
    });

    console.log('[ADAPTER.translateHebrew] output:', JSON.stringify(result, null, 2));

    // Extract translated part from cleanSearch result
    let translatedPart = '';

    if (result && typeof result.translated === 'string' && result.translated.trim().length > 0) {
      translatedPart = result.translated.trim().toLowerCase();
    } else if (result && result.termsUsed && typeof result.termsUsed.part === 'string' && result.termsUsed.part.trim().length > 0) {
      translatedPart = result.termsUsed.part.trim().toLowerCase();
    }

    // [BP8] Log output from translateHebrew
    console.log('[BP8] translateHebrew output (before fallback)', {
      translated: translatedPart,
      confidence: result?.confidence,
      cleanSearch: result?.cleanSearch
    });
    
    // --- Robust fallback: derive part from cleanSearch if still empty ---
    if ((!translatedPart || translatedPart.length === 0) && result && typeof result.cleanSearch === 'string' && result.cleanSearch.trim()) {
      const maker = String(vehicle.make || '').trim().toUpperCase();
      const model = String(vehicle.model || '').trim().toUpperCase();
      const year  = String(vehicle.year || '').trim();

      const tokens = String(result.cleanSearch).trim().split(/\s+/);

      // Remove maker tokens (can be 1+ tokens, e.g., "ALFA ROMEO")
      const makerTokens = maker.split(/\s+/).filter(Boolean);
      let idx = 0;
      for (const t of makerTokens) {
        if (tokens[idx] === t) idx++;
      }
      // Remove model, then year
      if (tokens[idx] === model) idx++;
      if (tokens[idx] === year)  idx++;

      // Remaining: "<part ...> [ENGINE] [SUBMODEL]"
      let end = tokens.length;
      const engine = vehicle.engine ? String(vehicle.engine).trim() : null;
      const subModel = vehicle.subModel ? String(vehicle.subModel).trim() : null;

      if (subModel && tokens[end - 1] === subModel) end--;
      if (engine  && tokens[end - 1] === engine)  end--;

      const partSlice = tokens.slice(idx, end);
      translatedPart = partSlice.join(' ').toLowerCase().trim();

      console.log('[ADAPTER.translateHebrew] fallback extracted part from cleanSearch =', translatedPart);
    }
    
    // [BP8] Log final output from translateHebrew
    console.log('[BP8] translateHebrew output (final)', {
      translated: translatedPart,
      confidence: (result && typeof result.confidence === 'number') ? result.confidence : 0.75,
      cleanSearch: (result && result.cleanSearch) || ''
    });

    // Normalize return shape: always use 'translated' field
    return {
      translated: translatedPart || null,
      language: 'he',
      usedLLM: true,
      confidence: (result && typeof result.confidence === 'number') ? result.confidence : 0.75,
      raw: result
    };

  } catch (error) {
    logger.error({
      hebrewText,
      context,
      error: error.message
    }, 'openai-adapter:translate-hebrew:error');

    return {
      translated: null,
      language: 'he',
      usedLLM: false,
      confidence: 0.0,
      error: error.message
    };
  }
}

/**
 * Check if OpenAI translation is available
 * @returns {boolean} True if OpenAI is enabled and configured
 */
function isTranslationAvailable() {
  const enabled = process.env.OPENAI_ENABLED !== 'false';
  const mode = process.env.OPENAI_MODE || 'mock';
  const apiKey = process.env.OPENAI_API_KEY;

  // Available if enabled and either in mock mode or has API key
  return enabled && (mode === 'mock' || Boolean(apiKey));
}

/**
 * Get OpenAI configuration status for logging
 * @returns {Object} Configuration status
 */
function getConfigStatus() {
  return {
    enabled: process.env.OPENAI_ENABLED !== 'false',
    mode: process.env.OPENAI_MODE || 'mock',
    hasApiKey: Boolean(process.env.OPENAI_API_KEY),
    model: process.env.OPENAI_MODEL || 'gpt-4o'
  };
}

module.exports = {
  translateHebrew,
  isTranslationAvailable,
  getConfigStatus
};

