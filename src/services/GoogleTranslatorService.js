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

import { v2 as translateV2 } from '@google-cloud/translate';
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
 * Provider-specific translation function using Google Cloud Translation API v2
 *
 * Phase 12: Implemented with @google-cloud/translate v2 (simpler, REST-based)
 * Phase 13: Updated to support inline JSON credentials for deployment platforms
 *
 * @param {string} text - Text to translate
 * @param {Object} options - Translation options
 * @param {string} [options.sourceLanguage] - Source language code (auto-detect if not provided)
 * @param {string} [options.targetLanguage='en'] - Target language code
 * @returns {Promise<string>} Translated English text
 * @throws {Error} If translation fails
 * @private
 */
async function callGoogleTranslateProvider(text, options = {}) {
  // Test injection: allow tests to provide a mock provider
  if (_mockProvider) {
    const result = await _mockProvider(text, options);
    // Always trim results, even from mock provider
    return result.trim();
  }

  // Create Google Translate client with credentials from env
  // Supports both inline JSON and file path for backward compatibility
  const { Translate } = translateV2;
  
  // Prepare credentials configuration
  const translateConfig = {
    projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
  };
  
  // Try to parse as JSON first (for inline credentials)
  // If that fails, treat as file path (backward compatibility)
  const credsEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credsEnv) {
    try {
      // Attempt to parse as JSON
      const credentials = JSON.parse(credsEnv);
      translateConfig.credentials = credentials;
      logger.debug('google-translator:using-inline-json-credentials');
    } catch (parseError) {
      // Not JSON, treat as file path (legacy behavior)
      translateConfig.keyFilename = credsEnv;
      logger.debug('google-translator:using-file-path-credentials');
    }
  }
  
  const translate = new Translate(translateConfig);

  try {
    // Build translation options
    const translateOptions = {
      to: options.targetLanguage || 'en',
    };

    // If source language is explicitly provided, include it
    if (options.sourceLanguage && options.sourceLanguage !== 'auto') {
      translateOptions.from = options.sourceLanguage;
    }
    // Otherwise, Google Translate will auto-detect the source language

    logger.debug(
      {
        textLength: text.length,
        sourceLanguage: translateOptions.from || 'auto',
        targetLanguage: translateOptions.to,
      },
      'google-translator:provider:call'
    );

    // Call Google Cloud Translation API
    // Returns: [translation, apiResponse]
    const [translation] = await translate.translate(text, translateOptions);

    // Trim whitespace from result
    const result = translation.trim();

    logger.debug(
      {
        originalLength: text.length,
        translatedLength: result.length,
      },
      'google-translator:provider:success'
    );

    return result;
  } catch (error) {
    // Map all provider errors to a structured error for upstream handling
    logger.error(
      {
        error: error.message,
        code: error.code,
        textLength: text.length,
      },
      'google-translator:provider:error'
    );

    // Throw a plain Error (will be caught and wrapped in AppError by translateToEnglish)
    throw new Error(
      `Google Translate provider error: ${error.message || 'Unknown error'}`
    );
  }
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

    console.log(`[GOOGLE-TRANSLATOR] Translated text: "${translatedText}"`);
    console.log('--------------------------------');
    console.log('--------------------------------');
    console.log('--------------------------------');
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
