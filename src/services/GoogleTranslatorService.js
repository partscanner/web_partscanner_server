/**
 * Google Translator Service - Translation service with provider abstraction
 *
 * Phase 08: Provider wrapper with env config checks and placeholder implementation
 *
 * Responsibilities:
 * - Translate non-English userQuery text to English
 * - Handle API authentication and rate limiting
 * - Provide error handling for translation failures
 * - Return plain English strings (not JSON structures)
 *
 * Architecture: Service (external I/O only)
 * Dependencies: Google Translate API (v2/v3 provider to be added in future phase)
 * Used by: MarketplacesController
 *
 * Per tools/BackendArchitecture.md:
 * - Translation affects ONLY userQuery
 * - Vehicle fields (maker, model, year, engine, subModel) remain unchanged
 * - Return HTTP 503 if translation service is unavailable
 *
 * @module services/GoogleTranslatorService
 */

import { logger } from '../utils/logger.js';
import { AppError } from '../errors/AppError.js';

/**
 * Internal state for test injection
 * @private
 */
let _mockProvider = null;

/**
 * Check if Google Translate service is enabled and configured
 *
 * @returns {boolean} True if service is configured and enabled
 */
function isConfigured() {
  const enabled = process.env.GOOGLE_TRANSLATE_ENABLED === 'true';
  
  // Optional config - may not be present in development
  const hasProjectId = Boolean(process.env.GOOGLE_TRANSLATE_PROJECT_ID);
  const hasCredentials = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);

  logger.debug(
    {
      enabled,
      hasProjectId,
      hasCredentials,
    },
    'google-translator:config-check'
  );

  return enabled && (hasProjectId || hasCredentials);
}

/**
 * Provider-specific translation function (placeholder for v2/v3 implementation)
 *
 * TODO (Phase 09+): Replace with actual Google Cloud Translation API call
 * Options:
 * - @google-cloud/translate v2 (simpler, REST-based)
 * - @google-cloud/translate v3 (advanced features, regional endpoints)
 *
 * @param {string} text - Text to translate
 * @param {Object} options - Translation options
 * @returns {Promise<string>} Translated English text
 * @throws {Error} If translation fails
 * @private
 */
async function callGoogleTranslateProvider(text, options = {}) {
  // Test injection: allow tests to provide a mock provider
  if (_mockProvider) {
    return await _mockProvider(text, options);
  }

  // TODO (Phase 09+): Implement actual Google Cloud Translation API call
  // Example for v2:
  //   const { Translate } = require('@google-cloud/translate').v2;
  //   const translate = new Translate({
  //     projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
  //     keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
  //   });
  //   const [translation] = await translate.translate(text, 'en');
  //   return translation;
  //
  // Example for v3:
  //   const { TranslationServiceClient } = require('@google-cloud/translate').v3;
  //   const client = new TranslationServiceClient();
  //   const [response] = await client.translateText({
  //     parent: `projects/${projectId}/locations/global`,
  //     contents: [text],
  //     targetLanguageCode: 'en',
  //   });
  //   return response.translations[0].translatedText;

  logger.warn(
    {
      text: text.substring(0, 50) + (text.length > 50 ? '...' : ''),
      textLength: text.length,
      targetLang: 'en',
    },
    'google-translator:provider:not-implemented'
  );

  throw new Error('Google Translate provider not implemented - awaiting v2/v3 integration');
}

/**
 * Translate text to English using Google Translate API
 *
 * @param {string} text - Text to translate (non-English userQuery)
 * @param {Object} [options] - Translation options
 * @param {string} [options.sourceLanguage] - Source language code (auto-detect if not provided)
 * @param {string} [options.targetLanguage='en'] - Target language (always 'en' for this service)
 * @returns {Promise<string>} Translated English text
 * @throws {AppError} SERVICE_UNAVAILABLE (503) if translation service is unavailable or fails
 */
async function translateToEnglish(text, options = {}) {
  // Input validation
  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Translation text cannot be empty',
      { text }
    );
  }

  // Check if service is configured
  if (!isConfigured()) {
    logger.warn(
      {
        text: text.substring(0, 50) + (text.length > 50 ? '...' : ''),
        reason: 'service_not_configured',
        envVars: {
          GOOGLE_TRANSLATE_ENABLED: process.env.GOOGLE_TRANSLATE_ENABLED,
          hasProjectId: Boolean(process.env.GOOGLE_TRANSLATE_PROJECT_ID),
          hasCredentials: Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS),
        },
      },
      'google-translator:unavailable'
    );

    throw new AppError(
      'SERVICE_UNAVAILABLE',
      503,
      'Translation service is not configured or enabled',
      {
        code: 'TRANSLATION_UNAVAILABLE',
        reason: 'Google Translate service is not configured',
        hint: 'Set GOOGLE_TRANSLATE_ENABLED=true and provide credentials',
      }
    );
  }

  const startTime = Date.now();

  try {
    logger.info(
      {
        textLength: text.length,
        sourceLanguage: options.sourceLanguage || 'auto',
        targetLanguage: options.targetLanguage || 'en',
      },
      'google-translator:translate:start'
    );

    // Call provider (placeholder - throws until v2/v3 implemented)
    const translatedText = await callGoogleTranslateProvider(text, options);

    const latency = Date.now() - startTime;

    logger.info(
      {
        textLength: text.length,
        translatedLength: translatedText.length,
        latencyMs: latency,
      },
      'google-translator:translate:success'
    );

    return translatedText;
  } catch (error) {
    const latency = Date.now() - startTime;

    logger.error(
      {
        error: error.message,
        textLength: text.length,
        latencyMs: latency,
      },
      'google-translator:translate:error'
    );

    // Re-throw as SERVICE_UNAVAILABLE (503) per architecture
    throw new AppError(
      'SERVICE_UNAVAILABLE',
      503,
      'Translation service failed',
      {
        code: 'TRANSLATION_FAILED',
        originalError: error.message,
        hint: 'Translation service is temporarily unavailable',
      }
    );
  }
}

/**
 * Check if Google Translate service is available and configured
 *
 * @returns {Promise<boolean>} True if service is ready, false otherwise
 */
async function isAvailable() {
  try {
    const configured = isConfigured();

    if (!configured) {
      logger.debug({}, 'google-translator:availability:not-configured');
      return false;
    }

    // TODO (Phase 09+): Add actual health check to Google Cloud Translation API
    // For now, return true if configured (optimistic availability)
    logger.debug({}, 'google-translator:availability:configured-but-not-verified');
    return true; // Optimistic - assume configured = available
  } catch (error) {
    logger.error(
      {
        error: error.message,
      },
      'google-translator:availability:error'
    );
    return false;
  }
}

/**
 * Set a mock provider for testing
 * @param {Function|null} provider - Mock function(text, options) => Promise<string>
 * @private
 * @testonly
 */
function setMockProvider(provider) {
  _mockProvider = provider;
}

/**
 * Reset mock provider (for test cleanup)
 * @private
 * @testonly
 */
function resetMockProvider() {
  _mockProvider = null;
}

export { translateToEnglish, isAvailable, isConfigured, setMockProvider, resetMockProvider };
