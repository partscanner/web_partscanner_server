/**
 * Translation Manager Utility
 * 
 * Purpose: Centralize translation and language detection logic
 * Phase: 6 - Utility Modules Integration
 * 
 * @module utils/translation
 */

import { v2 as translateV2 } from '@google-cloud/translate';
import { logger } from './logger.js';

/**
 * Detect if text is in English
 * Simple heuristic: checks for non-ASCII characters (Hebrew, Chinese, etc.)
 * 
 * @param {string} text - Text to analyze
 * @returns {boolean} True if text appears to be English
 */
export function isEnglish(text) {
  if (!text || typeof text !== 'string') {
    return true; // Default to English for safety
  }

  // Check if text contains non-ASCII characters (likely non-English)
  const hasNonASCII = /[^\x00-\x7F]/.test(text);
  return !hasNonASCII;
}

/**
 * Detect primary language of text
 * 
 * @param {string} text - Text to analyze
 * @returns {string} Language code ('en', 'he', 'zh', etc.)
 */
export function detectLanguage(text) {
  if (!text || typeof text !== 'string') {
    return 'en';
  }

  // Hebrew detection
  if (/[\u0590-\u05FF]/.test(text)) {
    return 'he';
  }

  // Chinese detection
  if (/[\u4E00-\u9FFF]/.test(text)) {
    return 'zh';
  }

  // Arabic detection
  if (/[\u0600-\u06FF]/.test(text)) {
    return 'ar';
  }

  // Default to English
  return 'en';
}

/**
 * Translate text using Google Translate API
 * Gracefully falls back to original text on failure
 * 
 * @param {string} text - Text to translate
 * @param {string} targetLang - Target language code (default: 'en')
 * @param {string} sourceLang - Source language code (optional, auto-detect if not provided)
 * @returns {Promise<string>} Translated text or original on failure
 */
export async function translateText(text, targetLang = 'en', sourceLang = null) {
  if (!text || typeof text !== 'string') {
    return text || '';
  }

  // Check if Google Translate is configured
  const translateEnabled = process.env.GOOGLE_TRANSLATE_ENABLED === 'true';
  const hasCredentials = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);

  const hasProjectId = Boolean(process.env.GOOGLE_TRANSLATE_PROJECT_ID);

  if (!translateEnabled || !hasCredentials || !hasProjectId) {
    logger.debug(
      {
        translateEnabled,
        hasCredentials,
        hasProjectId,
        targetLang,
      },
      'translation:not-configured:using-original-text'
    );
    return text;
  }

  try {
    const { Translate } = translateV2;
    
    // Prepare credentials configuration - supports both inline JSON and file path
    const translateConfig = {
      projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
    };
    
    const credsEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (credsEnv) {
      try {
        // Attempt to parse as JSON (for inline credentials)
        const credentials = JSON.parse(credsEnv);
        translateConfig.credentials = credentials;
      } catch (parseError) {
        // Not JSON, treat as file path (backward compatibility)
        translateConfig.keyFilename = credsEnv;
      }
    }
    
    const translate = new Translate(translateConfig);

    const options = {
      to: targetLang,
    };

    if (sourceLang) {
      options.from = sourceLang;
    }

    const [translation] = await translate.translate(text, options);

    logger.debug(
      {
        originalLength: text.length,
        translatedLength: translation.length,
        sourceLang: sourceLang || 'auto',
        targetLang,
      },
      'translation:success'
    );

    return translation.trim();
  } catch (error) {
    logger.warn(
      {
        error: error.message,
        textLength: text.length,
        targetLang,
      },
      'translation:failed:using-original-text'
    );
    return text; // Fallback to original text on error
  }
}

/**
 * Translate text to Hebrew
 * Convenience function for marketplace services
 * 
 * @param {string} text - English text to translate
 * @returns {Promise<string>} Hebrew translation or original text
 */
export async function translateToHebrew(text) {
  return translateText(text, 'he', 'en');
}

/**
 * Translate text to English
 * Convenience function for marketplace services
 * 
 * @param {string} text - Non-English text to translate
 * @returns {Promise<string>} English translation or original text
 */
export async function translateToEnglish(text) {
  const sourceLang = detectLanguage(text);
  if (sourceLang === 'en') {
    return text; // Already English, no translation needed
  }
  return translateText(text, 'en', sourceLang);
}

/**
 * Translate if text is in Hebrew, otherwise return as-is
 * 
 * @param {string} text - Text to potentially translate
 * @param {string} target - Target language (default: 'en')
 * @returns {Promise<string>} Translated or original text
 */
export async function translateIfHebrew(text, target = 'en') {
  if (!text) return '';
  
  const lang = detectLanguage(text);
  if (lang === 'he' && target !== 'he') {
    return translateText(text, target, 'he');
  }
  
  return text;
}

/**
 * Batch translate multiple texts
 * More efficient for translating many items at once
 * 
 * @param {string[]} texts - Array of texts to translate
 * @param {string} targetLang - Target language code
 * @param {string} sourceLang - Source language code (optional)
 * @returns {Promise<string[]>} Array of translated texts
 */
export async function batchTranslate(texts, targetLang = 'en', sourceLang = null) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return [];
  }

  // Check if translation is configured
  const translateEnabled = process.env.GOOGLE_TRANSLATE_ENABLED === 'true';
  const hasCredentials = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const hasProjectId = Boolean(process.env.GOOGLE_TRANSLATE_PROJECT_ID);

  if (!translateEnabled || !hasCredentials || !hasProjectId) {
    logger.debug('translation:batch:not-configured:using-originals');
    return texts;
  }

  try {
    const { Translate } = translateV2;
    
    // Prepare credentials configuration - supports both inline JSON and file path
    const translateConfig = {
      projectId: process.env.GOOGLE_TRANSLATE_PROJECT_ID,
    };
    
    const credsEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (credsEnv) {
      try {
        // Attempt to parse as JSON (for inline credentials)
        const credentials = JSON.parse(credsEnv);
        translateConfig.credentials = credentials;
      } catch (parseError) {
        // Not JSON, treat as file path (backward compatibility)
        translateConfig.keyFilename = credsEnv;
      }
    }
    
    const translate = new Translate(translateConfig);

    const options = {
      to: targetLang,
    };

    if (sourceLang) {
      options.from = sourceLang;
    }

    const [translations] = await translate.translate(texts, options);

    logger.debug(
      {
        count: texts.length,
        targetLang,
      },
      'translation:batch:success'
    );

    return Array.isArray(translations) ? translations : [translations];
  } catch (error) {
    logger.warn(
      {
        error: error.message,
        count: texts.length,
      },
      'translation:batch:failed:using-originals'
    );
    return texts;
  }
}

export default {
  isEnglish,
  detectLanguage,
  translateText,
  translateToHebrew,
  translateToEnglish,
  translateIfHebrew,
  batchTranslate,
};

