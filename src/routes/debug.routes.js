/**
 * Debug routes for development environment only
 * 
 * Responsibilities:
 * - Provide config introspection for debugging
 * - Only enabled in development environment
 * - Never expose secrets in full - only masked versions
 * 
 * Architecture: Routes (HTTP mapping only)
 * Dependencies: config/env
 * Used by: Development debugging only
 * 
 * @module routes/debug.routes
 */

const express = require('express');
const { config, maskKey } = require('../config/env');

const router = express.Router();

/**
 * GET /__debug/config - Configuration introspection (development only)
 * Returns safe configuration snapshot for debugging
 */
router.get('/config', (req, res) => {
  // Only allow in development environment
  if (config.nodeEnv !== 'development') {
    return res.status(404).json({
      error: 'Debug endpoints only available in development'
    });
  }
  
  const safeConfig = {
    nodeEnv: config.nodeEnv,
    flags: {
      openaiEnabled: config.openai.enabled,
      openaiMode: config.openai.mode,
      amazonEnabled: config.amazon.enabled,
      ebayEnabled: config.ebay.enabled,
      temuEnabled: config.temu.enabled,
      aliexpressEnabled: config.aliexpress.enabled,
      madeInChinaEnabled: config.madeInChina.enabled,
      marketDebug: config.features.marketDebug,
      oemSearchEnabled: config.features.oemSearchEnabled,
      queryNormalizerEnabled: config.features.queryNormalizerEnabled
    },
    providers: {
      amazon: {
        host: config.amazon.host,
        baseUrl: config.amazon.baseUrl,
        keyLast4: maskKey(config.amazon.apiKey),
        hasApiKey: !!config.amazon.apiKey
      },
      ebay: {
        host: config.ebay.host,
        baseUrl: config.ebay.baseUrl,
        keyLast4: maskKey(config.ebay.apiKey),
        hasApiKey: !!config.ebay.apiKey
      },
      temu: {
        host: config.temu.host,
        baseUrl: config.temu.baseUrl,
        keyLast4: maskKey(config.temu.apiKey),
        hasApiKey: !!config.temu.apiKey
      },
      aliexpress: {
        host: config.aliexpress.host,
        baseUrl: config.aliexpress.baseUrl,
        keyLast4: maskKey(config.aliexpress.apiKey),
        hasApiKey: !!config.aliexpress.apiKey
      },
      madeInChina: {
        host: config.madeInChina.host,
        baseUrl: config.madeInChina.baseUrl,
        keyLast4: maskKey(config.madeInChina.apiKey),
        hasApiKey: !!config.madeInChina.apiKey
      }
    },
    openai: {
      model: config.openai.model,
      timeoutMs: config.openai.timeoutMs,
      maxTokens: config.openai.maxTokens,
      hasApiKey: !!config.openai.apiKey
    }
  };
  
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(safeConfig);
});

module.exports = router;
