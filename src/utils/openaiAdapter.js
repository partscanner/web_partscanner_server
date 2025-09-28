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
 * @param {string} [context.year] - Vehicle year
 * @returns {Promise<Object>} Translation result
 */
async function translateHebrew(hebrewText, context = {}) {
  try {
    // Build minimal vehicle context for OpenAI
    const vehicle = {
      make: context.maker || 'UNKNOWN',
      model: context.model || 'UNKNOWN', 
      year: context.year || new Date().getFullYear()
    };
    
    // Add defensive guard to prevent future regressions
    if (!OpenAIManager?.generateCleanSearch) {
      throw new Error('OpenAIManager.generateCleanSearch is not available');
    }
    
    // Call existing OpenAI generateCleanSearch function  
    const result = await OpenAIManager.generateCleanSearch({
      maker: vehicle.make,
      model: vehicle.model, 
      year: vehicle.year,
      userQuery: hebrewText,
      subModel: null,
      engine: null,
      correlationId: `translate-${Date.now()}`
    });
    
    // Extract translated part from cleanSearch result
    let translatedPart = '';
    
    if (result && result.translated) {
      translatedPart = result.translated.trim().toLowerCase();
    } else if (result && result.termsUsed && result.termsUsed.part) {
      translatedPart = result.termsUsed.part.trim().toLowerCase();
    }
    
    return {
      translated: translatedPart,
      confidence: result.confidence || 0.75,
      cleanSearch: result.cleanSearch || '',
      success: true
    };
    
  } catch (error) {
    logger.error({
      hebrewText,
      context,
      error: error.message
    }, 'openai-adapter:translate-hebrew:error');
    
    return {
      translated: '',
      confidence: 0.0,
      cleanSearch: '',
      success: false,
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
