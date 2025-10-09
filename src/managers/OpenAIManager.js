// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file implements OpenAI-based OEM resolution and vetting, which is not part of the new architecture.
// The new architecture uses only Google Translate for translation and removes the OEM feature entirely.

/**
 * OpenAI Manager - Strategy and orchestration for AI-powered automotive parts resolution
 *
 * Responsibilities:
 * - Own strategy for Stage 1 (OEM Resolution) and Stage 2 (Listings Vetting)
 * - Manage prompt selection, response schemas, and guardrails
 * - Handle post-processing, caching policy, and fallback logic
 * - Control feature flags, telemetry, and quality gates
 * - VIN-aware processing with privacy-first design (hash-based)
 *
 * Architecture: Manager (domain intelligence & policy)
 * Dependencies: OpenAIService (transport), prompts/*, schemas/*, utils/*
 * Used by: Controllers (never build prompts directly)
 *
 * Environment Variables:
 * - OPENAI_ENABLED (default: true) - Master switch for AI features
 * - OPENAI_VETTING_ENABLED (default: true) - Stage 2 vetting control
 * - OPENAI_VIN_ENABLED (default: true) - VIN-enhanced processing
 * - OPENAI_MODE (live|mock|recorded) - Execution mode
 * - OPENAI_USE_WEB_SEARCH (default: true) - Web search capability
 *
 * @module managers/OpenAIManager
 */

const crypto = require('crypto');
const { logger } = require('../utils/logger');
const OpenAIService = require('../integrations/OpenAIService');
const { OEM_AI_SCHEMA } = require('../schemas/oem.ai.schema');
const { VETTING_AI_SCHEMA } = require('../schemas/vetting.ai.schema');
const { safeParseAiJson, validateAgainstSchema } = require('../utils/aiJson');
const { hasHebrew, normalizeHebrew } = require('../utils/hebrew');
const { getCache, makeCacheKey } = require('../utils/cache');
const { buildSystem: buildOemSystem, buildUser: buildOemUser } = require('../prompts/oemPrompt');
const {
  buildSystem: buildVettingSystem,
  buildUser: buildVettingUser,
} = require('../prompts/resultVettingPrompt');
const { buildPromptPayload: buildCleanSearchPrompt } = require('../prompts/cleanSearchPrompt');
const { buildOemUserMessage } = require('./prompts/oemUserBuilder');
const fs = require('fs');
const path = require('path');
const PartsCatalogsService = require('../services/PartsCatalogsService');
const { AppError } = require('../errors/AppError');
const flagsConfig = require('../config/flags.config');
const { config } = require('../config/env');

// Environment configuration (from centralized config)
const OPENAI_ENABLED = config.openai.enabled;
const OPENAI_VETTING_ENABLED = process.env.OPENAI_VETTING_ENABLED !== 'false'; // Default true
const OPENAI_MODE = config.openai.mode;
// OpenAI mode configured
const OPENAI_USE_WEB_SEARCH = process.env.OPENAI_USE_WEB_SEARCH !== 'false'; // Default true

// Feature flags for cleanSearch flow
const OEM_SEARCH_ENABLED = config.features.oemSearchEnabled;
const QUERY_NORMALIZER_ENABLED = config.features.queryNormalizerEnabled;

// Startup logging for OpenAI configuration
if (config.features.marketDebug) {
  console.log('[OPENAI] Configuration:', {
    enabled: config.openai.enabled,
    mode: config.openai.mode,
    model: config.openai.model,
    hasApiKey: !!config.openai.apiKey,
  });
}

// Initialize caches for OEM resolution and listings vetting
const oemCache = getCache({ defaultTtl: 10 * 60 * 1000, maxSize: 1000 });
const vettingCache = getCache({ defaultTtl: 3 * 60 * 1000, maxSize: 500 }); // 3 minute TTL

// OEM part number validation regex
const OEM_REGEX = /^[A-Za-z0-9\s\-]{5,}$/;

// Patterns to exclude (not genuine OEM numbers)
const EXCLUDE_PATTERNS = [
  /^[Bb]\d{2}[A-Z0-9]+/, // ASIN format (B + 2 digits + alphanumeric)
  /^\d{12,14}$/, // EAN/UPC codes (12-14 digits)
  /^[A-Z]{2}\d+$/, // Common SKU patterns
  /^\d{3}-?\d{3}-?\d{4}$/, // Phone number patterns
  /^\d+\.\d+$/, // Price patterns
  /^[A-Z]+\d+[A-Z]+\d+$/, // Generic part codes (not OEM specific)
  /^SKU-/, // SKU prefix patterns
  /^UPC-/, // UPC prefix patterns
  /^[A-Z]{3,}-[A-Z]{3,}-\d{3,}$/, // Generic part code patterns like SKU-XYZ-789
];

/**
 * Validate OEM part number format and exclude non-genuine patterns
 * @param {string} partNumber - Part number to validate
 * @returns {boolean} Whether the part number is a valid OEM format
 */
function isValidOemPartNumber(partNumber) {
  if (!partNumber || typeof partNumber !== 'string') {
    return false;
  }

  const trimmed = partNumber.trim();

  // Must match basic OEM format
  if (!OEM_REGEX.test(trimmed)) {
    return false;
  }

  // Must not match excluded patterns
  return !EXCLUDE_PATTERNS.some(pattern => pattern.test(trimmed));
}

/**
 * Calculate confidence bucket for telemetry
 * @param {number} confidence - Confidence score 0.00-1.00
 * @returns {string} Confidence bucket label
 */
function getConfidenceBucket(confidence) {
  if (confidence >= 0.9) return 'high';
  if (confidence >= 0.6) return 'medium';
  if (confidence >= 0.3) return 'low';
  return 'none';
}

// Toy/replica penalty patterns for vetting
const TOY_REPLICA_PATTERNS = [
  /\b(toy|toys)\b/i,
  /\b(model|models)\b/i,
  /\b(replica|replicas)\b/i,
  /\b(decoration|decorative)\b/i,
  /\b(keychain|keychains)\b/i,
  /\bRC\b/i, // Remote control
  /\bLEGO\b/i,
  /דגם/i, // Hebrew for "model"
  /模型/i, // Chinese for "model"
];

/**
 * Check if item contains toy/replica penalty keywords
 * @param {string} text - Text to check (title/description)
 * @returns {boolean} Whether text contains penalty patterns
 */
function hasToyReplicaKeywords(text) {
  if (!text || typeof text !== 'string') {
    return false;
  }

  return TOY_REPLICA_PATTERNS.some(pattern => pattern.test(text));
}

/**
 * Calculate vetting confidence bucket for telemetry
 * @param {number} confidence - Confidence score 0.00-1.00
 * @returns {string} Vetting confidence bucket
 */
function getVettingConfidenceBucket(confidence) {
  if (confidence >= 0.9) return 'very_high';
  if (confidence >= 0.7) return 'high';
  if (confidence >= 0.4) return 'medium';
  if (confidence >= 0.1) return 'low';
  return 'very_low';
}

/**
 * Compute VIN hash for privacy-compliant processing
 * @param {string} vin - Raw VIN (never stored or logged)
 * @returns {string|null} SHA256 hash truncated to 16 chars, or null if no VIN
 */
function computeVinHash(vin) {
  if (!vin || typeof vin !== 'string') {
    return null;
  }

  const normalized = vin.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 9) {
    return null; // Invalid VIN length
  }

  return crypto
    .createHash('sha256')
    .update(`vin-salt-${normalized}`)
    .digest('hex')
    .substring(0, 16); // 16 chars for cache keys
}

/**
 * Create fallback cleanSearch when OEM extraction fails or times out
 * @param {Object} vehicle - Vehicle context
 * @param {string} userQuery - User's search query
 * @returns {string} Clean search string suitable for marketplace searches
 */
function createFallbackCleanSearch(vehicle, userQuery) {
  // Extract vehicle info with fallbacks
  const maker = (vehicle?.maker || vehicle?.make || 'UNKNOWN').toUpperCase();
  const model = (vehicle?.model || 'UNKNOWN').toUpperCase();
  const year = String(vehicle?.year || new Date().getFullYear());
  const engine = vehicle?.engine?.trim();

  // Use actual user query, never "component"
  const user = (userQuery ?? '').toString().trim();
  const part = user.length ? user : 'auto parts';
  const engineSuffix = engine ? ` ${engine}` : '';

  const cleanSearch = `${maker} ${model} ${year} ${part}${engineSuffix}`
    .replace(/\s+/g, ' ')
    .trim();

  // Log fallback usage as requested
  logger.info(
    {
      fallbackUsed: true,
      cleanSearch: cleanSearch,
      userQuery: userQuery || '',
      hasEngine: Boolean(engine),
    },
    '[FALLBACK] cleanSearch generation'
  );

  return cleanSearch;
}

/**
 * Stage 1: OEM Resolution OR CleanSearch Normalization (configurable)
 * When OEM_SEARCH_ENABLED=true: Resolves vehicle + user query to OEM part number and clean search phrase
 * When OEM_SEARCH_ENABLED=false: Normalizes to cleanSearch only (no OEM extraction)
 *
 * @param {Object} payload - OEM resolution or cleanSearch normalization input
 * @param {Object} payload.vehicle - Vehicle context (make, model, year, engine?, vin?)
 * @param {string} payload.userQuery - Raw user search query
 * @param {string} [payload.locale] - Optional locale hint (e.g., 'he-IL')
 * @param {string} [payload.evidenceJson='{}'] - Optional external evidence JSON string
 * @param {string} [payload.correlationId] - Optional correlation ID for tracing
 * @returns {Promise<Object>} Stage 1 DTO
 * @returns {string|null} returns.partNumber - Resolved OEM part number or null (always null when OEM disabled)
 * @returns {string} returns.cleanSearch - Normalized marketplace search phrase
 * @returns {string} returns.translated - Hebrew + English translation or empty string
 * @returns {number} returns.confidence - Confidence score 0.00-1.00
 */
async function resolveOEM(payload) {
  const startTime = Date.now();
  const { vehicle, userQuery, locale, evidenceJson = '{}' } = payload;
  // Correlations removed - not essential for functionality

  // Normalize inputs
  const normalizedQuery = String(userQuery || '').trim();
  if (!normalizedQuery) {
    throw new AppError('VALIDATION_ERROR', 400, 'userQuery is required and cannot be empty');
  }

  // Compute VIN hash for privacy-compliant processing (never log raw VIN)
  const vinHash = computeVinHash(vehicle?.vin);
  const hasVin = Boolean(vinHash);

  // Read current environment configuration
  const currentEnabled = process.env.OPENAI_ENABLED !== 'false';
  const currentMode = process.env.OPENAI_MODE || 'live';
  const useWebSearch = process.env.OPENAI_USE_WEB_SEARCH === 'true';
  // CRITICAL FIX: Trim model name to handle leading/trailing whitespace
  const model = (process.env.OPENAI_MODEL || 'gpt-5').trim();
  const promptVersion = process.env.OPENAI_PROMPT_VERSION || 'oem-v1.0';
  const schemaVersion = process.env.OPENAI_SCHEMA_VERSION || 'v1.0';
  const maxTokens = Number(process.env.OPENAI_MAX_OUTPUT_TOKENS || 2000); // Increased for GPT-5 reasoning

  console.log('is current enabled present?', Boolean(process.env.OPENAI_ENABLED));
  console.log('is current mode present?', Boolean(process.env.OPENAI_MODE));
  console.log('is use web search present?', Boolean(process.env.OPENAI_USE_WEB_SEARCH));
  console.log('is model present?', Boolean(process.env.OPENAI_MODEL));
  console.log('is prompt version present?', Boolean(process.env.OPENAI_PROMPT_VERSION));
  console.log('is schema version present?', Boolean(process.env.OPENAI_SCHEMA_VERSION));
  console.log('is max tokens present?', Boolean(process.env.OPENAI_MAX_OUTPUT_TOKENS));

  logger.debug(
    {
      hasVin,
      vinHash: vinHash || 'none',
      locale,
      userQueryLength: normalizedQuery.length,
      mode: currentMode,
      enabled: currentEnabled,
      useWebSearch,
      promptVersion,
    },
    'openai-manager:resolve-oem:start'
  );

  // Check feature flags
  const useOemSearch = OEM_SEARCH_ENABLED && currentEnabled;
  const useQueryNormalizer = QUERY_NORMALIZER_ENABLED && currentEnabled;

  logger.info(
    {
      oemSearchEnabled: useOemSearch,
      queryNormalizerEnabled: useQueryNormalizer,
      mode: currentMode,
    },
    'openai-manager:resolve-oem:mode-selection'
  );

  // Handle cleanSearch-only mode
  if (!currentEnabled || (!useOemSearch && useQueryNormalizer)) {
    logger.info(
      {
        mode: !currentEnabled ? 'openai_disabled' : 'cleanSearch_only',
        oemSearch: useOemSearch,
        queryNormalizer: useQueryNormalizer,
      },
      'openai-manager:resolve-oem:cleanSearch-mode'
    );

    if (!currentEnabled) {
      const fallbackSearch = createFallbackCleanSearch(vehicle, normalizedQuery);
      return {
        partNumber: null,
        cleanSearch: fallbackSearch,
        translated: '',
        confidence: 0.0,
      };
    }

    // Use cleanSearch normalization flow
    const result = await performCleanSearchNormalization({
      vehicle,
      userQuery: normalizedQuery,
      locale,
      hasVin,
      vinHash,
      startTime,
    });

    return result;
  }

  // Handle completely disabled mode
  if (!currentEnabled) {
    logger.info(
      {
        mode: 'disabled',
      },
      'openai-manager:resolve-oem:fallback'
    );

    const fallbackSearch = createFallbackCleanSearch(vehicle, normalizedQuery);

    // Log telemetry for disabled mode
    logger.info(
      {
        oem_detection_attempted: true,
        oem_detected: false,
        confidence: 0.0,
        confidence_bucket: 'none',
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
      },
      'openai-manager:resolve-oem:telemetry'
    );

    return {
      partNumber: null,
      cleanSearch: fallbackSearch,
      translated: '',
      confidence: 0.0,
    };
  }

  try {
    // Generate cache key
    const cacheKey = makeCacheKey({
      vehicle,
      vinHash,
      userQuery: normalizedQuery,
      promptVer: promptVersion,
      schemaVer: schemaVersion,
    });

    // Check cache first
    const cached = await oemCache.get(cacheKey);
    if (cached) {
      logger.debug({ cacheKey, cached: true }, 'openai-manager:resolve-oem:cache-hit');

      // Log telemetry for cache hit
      logger.info(
        {
          oem_detection_attempted: true,
          oem_detected: Boolean(cached.partNumber),
          confidence: cached.confidence,
          confidence_bucket: getConfidenceBucket(cached.confidence),
          with_vin: hasVin,
          cache_hit: true,
          latency_ms: Date.now() - startTime,
        },
        'openai-manager:resolve-oem:telemetry'
      );

      return cached;
    }

    // Detect Hebrew text
    const hebrewDetected = hasHebrew(normalizedQuery);

    // Step 1: Parts-Catalogs.com integration (SCAFFOLDED - DISABLED)
    let partsCatalogsResult = null;
    if (vehicle?.vin) {
      const partsCatalogsEnabled = process.env.PARTS_CATALOGS_ENABLED === 'true';

      if (partsCatalogsEnabled) {
        try {
          logger.debug(
            {
              hasVin: true,
              vinHash: vinHash || 'none',
            },
            'openai-manager:parts-catalogs-lookup-start'
          );

          partsCatalogsResult = await PartsCatalogsService.searchPartsByVin(vehicle.vin);

          logger.info(
            {
              hasOemFromPartsCatalogs: Boolean(partsCatalogsResult?.oemPart),
              scaffolded: partsCatalogsResult?.scaffolded || false,
            },
            'openai-manager:parts-catalogs-lookup-complete'
          );
        } catch (error) {
          logger.warn(
            {
              error: error.message,
              vinHash: vinHash || 'none',
            },
            'openai-manager:parts-catalogs-lookup-error'
          );
          partsCatalogsResult = null;
        }
      } else {
        logger.debug(
          {
            hasVin: true,
            vinHash: vinHash || 'none',
            scaffolded: true,
            enabled: false,
          },
          'openai-manager:parts-catalogs-integration-scaffolded-but-disabled'
        );
      }
    }

    // Build evidence-driven prompts
    // Load system prompt template
    const systemPromptPath = path.join(__dirname, 'prompts', 'oem.system.prompt.txt');
    const systemPrompt = fs.readFileSync(systemPromptPath, 'utf8');

    // Combine evidence from Parts-Catalogs and external sources
    let combinedEvidence = {};
    try {
      combinedEvidence = JSON.parse(evidenceJson);
    } catch (parseError) {
      logger.debug(
        {
          error: parseError.message,
        },
        'openai-manager:evidence-parse-error'
      );
      combinedEvidence = {};
    }

    // Add Parts-Catalogs result to evidence if available
    if (partsCatalogsResult?.oemPart) {
      combinedEvidence.partsCatalogs = {
        oemPart: partsCatalogsResult.oemPart,
        source: partsCatalogsResult.source,
        confidence: partsCatalogsResult.confidence,
      };
    }

    // Build user prompt with evidence
    const userPrompt = buildOemUserMessage({
      vehicle,
      userQuery: normalizeHebrew(normalizedQuery),
      vin: vehicle?.vin || null,
      evidenceJson:
        Object.keys(combinedEvidence).length > 0 ? JSON.stringify(combinedEvidence, null, 2) : '{}',
      hebrewDetected,
    });

    // Privacy-safe logging with VIN masking
    const maskedVin = vehicle?.vin ? `${vehicle.vin.substring(0, 4)}****` : 'none';

    logger.debug(
      {
        vehicleData: {
          make: vehicle?.make,
          model: vehicle?.model,
          year: vehicle?.year,
          hasEngine: Boolean(vehicle?.engine),
          hasVin: Boolean(vehicle?.vin),
        },
        userQuery: normalizedQuery,
        hebrewDetected,
        hasVin,
        vinMasked: maskedVin,
        hasEvidence: Object.keys(combinedEvidence).length > 0,
        evidenceKeys: Object.keys(combinedEvidence),
      },
      'openai-manager:evidence-driven-prompt-built'
    );

    // Prepare headers with correlation ID
    const headers = {}; // Simplified - no correlation tracking

    // Call OpenAI Service (first attempt) using Responses API
    const response = await makeOemRequest({
      systemPrompt,
      userPrompt,
      model,
      maxTokens,
      useWebSearch: false, // Disabled due to JSON format incompatibility
      maskedVin,
    });

    let result = await processOemResponse(response, vehicle);

    // Privacy-safe result logging
    logger.info(
      {
        partNumber: result.partNumber ? `${result.partNumber.substring(0, 6)}***` : null,
        cleanSearch: result.cleanSearch,
        hasTranslation: Boolean(result.translated),
        confidence: result.confidence,
        vinMasked: maskedVin,
      },
      'openai-manager:oem-result-parsed'
    );

    // Apply guardrails and validation
    result = await applyOemGuardrails(result, {
      vehicle,
      normalizedQuery,
      hasVin,
      vinHash,
    });

    console.log('result after guardrails', result);

    // VIN-enhanced retry logic for low confidence
    // Only retry if we didn't already use web search in the first attempt
    if (result.confidence < 0 && hasVin && useWebSearch && !response.usedWebSearch) {
      console.log('result.confidence < 0', result.confidence < 0);
      logger.debug(
        {
          initialConfidence: result.confidence,
          retryReason: 'low_confidence_with_vin',
        },
        'openai-manager:resolve-oem:retry-attempt'
      );

      try {
        // Retry with enhanced prompt (web search disabled due to JSON format)
        const retryResponse = await makeOemRequest({
          systemPrompt,
          userPrompt,
          model,
          maxTokens,
          useWebSearch: false,
          maskedVin,
        });

        const retryResult = await processOemResponse(retryResponse, vehicle);
        const processedRetryResult = await applyOemGuardrails(retryResult, {
          vehicle,
          normalizedQuery,
          hasVin,
          vinHash,
          isRetry: true,
        });

        // Use retry result if confidence improved significantly
        if (processedRetryResult.confidence > result.confidence + 0.1) {
          logger.info(
            {
              originalConfidence: result.confidence,
              retryConfidence: processedRetryResult.confidence,
              improvement: processedRetryResult.confidence - result.confidence,
            },
            'openai-manager:resolve-oem:retry-improved'
          );

          result = processedRetryResult;
        }
      } catch (retryError) {
        logger.warn(
          {
            retryError: retryError.message,
          },
          'openai-manager:resolve-oem:retry-failed'
        );
        // Continue with original result
      }
    }

    // Round confidence to 2 decimals
    result.confidence = Math.round(result.confidence * 100) / 100;

    // Cache the result
    await oemCache.set(cacheKey, result);

    logger.debug(
      {
        cacheKey,
        cached: true,
      },
      'openai-manager:resolve-oem:cache-set'
    );

    // Log comprehensive telemetry
    logger.info(
      {
        oem_detection_attempted: true,
        oem_detected: Boolean(result.partNumber),
        confidence: result.confidence,
        confidence_bucket: getConfidenceBucket(result.confidence),
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
        has_translation: Boolean(result.translated),
      },
      'openai-manager:resolve-oem:telemetry'
    );

    logger.info(
      {
        hasPartNumber: Boolean(result.partNumber),
        confidence: result.confidence,
        bucket: getConfidenceBucket(result.confidence),
        hasTranslation: Boolean(result.translated),
        vinHash: vinHash || 'none',
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:resolve-oem:success'
    );

    return result;
  } catch (error) {
    logger.error(
      {
        error: error.message,
        code: error.code,
        vinHash: vinHash || 'none',
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:resolve-oem:error'
    );

    // Log error telemetry
    logger.info(
      {
        oem_detection_attempted: true,
        oem_detected: false,
        confidence: 0.0,
        confidence_bucket: 'error',
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
        error_code: error.code || 'UNKNOWN',
      },
      'openai-manager:resolve-oem:telemetry'
    );

    // Check if OEM is optional - if so, return fallback result instead of throwing
    if (!flagsConfig.isOemRequired) {
      logger.info(
        {
          oemRequired: false,
          fallbackUsed: true,
          reason: 'openai_error',
        },
        'openai-manager:resolve-oem:fallback-on-error'
      );

      return {
        partNumber: null,
        cleanSearch: createFallbackCleanSearch(vehicle, normalizedQuery),
        translated: '',
        confidence: 0.0,
      };
    }

    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError('OPENAI_ERROR', 500, `OEM resolution failed: ${error.message}`);
  }
}

/**
 * Make OEM resolution request to OpenAI Service using Responses API
 * @param {Object} params - Request parameters
 * @returns {Promise<Object>} OpenAI service response with metadata
 */
async function makeOemRequest(params) {
  const {
    systemPrompt,
    userPrompt,
    model,
    maxTokens,
    useWebSearch = false,
    maskedVin = 'none',
  } = params;

  const currentMode = process.env.OPENAI_MODE || 'mock';
  console.log('currentMode', currentMode);

  // Mock response for non-live modes (evidence-driven)
  if (currentMode !== 'live') {
    const mockResponse = {
      status: 'completed',
      output: [
        {
          type: 'text',
          text: JSON.stringify({
            partNumber: '', // Empty - no evidence in mock mode
            cleanSearch: 'Mock OEM search phrase',
            translated: '',
            confidence: 0.45,
          }),
        },
      ],
      usage: { input_tokens: 100, output_tokens: 50 },
      latencyMs: 100,
      usedWebSearch: false,
    };

    logger.debug(
      {
        mode: currentMode,
        mockResponseLength: JSON.stringify(mockResponse).length,
        vinMasked: maskedVin,
      },
      'openai-service:mock-evidence-driven'
    );

    return mockResponse;
  }

  // Prepare input array for Responses API
  const input = [
    {
      role: 'system',
      content: systemPrompt,
    },
    {
      role: 'user',
      content: userPrompt,
    },
  ];

  // [BP9] Log OpenAI request payload
  const messages = input;
  console.log('[BP9] openai request payload', {
    model,
    temperature: 0,
    messagesLength: messages?.length,
  });

  const response = await OpenAIService.responses.create({
    model,
    max_output_tokens: maxTokens,
    text: {
      format: {
        type: 'json_schema',
        name: 'oem_extraction',
        schema: {
          type: 'object',
          properties: {
            partNumber: { type: 'string' },
            cleanSearch: { type: 'string' },
            translated: { type: 'string' },
            confidence: { type: 'number' },
          },
          required: ['partNumber', 'cleanSearch', 'translated', 'confidence'],
          additionalProperties: false,
        },
        strict: true,
      },
    },
    input, // Use input array for Responses API
  });

  // Log successful call with privacy-safe metadata
  logger.info(
    {
      model,
      maxTokens,
      vinMasked: maskedVin,
      hasSystemPrompt: Boolean(systemPrompt),
      hasUserPrompt: Boolean(userPrompt),
      responseLatency: response.latencyMs || 0,
      usedWebSearch: false,
    },
    'openai-manager:evidence-driven-request-complete'
  );

  // Add metadata
  response.usedWebSearch = false;

  return response;
}

/**
 * Process OpenAI response and validate schema
 * @param {Object} response - Raw OpenAI service response
 * @param {Object} vehicle - Vehicle context for logging
 * @returns {Promise<Object>} Parsed and validated OEM result
 */
async function processOemResponse(response, vehicle) {
  // Parse JSON response
  const parseResult = safeParseAiJson(response);
  if (!parseResult.ok) {
    throw new AppError('AI_OUTPUT_EMPTY', 502, `JSON parse failed: ${parseResult.error}`, {
      vehicle: `${vehicle?.make || 'unknown'} ${vehicle?.model || 'unknown'} ${vehicle?.year || 'unknown'}`,
    });
  }

  // Validate against schema
  const validationResult = validateAgainstSchema(parseResult.value, OEM_AI_SCHEMA);
  if (!validationResult.ok) {
    throw new AppError(
      'AI_SCHEMA_MISMATCH',
      422,
      `Schema validation failed: ${validationResult.errors?.join(', ')}`,
      {
        vehicle: `${vehicle?.make || 'unknown'} ${vehicle?.model || 'unknown'} ${vehicle?.year || 'unknown'}`,
        errors: validationResult.errors,
      }
    );
  }

  const result = parseResult.value;

  // [BP10] Log OpenAI mapped response
  const text = result.translated || result.cleanSearch || '';
  console.log('[BP10] openai mapped response', {
    hasText: !!text,
    textSample: (text || '').slice(0, 50),
  });

  // Map empty string partNumber to null for controller DTO contract
  if (result.partNumber === '') {
    result.partNumber = null;
  }

  return result;
}

/**
 * Apply guardrails and validation to OEM result
 * @param {Object} result - Parsed OEM result
 * @param {Object} context - Validation context
 * @returns {Promise<Object>} Validated result with applied guardrails
 */
async function applyOemGuardrails(result, context) {
  const { vehicle, normalizedQuery, hasVin, vinHash, isRetry = false } = context;
  // Correlations removed - not essential

  // Validate OEM part number format if present
  if (result.partNumber) {
    if (!isValidOemPartNumber(result.partNumber)) {
      logger.warn(
        {
          invalidOem: result.partNumber,
          reason: 'failed_validation',
          isRetry,
        },
        'openai-manager:oem-guardrail:invalid-part-number'
      );

      // Reset to null if invalid
      result.partNumber = null;

      // Reduce confidence for invalid OEM
      result.confidence = Math.max(0, result.confidence - 0.3);
    }
  }

  // Ensure cleanSearch is always valid and searchable
  const vehicleParts = [vehicle?.make, vehicle?.model, String(vehicle?.year)].filter(Boolean);
  const searchLower = result.cleanSearch.toLowerCase();

  const missingParts = vehicleParts.filter(
    part => !searchLower.includes(String(part).toLowerCase())
  );

  // Always ensure cleanSearch has meaningful content, even if OEM extraction failed
  if (missingParts.length > 0 || !result.cleanSearch || result.cleanSearch.trim().length < 3) {
    logger.warn(
      {
        originalSearch: result.cleanSearch,
        missingParts,
        hasPartNumber: Boolean(result.partNumber),
        isRetry,
      },
      'openai-manager:oem-guardrail:search-missing-vehicle-or-invalid'
    );

    // Create fallback search with vehicle context + user query + OEM/genuine parts
    let fallbackTerms = [];

    // Add vehicle information
    if (vehicleParts.length > 0) {
      fallbackTerms.push(...vehicleParts);
    }

    // Add OEM part number if valid, otherwise add generic terms
    if (result.partNumber) {
      fallbackTerms.push('OEM', result.partNumber);
    } else {
      // Extract meaningful words from user query (exclude common stop words)
      const queryWords = normalizedQuery
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(
          word => word.length > 2 && !['the', 'for', 'and', 'with', 'part', 'parts'].includes(word)
        );

      if (queryWords.length > 0) {
        fallbackTerms.push(...queryWords.slice(0, 3)); // Take up to 3 meaningful words
      }

      fallbackTerms.push('genuine', 'parts');
    }

    // Build the patched search
    const patchedSearch = fallbackTerms.join(' ');
    const originalSearch = result.cleanSearch;
    result.cleanSearch = patchedSearch.replace(/\s+/g, ' ').trim();

    logger.info(
      {
        originalSearch,
        patchedSearch: result.cleanSearch,
        hasPartNumber: Boolean(result.partNumber),
        fallbackUsed: !result.partNumber,
        isRetry,
      },
      'openai-manager:oem-guardrail:search-patched-always-valid'
    );
  }

  // Validate confidence bounds
  if (typeof result.confidence !== 'number' || result.confidence < 0 || result.confidence > 1) {
    logger.warn(
      {
        invalidConfidence: result.confidence,
        isRetry,
      },
      'openai-manager:oem-guardrail:invalid-confidence'
    );

    // Default to low confidence for invalid values
    result.confidence = result.partNumber ? 0.3 : 0.0;
  }

  // Ensure no VIN exposure in any output field
  const vinPattern = vehicle?.vin
    ? new RegExp(vehicle.vin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    : null;

  if (vinPattern) {
    ['partNumber', 'cleanSearch', 'translated'].forEach(field => {
      if (result[field] && typeof result[field] === 'string' && vinPattern.test(result[field])) {
        logger.error(
          {
            field,
            vinExposed: true,
            isRetry,
          },
          'openai-manager:oem-guardrail:vin-exposure-detected'
        );

        // Remove VIN from the field
        result[field] = result[field].replace(vinPattern, '[VIN_REDACTED]');

        // Reduce confidence due to privacy violation
        result.confidence = Math.max(0, result.confidence - 0.5);
      }
    });
  }

  return result;
}

/**
 * Stage 2: Listings Vetting with comprehensive production logic
 * Enriches marketplace items with compatibility assessment and confidence scoring
 *
 * @param {Object} payload - Vetting input
 * @param {Object} payload.vehicle - Vehicle context with optional VIN
 * @param {string} payload.searchClean - Clean search phrase from Stage 1
 * @param {string[]} [payload.oemNumbers] - Detected OEM numbers for matching
 * @param {Object} payload.itemsByProvider - Items grouped by provider (amazon, ebay, temu)
 * @param {string} [payload.correlationId] - Optional correlation ID for tracing
 * @returns {Promise<Object>} Enriched items with vetting results
 * @returns {Array} returns.items - Items with isMatch, confidence, matchedOEM attached
 * @returns {Object} returns.telemetry - Vetting performance metrics
 */
async function vetListings(payload) {
  const startTime = Date.now();
  const { vehicle, searchClean, oemNumbers = [], itemsByProvider = {}, correlationId } = payload;

  // Normalize inputs
  const normalizedSearchClean = String(searchClean || '').trim();
  if (!normalizedSearchClean) {
    throw new AppError('VALIDATION_ERROR', 400, 'searchClean is required and cannot be empty');
  }

  // Compute VIN hash for privacy-compliant processing (never log raw VIN)
  const vinHash = computeVinHash(vehicle?.vin);
  const hasVin = Boolean(vinHash);

  // Read current environment configuration
  const currentEnabled = process.env.OPENAI_ENABLED !== 'false';
  const currentVettingEnabled = process.env.OPENAI_VETTING_ENABLED !== 'false';
  const currentMode = process.env.OPENAI_MODE || 'mock';
  const model = process.env.OPENAI_MODEL || 'gpt-5';
  const promptVersion = process.env.OPENAI_PROMPT_VERSION || 'vet-v1.0';
  const schemaVersion = process.env.OPENAI_SCHEMA_VERSION || 'v1.0';
  const maxTokens = Number(process.env.OPENAI_MAX_OUTPUT_TOKENS || 500);

  // Flatten items from all providers while preserving order
  const allItems = [];
  const providerOrder = ['amazon', 'ebay', 'temu', 'aliexpress']; // Deterministic ordering

  providerOrder.forEach(provider => {
    if (itemsByProvider[provider] && Array.isArray(itemsByProvider[provider])) {
      itemsByProvider[provider].forEach(item => {
        allItems.push({ ...item, source: provider });
      });
    }
  });

  // Add any additional providers not in the standard list
  Object.entries(itemsByProvider).forEach(([provider, items]) => {
    if (!providerOrder.includes(provider) && Array.isArray(items)) {
      items.forEach(item => {
        allItems.push({ ...item, source: provider });
      });
    }
  });

  logger.debug(
    {
      hasVin,
      vinHash: vinHash || 'none',
      searchClean: normalizedSearchClean,
      oemCount: oemNumbers.length,
      providers: Object.keys(itemsByProvider),
      totalItems: allItems.length,
      mode: currentMode,
      enabled: currentEnabled,
      vettingEnabled: currentVettingEnabled,
    },
    'openai-manager:vet-listings:start'
  );

  // Handle disabled modes
  if (!currentEnabled || !currentVettingEnabled) {
    logger.info(
      {
        enabled: currentEnabled,
        vettingEnabled: currentVettingEnabled,
      },
      'openai-manager:vet-listings:disabled'
    );

    // Return items with no vetting (all false)
    const disabledItems = allItems.map(item => ({
      ...item,
      isMatch: false,
      confidence: 0.0,
      matchedOEM: null,
      reason: currentEnabled ? 'Vetting disabled' : 'AI disabled',
    }));

    // Log telemetry for disabled mode
    logger.info(
      {
        vetting_attempted: true,
        items_reviewed: allItems.length,
        items_matched: 0,
        match_rate: 0.0,
        avg_confidence: 0.0,
        confidence_buckets: { very_low: allItems.length },
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
      },
      'openai-manager:vet-listings:telemetry'
    );

    return {
      items: disabledItems,
      telemetry: {
        reviewed: allItems.length,
        matches: 0,
        matchRate: 0.0,
        avgConfidence: 0.0,
        latencyMs: Date.now() - startTime,
      },
    };
  }

  try {
    // Generate cache key for entire vetting request
    const providerSet = Object.keys(itemsByProvider).sort().join(',');
    const cacheKey = makeCacheKey({
      vehicle,
      searchClean: normalizedSearchClean,
      providerSet,
      promptVer: promptVersion,
      schemaVer: schemaVersion,
      vinHash,
    });

    // Check cache first
    const cached = await vettingCache.get(cacheKey);
    if (cached && cached.items && cached.items.length === allItems.length) {
      logger.debug(
        {
          cacheKey,
          itemCount: cached.items.length,
        },
        'openai-manager:vet-listings:cache-hit'
      );

      // Log telemetry for cache hit
      logger.info(
        {
          vetting_attempted: true,
          items_reviewed: cached.items.length,
          items_matched: cached.telemetry?.matches || 0,
          match_rate: cached.telemetry?.matchRate || 0.0,
          avg_confidence: cached.telemetry?.avgConfidence || 0.0,
          with_vin: hasVin,
          cache_hit: true,
          latency_ms: Date.now() - startTime,
        },
        'openai-manager:vet-listings:telemetry'
      );

      return cached;
    }

    // Process items individually with OpenAI calls (per-item approach for deterministic ordering)
    const vettedItems = [];
    let matchCount = 0;
    let totalConfidence = 0;
    const confidenceBuckets = {
      very_high: 0,
      high: 0,
      medium: 0,
      low: 0,
      very_low: 0,
    };

    for (let i = 0; i < allItems.length; i++) {
      const item = allItems[i];

      try {
        logger.debug(
          {
            itemIndex: i + 1,
            totalItems: allItems.length,
            itemSource: item.source,
            itemTitle: item.title?.substring(0, 50),
          },
          'openai-manager:vet-listings:item-start'
        );

        const vettingResult = await vetSingleItem({
          vehicle,
          searchClean: normalizedSearchClean,
          oemNumbers,
          item,
          hasVin,
          model,
          maxTokens,
          promptVersion,
        });

        // Apply guardrails to vetting result
        const guardedResult = await applyVettingGuardrails(vettingResult, {
          item,
          oemNumbers,
          hasVin,
          vinHash,
        });

        const vettedItem = {
          ...item,
          isMatch: guardedResult.isMatch,
          confidence: Math.round(guardedResult.confidence * 100) / 100, // Round to 2 decimals
          matchedOEM: guardedResult.matchedOEM,
          reason: guardedResult.reason,
        };

        vettedItems.push(vettedItem);

        if (vettedItem.isMatch) {
          matchCount++;
        }
        totalConfidence += vettedItem.confidence;

        // Count confidence buckets
        const bucket = getVettingConfidenceBucket(vettedItem.confidence);
        confidenceBuckets[bucket]++;
      } catch (itemError) {
        logger.warn(
          {
            itemIndex: i + 1,
            itemTitle: item.title?.substring(0, 50),
            error: itemError.message,
          },
          'openai-manager:vet-listings:item-error'
        );

        // Add item with failed vetting
        const failedItem = {
          ...item,
          isMatch: false,
          confidence: 0.0,
          matchedOEM: null,
          reason: 'Vetting failed',
        };

        vettedItems.push(failedItem);
        confidenceBuckets.very_low++;
      }
    }

    const telemetry = {
      reviewed: allItems.length,
      matches: matchCount,
      matchRate: allItems.length > 0 ? matchCount / allItems.length : 0.0,
      avgConfidence: allItems.length > 0 ? totalConfidence / allItems.length : 0.0,
      confidenceBuckets,
      latencyMs: Date.now() - startTime,
    };

    const result = {
      items: vettedItems,
      telemetry,
    };

    // Cache the result
    await vettingCache.set(cacheKey, result);

    logger.debug(
      {
        cacheKey,
        cached: true,
        itemCount: vettedItems.length,
      },
      'openai-manager:vet-listings:cache-set'
    );

    // Log comprehensive telemetry
    logger.info(
      {
        vetting_attempted: true,
        items_reviewed: allItems.length,
        items_matched: matchCount,
        match_rate: telemetry.matchRate,
        avg_confidence: telemetry.avgConfidence,
        confidence_buckets: confidenceBuckets,
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: telemetry.latencyMs,
      },
      'openai-manager:vet-listings:telemetry'
    );

    logger.info(
      {
        itemsReviewed: allItems.length,
        itemsMatched: matchCount,
        matchRate: telemetry.matchRate,
        avgConfidence: telemetry.avgConfidence,
        vinHash: vinHash || 'none',
        latencyMs: telemetry.latencyMs,
      },
      'openai-manager:vet-listings:success'
    );

    return result;
  } catch (error) {
    logger.error(
      {
        error: error.message,
        code: error.code,
        vinHash: vinHash || 'none',
        itemCount: allItems.length,
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:vet-listings:error'
    );

    // Log error telemetry
    logger.info(
      {
        vetting_attempted: true,
        items_reviewed: allItems.length,
        items_matched: 0,
        match_rate: 0.0,
        avg_confidence: 0.0,
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
        error_code: error.code || 'UNKNOWN',
      },
      'openai-manager:vet-listings:telemetry'
    );

    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError('OPENAI_ERROR', 500, `Listings vetting failed: ${error.message}`);
  }
}

/**
 * Vet a single marketplace item for compatibility
 * @param {Object} params - Single item vetting parameters
 * @returns {Promise<Object>} Vetting result with isMatch, confidence, matchedOEM, reason
 */
async function vetSingleItem(params) {
  const {
    vehicle,
    searchClean,
    oemNumbers,
    item,
    hasVin,
    model,
    maxTokens,
    promptVersion,
    correlationId,
  } = params;

  // Build prompts
  const systemPrompt = buildVettingSystem({
    promptVersion,
  });

  const userPrompt = buildVettingUser({
    vehicle,
    searchClean,
    oemNumbers,
    item,
    hasVin,
  });

  // Prepare headers with correlation ID
  const headers = correlationId ? { 'x-correlation-id': correlationId } : {};

  // Create mock response for non-live modes
  let mockResponse;
  const currentMode = process.env.OPENAI_MODE || 'mock';

  if (currentMode !== 'live') {
    // Deterministic mock vetting logic based on OEM presence and toy/replica detection
    const titleLower = (item.title || '').toLowerCase();
    const hasToyKeywords = hasToyReplicaKeywords(item.title || '');

    // Look for exact OEM matches in title
    const matchedOem = oemNumbers.find(oem => titleLower.includes(oem.toLowerCase())) || null;

    let isMatch = false;
    let confidence = 0.1; // Default low confidence
    let reason = 'No clear compatibility indicators';

    if (hasToyKeywords) {
      // Penalty for toy/replica keywords
      isMatch = false;
      confidence = 0.05;
      reason = 'Contains toy/replica keywords';
    } else if (matchedOem) {
      // High confidence for exact OEM match
      isMatch = true;
      confidence = hasVin ? 0.92 : 0.88; // Slightly higher with VIN
      reason = `Contains exact OEM: ${matchedOem}`;
    } else if (
      titleLower.includes('oem') ||
      titleLower.includes('genuine') ||
      titleLower.includes('original')
    ) {
      // Medium confidence for quality indicators
      isMatch = false; // Conservative without exact OEM
      confidence = hasVin ? 0.45 : 0.35;
      reason = 'Quality indicators present but no exact OEM match';
    }

    mockResponse = JSON.stringify({
      isMatch,
      confidence,
      matchedOEM: matchedOem,
      reason,
    });
  }

  // Call OpenAI Service
  const response = await OpenAIService.responses.create({
    model,
    // temperature: 0.0, // Deterministic for vetting
    max_output_tokens: maxTokens,
    text: {
      format: {
        type: 'json_object',
      },
    },
    tools: [], // No tools for vetting
    tool_choice: 'none',
    input: `${systemPrompt}\n\n${userPrompt}`,
    headers,
    mockResponse,
  });

  // Parse and validate response
  const parseResult = safeParseAiJson(response);
  if (!parseResult.ok) {
    throw new AppError('AI_OUTPUT_EMPTY', 502, `Vetting JSON parse failed: ${parseResult.error}`, {
      itemTitle: item.title?.substring(0, 50),
    });
  }

  const validationResult = validateAgainstSchema(parseResult.value, VETTING_AI_SCHEMA);
  if (!validationResult.ok) {
    throw new AppError(
      'AI_SCHEMA_MISMATCH',
      422,
      `Vetting schema validation failed: ${validationResult.errors?.join(', ')}`,
      {
        itemTitle: item.title?.substring(0, 50),
        errors: validationResult.errors,
      }
    );
  }

  return parseResult.value;
}

/**
 * Apply guardrails to vetting results
 * @param {Object} result - Raw vetting result from OpenAI
 * @param {Object} context - Vetting context for guardrails
 * @returns {Promise<Object>} Guarded vetting result
 */
async function applyVettingGuardrails(result, context) {
  const { item, oemNumbers, hasVin, vinHash, correlationId } = context;

  // Ensure result has required fields with defaults
  const guardedResult = {
    isMatch: Boolean(result.isMatch),
    confidence: typeof result.confidence === 'number' ? result.confidence : 0.0,
    matchedOEM: result.matchedOEM || null,
    reason: result.reason || 'No reason provided',
  };

  // Validate matchedOEM evidence-based requirement
  if (guardedResult.matchedOEM) {
    const titleLower = (item.title || '').toLowerCase();
    const descLower = (item.description || '').toLowerCase();
    const matchedOemLower = guardedResult.matchedOEM.toLowerCase();

    // Check if matchedOEM is explicitly mentioned in item data
    const hasEvidence =
      titleLower.includes(matchedOemLower) ||
      descLower.includes(matchedOemLower) ||
      oemNumbers.some(oem => oem.toLowerCase() === matchedOemLower);

    if (!hasEvidence) {
      logger.warn(
        {
          matchedOEM: guardedResult.matchedOEM,
          itemTitle: item.title?.substring(0, 50),
          reason: 'no_explicit_evidence',
        },
        'openai-manager:vetting-guardrail:oem-no-evidence'
      );

      // Remove matchedOEM without evidence and reduce confidence
      guardedResult.matchedOEM = null;
      guardedResult.confidence = Math.max(0, guardedResult.confidence - 0.3);
      guardedResult.reason = 'OEM removed - no explicit evidence found';
    }
  }

  // Apply toy/replica penalty
  const itemText = `${item.title || ''} ${item.description || ''}`;
  const hasToyKeywords = hasToyReplicaKeywords(itemText);

  if (hasToyKeywords) {
    logger.warn(
      {
        itemTitle: item.title?.substring(0, 50),
        toyKeywordsDetected: true,
        originalMatch: guardedResult.isMatch,
        originalConfidence: guardedResult.confidence,
      },
      'openai-manager:vetting-guardrail:toy-replica-penalty'
    );

    // Force isMatch to false unless we have very strong OEM evidence (rare edge case)
    if (guardedResult.confidence < 0.95 || !guardedResult.matchedOEM) {
      guardedResult.isMatch = false;
      guardedResult.confidence = Math.min(0.2, guardedResult.confidence); // Cap at 0.20
      guardedResult.reason = 'Toy/replica keywords detected';
    }
  }

  // Validate confidence bounds
  if (guardedResult.confidence < 0 || guardedResult.confidence > 1) {
    logger.warn(
      {
        invalidConfidence: guardedResult.confidence,
        itemTitle: item.title?.substring(0, 50),
      },
      'openai-manager:vetting-guardrail:invalid-confidence'
    );

    guardedResult.confidence = Math.max(0, Math.min(1, guardedResult.confidence));
  }

  // Ensure isMatch consistency with confidence
  if (guardedResult.isMatch && guardedResult.confidence < 0.7) {
    logger.warn(
      {
        inconsistentResult: true,
        isMatch: guardedResult.isMatch,
        confidence: guardedResult.confidence,
        itemTitle: item.title?.substring(0, 50),
      },
      'openai-manager:vetting-guardrail:match-confidence-inconsistent'
    );

    // Force isMatch to false if confidence is too low
    guardedResult.isMatch = false;
    guardedResult.reason = 'Confidence too low for positive match';
  }

  // Ensure no VIN exposure in any output field
  const vinPattern = context.vehicle?.vin
    ? new RegExp(context.vehicle.vin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    : null;

  if (vinPattern) {
    ['matchedOEM', 'reason'].forEach(field => {
      if (
        guardedResult[field] &&
        typeof guardedResult[field] === 'string' &&
        vinPattern.test(guardedResult[field])
      ) {
        logger.error(
          {
            field,
            vinExposed: true,
            itemTitle: item.title?.substring(0, 50),
          },
          'openai-manager:vetting-guardrail:vin-exposure-detected'
        );

        // Remove VIN from the field
        guardedResult[field] = guardedResult[field].replace(vinPattern, '[VIN_REDACTED]');

        // Force negative result due to privacy violation
        guardedResult.isMatch = false;
        guardedResult.confidence = Math.max(0, guardedResult.confidence - 0.8);
      }
    });
  }

  return guardedResult;
}

/**
 * Perform cleanSearch normalization using OpenAI (when OEM extraction is disabled)
 * @param {Object} params - Normalization parameters
 * @param {Object} params.vehicle - Vehicle context
 * @param {string} params.userQuery - User search query
 * @param {string} [params.locale] - Locale hint
 * @param {boolean} params.hasVin - VIN availability
 * @param {string} [params.vinHash] - VIN hash for caching
 * @param {number} params.startTime - Request start time
 * @returns {Promise<Object>} CleanSearch result with no partNumber
 */
async function performCleanSearchNormalization(params) {
  const { vehicle, userQuery, locale, hasVin, vinHash, startTime } = params;
  const currentMode = process.env.OPENAI_MODE || 'mock';
  const model = process.env.OPENAI_MODEL || 'gpt-4o';
  const maxTokens = Number(process.env.OPENAI_MAX_OUTPUT_TOKENS || 2000);

  // Detect Hebrew text
  const hebrewDetected = hasHebrew(userQuery);

  logger.info(
    {
      cleanSearchMode: true,
      vehicle: {
        make: vehicle?.make,
        model: vehicle?.model,
        year: vehicle?.year,
        hasEngine: Boolean(vehicle?.engine),
        hasVin: hasVin,
      },
      userQueryLength: userQuery.length,
      hebrewDetected,
      mode: currentMode,
    },
    'openai-manager:cleanSearch-normalization:start'
  );

  try {
    // Generate cache key for cleanSearch
    const cacheKey = makeCacheKey({
      vehicle,
      vinHash,
      userQuery,
      mode: 'cleanSearch',
      promptVer: 'cleanSearch-v1.0',
    });

    // Check cache first
    const cached = await oemCache.get(cacheKey);
    if (cached) {
      logger.debug({ cacheKey, cached: true }, 'openai-manager:cleanSearch:cache-hit');

      // Log telemetry for cache hit
      logger.info(
        {
          cleanSearch_attempted: true,
          confidence: cached.confidence,
          with_vin: hasVin,
          cache_hit: true,
          latency_ms: Date.now() - startTime,
        },
        'openai-manager:cleanSearch:telemetry'
      );

      return cached;
    }

    // Load cleanSearch system prompt
    const systemPromptPath = path.join(__dirname, 'prompts', 'cleanSearch.system.prompt.txt');
    const systemPrompt = fs.readFileSync(systemPromptPath, 'utf8');

    // Build user prompt for cleanSearch normalization
    const userPrompt = buildCleanSearchUserMessage({
      vehicle,
      userQuery: normalizeHebrew(userQuery),
      hebrewDetected,
    });

    // Privacy-safe logging
    const maskedVin = vehicle?.vin ? `${vehicle.vin.substring(0, 4)}****` : 'none';

    logger.debug(
      {
        vehicleData: {
          make: vehicle?.make,
          model: vehicle?.model,
          year: vehicle?.year,
          hasEngine: Boolean(vehicle?.engine),
          hasVin: Boolean(vehicle?.vin),
        },
        userQuery: userQuery,
        hebrewDetected,
        vinMasked: maskedVin,
        cleanSearchMode: true,
      },
      'openai-manager:cleanSearch-prompt-built'
    );

    // Call OpenAI Service for cleanSearch normalization
    const response = await makeCleanSearchRequest({
      systemPrompt,
      userPrompt,
      model,
      maxTokens,
      maskedVin,
    });

    let result = await processCleanSearchResponse(response, vehicle);

    // Log the result
    logger.info(
      {
        cleanSearch: result.cleanSearch,
        hasTranslation: Boolean(result.translated),
        confidence: result.confidence,
        vinMasked: maskedVin,
      },
      'openai-manager:cleanSearch-result-parsed'
    );

    // Apply basic guardrails for cleanSearch
    result = await applyCleanSearchGuardrails(result, {
      vehicle,
      userQuery,
      hasVin,
      vinHash,
    });

    // Always set partNumber to null in cleanSearch mode
    result.partNumber = null;

    // Round confidence to 2 decimals
    result.confidence = Math.round(result.confidence * 100) / 100;

    // Cache the result
    await oemCache.set(cacheKey, result);

    logger.debug(
      {
        cacheKey,
        cached: true,
      },
      'openai-manager:cleanSearch:cache-set'
    );

    // Log comprehensive telemetry
    logger.info(
      {
        cleanSearch_attempted: true,
        confidence: result.confidence,
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
        has_translation: Boolean(result.translated),
      },
      'openai-manager:cleanSearch:telemetry'
    );

    logger.info(
      {
        cleanSearchLength: result.cleanSearch?.length || 0,
        confidence: result.confidence,
        hasTranslation: Boolean(result.translated),
        vinHash: vinHash || 'none',
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:cleanSearch:success'
    );

    return result;
  } catch (error) {
    logger.error(
      {
        error: error.message,
        code: error.code,
        vinHash: vinHash || 'none',
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:cleanSearch:error'
    );

    // Log error telemetry
    logger.info(
      {
        cleanSearch_attempted: true,
        confidence: 0.0,
        with_vin: hasVin,
        cache_hit: false,
        latency_ms: Date.now() - startTime,
        error_code: error.code || 'UNKNOWN',
      },
      'openai-manager:cleanSearch:telemetry'
    );

    // Return fallback result instead of throwing
    return {
      partNumber: null,
      cleanSearch: createFallbackCleanSearch(vehicle, userQuery),
      translated: '',
      confidence: 0.0,
    };
  }
}

/**
 * Build user message for cleanSearch normalization
 * @param {Object} params - User message parameters
 * @param {Object} params.vehicle - Vehicle context
 * @param {string} params.userQuery - User search query
 * @param {boolean} params.hebrewDetected - Whether Hebrew was detected
 * @returns {string} User prompt for cleanSearch normalization
 */
function buildCleanSearchUserMessage(params) {
  const { vehicle, userQuery, hebrewDetected } = params;

  const hebrewNote = hebrewDetected ? ' (Hebrew text detected - provide translation)' : '';

  return `## Vehicle Information
- Make: ${vehicle?.make || 'Not specified'}
- Model: ${vehicle?.model || 'Not specified'}
- Year: ${vehicle?.year || 'Not specified'}
- Engine: ${vehicle?.engine || 'Not specified'}
- Submodel: ${vehicle?.submodel || 'Not specified'}

## User Query
"${userQuery}"${hebrewNote}

## Task
Convert the vehicle context and user query into a clean English search phrase. Format as: "<Make> <Model> <Year> <userQueryEnglish> <Engine>[ <Submodel?>]". Return valid JSON with cleanSearch, translated, and confidence fields.`;
}

/**
 * Make cleanSearch normalization request to OpenAI Service
 * @param {Object} params - Request parameters
 * @returns {Promise<Object>} OpenAI service response
 */
async function makeCleanSearchRequest(params) {
  const { systemPrompt, userPrompt, model, maxTokens, maskedVin = 'none' } = params;

  const currentMode = process.env.OPENAI_MODE || 'mock';

  // Mock response for non-live modes - follow exact template
  if (currentMode !== 'live') {
    // Extract vehicle info from user prompt to build proper mock response
    const userPromptLower = (params.userPrompt || '').toLowerCase();
    let mockMaker = 'MOCK',
      mockModel = 'MODEL',
      mockYear = '2017',
      mockPart = 'part',
      mockEngine = '',
      mockSubModel = '';

    // Extract actual values from user prompt if available
    if (userPromptLower.includes('kia')) mockMaker = 'KIA';
    if (userPromptLower.includes('sportage')) mockModel = 'SPORTAGE';
    if (userPromptLower.includes('honda')) mockMaker = 'HONDA';
    if (userPromptLower.includes('civic')) mockModel = 'CIVIC';
    if (userPromptLower.includes('toyota')) mockMaker = 'TOYOTA';
    if (userPromptLower.includes('camry')) mockModel = 'CAMRY';

    const yearMatch = userPromptLower.match(/\b(19|20)\d{2}\b/);
    if (yearMatch) mockYear = yearMatch[0];

    const engineMatch = userPromptLower.match(/engine:\s*([a-z0-9\.\-]+)/i);
    if (engineMatch) mockEngine = ` ${engineMatch[1].toUpperCase()}`;

    // Extract part from user query
    if (userPromptLower.includes('oil pump')) mockPart = 'oil pump';
    else if (userPromptLower.includes('brake')) mockPart = 'brake pads';
    else if (userPromptLower.includes('filter')) mockPart = 'filter';
    else if (userPromptLower.includes('spark')) mockPart = 'spark plugs';

    const mockCleanSearch = `${mockMaker} ${mockModel} ${mockYear} ${mockPart}${mockEngine}${mockSubModel}`;

    const mockResponse = {
      status: 'completed',
      output: [
        {
          type: 'text',
          text: JSON.stringify({
            cleanSearch: mockCleanSearch,
            translated: mockPart,
            confidence: 0.75,
            termsUsed: {
              maker: mockMaker,
              model: mockModel,
              year: mockYear,
              engine: mockEngine.trim() || null,
              subModel: mockSubModel || null,
              userQueryTerm: mockPart,
            },
          }),
        },
      ],
      usage: { input_tokens: 100, output_tokens: 50 },
      latencyMs: 100,
      usedWebSearch: false,
    };

    logger.debug(
      {
        mode: currentMode,
        mockResponseLength: JSON.stringify(mockResponse).length,
        vinMasked: maskedVin,
        cleanSearchMode: true,
      },
      'openai-service:mock-cleanSearch'
    );

    return mockResponse;
  }

  // Prepare input array for Responses API
  const input = [
    {
      role: 'system',
      content: systemPrompt,
    },
    {
      role: 'user',
      content: userPrompt,
    },
  ];

  const response = await OpenAIService.responses.create({
    model,
    max_output_tokens: maxTokens,
    text: {
      format: {
        type: 'json_schema',
        name: 'cleanSearch_normalization',
        schema: {
          type: 'object',
          properties: {
            cleanSearch: { type: 'string' },
            translated: { type: 'string' },
            confidence: { type: 'number' },
            termsUsed: {
              type: 'object',
              properties: {
                maker: { type: 'string' },
                model: { type: 'string' },
                year: { type: 'string' },
                engine: { type: ['string', 'null'] },
                subModel: { type: ['string', 'null'] },
                userQueryTerm: { type: 'string' },
              },
              required: ['maker', 'model', 'year', 'userQueryTerm'],
              additionalProperties: false,
            },
          },
          required: ['cleanSearch', 'translated', 'confidence', 'termsUsed'],
          additionalProperties: false,
        },
        strict: true,
      },
    },
    input, // Use input array for Responses API
  });

  // Log successful call with privacy-safe metadata
  logger.info(
    {
      model,
      maxTokens,
      vinMasked: maskedVin,
      hasSystemPrompt: Boolean(systemPrompt),
      hasUserPrompt: Boolean(userPrompt),
      responseLatency: response.latencyMs || 0,
      cleanSearchMode: true,
    },
    'openai-manager:cleanSearch-request-complete'
  );

  return response;
}

/**
 * Process OpenAI cleanSearch response and validate schema
 * @param {Object} response - Raw OpenAI service response
 * @param {Object} vehicle - Vehicle context for logging
 * @returns {Promise<Object>} Parsed and validated cleanSearch result
 */
async function processCleanSearchResponse(response, vehicle) {
  // Parse JSON response
  const parseResult = safeParseAiJson(response);
  if (!parseResult.ok) {
    throw new AppError(
      'AI_OUTPUT_EMPTY',
      502,
      `CleanSearch JSON parse failed: ${parseResult.error}`,
      {
        vehicle: `${vehicle?.make || 'unknown'} ${vehicle?.model || 'unknown'} ${vehicle?.year || 'unknown'}`,
      }
    );
  }

  // Validate basic structure (simpler than OEM schema)
  const result = parseResult.value;

  if (!result.cleanSearch || typeof result.cleanSearch !== 'string') {
    throw new AppError(
      'AI_SCHEMA_MISMATCH',
      422,
      'CleanSearch validation failed: cleanSearch field is required',
      {
        vehicle: `${vehicle?.make || 'unknown'} ${vehicle?.model || 'unknown'} ${vehicle?.year || 'unknown'}`,
      }
    );
  }

  // Ensure required fields have defaults
  result.translated = result.translated || '';
  result.confidence = typeof result.confidence === 'number' ? result.confidence : 0.75;

  return result;
}

/**
 * Deduplicate and normalize cleanSearch tokens
 * @param {string} cleanSearch - Raw cleanSearch string
 * @param {Object} vehicle - Vehicle context for validation
 * @returns {string} Normalized cleanSearch without duplicates
 */
function deduplicateCleanSearch(cleanSearch, vehicle) {
  if (!cleanSearch || typeof cleanSearch !== 'string') {
    return '';
  }

  // Normalize: lowercase → split → dedupe → join
  const tokens = cleanSearch
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(token => token.length > 0);

  // Remove exact duplicates while preserving order
  const seen = new Set();
  const uniqueTokens = tokens.filter(token => {
    if (seen.has(token)) {
      return false;
    }
    seen.add(token);
    return true;
  });

  // Reconstruct: preserve case for vehicle parts
  const result = uniqueTokens
    .map(token => {
      // Restore original case for known vehicle parts
      if (vehicle?.make && token === vehicle.make.toLowerCase()) {
        return vehicle.make.toUpperCase();
      }
      if (vehicle?.model && token === vehicle.model.toLowerCase()) {
        return vehicle.model.toUpperCase();
      }
      if (vehicle?.year && token === String(vehicle.year).toLowerCase()) {
        return String(vehicle.year);
      }
      if (vehicle?.engine && token === vehicle.engine.toLowerCase()) {
        return vehicle.engine.toUpperCase();
      }
      return token;
    })
    .join(' ');

  return result.replace(/\s+/g, ' ').trim();
}

/**
 * Apply guardrails to cleanSearch results
 * @param {Object} result - Parsed cleanSearch result
 * @param {Object} context - Validation context
 * @returns {Promise<Object>} Validated result with applied guardrails
 */
async function applyCleanSearchGuardrails(result, context) {
  const { vehicle, userQuery, hasVin, vinHash } = context;

  // First, deduplicate the cleanSearch to fix token repetition
  if (result.cleanSearch) {
    const originalSearch = result.cleanSearch;
    result.cleanSearch = deduplicateCleanSearch(result.cleanSearch, vehicle);

    if (originalSearch !== result.cleanSearch) {
      logger.info(
        {
          originalSearch,
          deduplicatedSearch: result.cleanSearch,
          cleanSearchMode: true,
        },
        'openai-manager:cleanSearch-guardrail:deduplicated'
      );
    }
  }

  // Ensure cleanSearch is always valid and searchable
  const vehicleParts = [vehicle?.make, vehicle?.model, String(vehicle?.year)].filter(Boolean);
  const searchLower = result.cleanSearch.toLowerCase();

  const missingParts = vehicleParts.filter(
    part => !searchLower.includes(String(part).toLowerCase())
  );

  // Patch cleanSearch if vehicle info is missing
  if (missingParts.length > 0 || !result.cleanSearch || result.cleanSearch.trim().length < 3) {
    logger.warn(
      {
        originalSearch: result.cleanSearch,
        missingParts,
        cleanSearchMode: true,
      },
      'openai-manager:cleanSearch-guardrail:search-missing-vehicle-or-invalid'
    );

    // Create enhanced search with vehicle context + user query
    let fallbackTerms = [];

    // Add vehicle information
    if (vehicleParts.length > 0) {
      fallbackTerms.push(...vehicleParts);
    }

    // Extract meaningful words from user query
    const queryWords = userQuery
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(
        word => word.length > 2 && !['the', 'for', 'and', 'with', 'part', 'parts'].includes(word)
      );

    if (queryWords.length > 0) {
      fallbackTerms.push(...queryWords.slice(0, 3)); // Take up to 3 meaningful words
    }

    // Add engine if available
    if (vehicle?.engine) {
      fallbackTerms.push(vehicle.engine);
    }

    // Add submodel if available
    if (vehicle?.submodel) {
      fallbackTerms.push(vehicle.submodel);
    }

    // Build and deduplicate the patched search
    const patchedSearch = fallbackTerms.join(' ');
    const originalSearch = result.cleanSearch;
    result.cleanSearch = deduplicateCleanSearch(patchedSearch, vehicle);

    logger.info(
      {
        originalSearch,
        patchedSearch: result.cleanSearch,
        fallbackUsed: true,
        cleanSearchMode: true,
      },
      'openai-manager:cleanSearch-guardrail:search-patched-always-valid'
    );
  }

  // Validate confidence bounds
  if (typeof result.confidence !== 'number' || result.confidence < 0 || result.confidence > 1) {
    logger.warn(
      {
        invalidConfidence: result.confidence,
        cleanSearchMode: true,
      },
      'openai-manager:cleanSearch-guardrail:invalid-confidence'
    );

    // Default to medium confidence for cleanSearch
    result.confidence = 0.75;
  }

  // Ensure confidence is never 0.0 for cleanSearch (as per requirements)
  if (result.confidence === 0.0) {
    result.confidence = 0.6;
  }

  // Ensure no VIN exposure in any output field
  const vinPattern = vehicle?.vin
    ? new RegExp(vehicle.vin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    : null;

  if (vinPattern) {
    ['cleanSearch', 'translated'].forEach(field => {
      if (result[field] && typeof result[field] === 'string' && vinPattern.test(result[field])) {
        logger.error(
          {
            field,
            vinExposed: true,
            cleanSearchMode: true,
          },
          'openai-manager:cleanSearch-guardrail:vin-exposure-detected'
        );

        // Remove VIN from the field
        result[field] = result[field].replace(vinPattern, '[VIN_REDACTED]');

        // Reduce confidence due to privacy violation
        result.confidence = Math.max(0.6, result.confidence - 0.2);
      }
    });
  }

  return result;
}

/**
 * Generate clean search query for marketplace aggregation
 * Separate from OEM resolution - focuses purely on creating searchable terms
 * Never processes VIN or extracts OEM part numbers (privacy-first design)
 *
 * @param {Object} payload - Clean search generation input
 * @param {string} payload.maker - Vehicle manufacturer
 * @param {string} payload.model - Vehicle model
 * @param {number} payload.year - Vehicle year
 * @param {string} payload.userQuery - User's search query (may be Hebrew)
 * @param {string} [payload.subModel] - Optional sub-model
 * @param {string} [payload.engine] - Optional engine code
 * @param {string} [payload.correlationId] - Optional correlation ID for tracing
 * @returns {Promise<Object>} Clean search DTO
 * @returns {string} returns.cleanSearch - Marketplace-optimized search query
 * @returns {string} returns.translated - Hebrew->English translation or original
 * @returns {number} returns.confidence - Confidence score 0.60-0.95
 */
async function generateCleanSearch(payload) {
  const startTime = Date.now();
  const { maker, model, year, userQuery, subModel, engine, correlationId } = payload;

  // Input validation
  if (!maker || !model || !year || !userQuery) {
    throw new AppError('VALIDATION_ERROR', 400, 'maker, model, year, and userQuery are required');
  }

  const normalizedQuery = String(userQuery || '').trim();
  if (!normalizedQuery) {
    throw new AppError('VALIDATION_ERROR', 400, 'userQuery cannot be empty');
  }

  // Privacy check - never process VIN (strict pattern matching)
  const vinSuspicious =
    /\b[A-HJ-NPR-Z0-9]{17}\b/i.test(normalizedQuery) || // Standard 17-char VIN
    /\b[A-HJ-NPR-Z0-9]{15,16}\b/i.test(normalizedQuery) || // Shorter VIN variants
    /^[A-HJ-NPR-Z0-9]{12,20}$/i.test(normalizedQuery.replace(/\s/g, '')); // Long alphanumeric sequences

  if (vinSuspicious) {
    const detectedPattern = normalizedQuery.match(/\b[A-HJ-NPR-Z0-9]{12,20}\b/i)?.[0] || 'unknown';

    logger.warn(
      {
        correlationId,
        vinSuspicious: true,
        detectedPattern,
        queryLength: normalizedQuery.length,
      },
      'openai-manager:cleanSearch:vin-detected-in-query'
    );

    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'VIN numbers or VIN-like strings are not allowed in search queries'
    );
  }

  // Read environment configuration from centralized config
  const currentEnabled = config.openai.enabled;
  const currentMode = config.openai.mode;
  const openaiModel = config.openai.model;

  // Build cache key (no VIN, no personal identifiers)
  const cacheKey = makeCacheKey({
    vehicle: {
      make: maker.toUpperCase(),
      model: model.toUpperCase(),
      year,
      engine: engine?.toUpperCase() || '',
    },
    userQuery: normalizedQuery,
    promptVer: 'cleanSearch-v1.0',
    schemaVer: 'v1.0',
  });

  // Check cache first - but validate cached data
  const cached = oemCache.get(cacheKey);
  if (cached && cached.cleanSearch && cached.confidence && cached.confidence > 0) {
    logger.info(
      {
        correlationId,
        cached: true,
        cacheKey: cacheKey.substring(0, 20) + '...',
        confidence: cached.confidence,
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:cleanSearch:cache-hit'
    );

    // Log final cleanSearch output (cache hit)
    logger.info(
      {
        cleanSearch: cached.cleanSearch,
        fallbackUsed: false,
        cached: true,
        correlationId,
      },
      '[CACHE] cleanSearch output'
    );

    return {
      ...cached,
      telemetry: {
        cached: true,
        latencyMs: Date.now() - startTime,
        model: 'cached',
        promptVersion: 'cached',
      },
    };
  }

  // Clear invalid cache entry if found
  if (cached) {
    logger.debug(
      {
        correlationId,
        invalidCache: true,
        cachedKeys: Object.keys(cached),
      },
      'openai-manager:cleanSearch:cache-invalid-cleared'
    );
    oemCache.del(cacheKey);
  }

  // Create fallback response if OpenAI is disabled
  if (!currentEnabled) {
    const fallback = createFallbackCleanSearch(
      { maker, model, year, engine, subModel },
      normalizedQuery
    );

    logger.info(
      {
        correlationId,
        openaiDisabled: true,
        fallbackUsed: true,
        confidence: 0.6,
        latencyMs: Date.now() - startTime,
      },
      'openai-manager:cleanSearch:disabled-fallback'
    );

    // Log final cleanSearch output (OpenAI disabled fallback)
    logger.info(
      {
        cleanSearch: fallback,
        fallbackUsed: true,
        cached: false,
        correlationId,
        reason: 'openai_disabled',
      },
      '[DISABLED] cleanSearch output'
    );

    // Build termsUsed for fallback
    const fallbackTermsUsed = {
      maker: maker.toUpperCase(),
      model: model.toUpperCase(),
      year: String(year),
      engine: engine?.toUpperCase() || null,
      subModel: subModel || null,
      userQueryTerm: normalizedQuery.toLowerCase(),
    };

    return {
      cleanSearch: fallback,
      translated: normalizedQuery,
      confidence: 0.6,
      termsUsed: fallbackTermsUsed,
      telemetry: {
        cached: false,
        openaiEnabled: false,
        fallbackUsed: true,
        latencyMs: Date.now() - startTime,
        model: 'fallback',
        promptVersion: 'fallback',
      },
    };
  }

  try {
    // Build prompt using new clean search prompt helper
    const promptPayload = buildCleanSearchPrompt({
      maker,
      model,
      year,
      userQuery: normalizedQuery,
      subModel,
      engine,
    });

    logger.debug(
      {
        correlationId,
        maker,
        model,
        year,
        hasSubModel: Boolean(subModel),
        hasEngine: Boolean(engine),
        queryLength: normalizedQuery.length,
        promptType: promptPayload.metadata.promptType,
      },
      'openai-manager:cleanSearch:request-start'
    );

    // Make OpenAI request
    const serviceResponse = await makeCleanSearchRequest({
      systemPrompt: promptPayload.system,
      userPrompt: promptPayload.user,
      model: openaiModel,
      maxTokens: 150, // Clean search responses are concise
      maskedVin: 'n/a', // No VIN processed
    });

    // Parse and validate response
    const parsedResponse = safeParseAiJson(serviceResponse.output?.[0]?.text || '{}');
    if (!parsedResponse.success) {
      throw new AppError(
        'OPENAI_ERROR',
        500,
        `Failed to parse OpenAI response: ${parsedResponse.error}`
      );
    }

    const rawResult = parsedResponse.data;

    // Validate that we have the required fields
    if (
      !rawResult.cleanSearch ||
      !rawResult.translated ||
      typeof rawResult.confidence !== 'number'
    ) {
      logger.warn(
        {
          correlationId,
          missingFields: {
            cleanSearch: !rawResult.cleanSearch,
            translated: !rawResult.translated,
            confidence: typeof rawResult.confidence !== 'number',
          },
        },
        'openai-manager:cleanSearch:invalid-response-format'
      );

      throw new AppError('OPENAI_ERROR', 500, 'OpenAI response missing required fields');
    }

    // Apply guardrails and privacy checks
    const guardrailContext = {
      vehicle: { maker, model, year, engine },
      userQuery: normalizedQuery,
      correlationId,
      cleanSearchMode: true,
    };

    const result = await applyCleanSearchGuardrails(rawResult, guardrailContext);

    // Cache successful result (short TTL for clean search)
    const cacheValue = {
      cleanSearch: result.cleanSearch,
      translated: result.translated,
      confidence: result.confidence,
      termsUsed: result.termsUsed,
    };

    // Only cache if we have valid data
    if (result.cleanSearch && result.confidence && result.confidence > 0) {
      oemCache.set(cacheKey, cacheValue, 5 * 60 * 1000); // 5 minute TTL
    }

    const totalLatency = Date.now() - startTime;

    logger.info(
      {
        correlationId,
        confidence: result.confidence,
        cleanSearchLength: result.cleanSearch?.length || 0,
        translatedLength: result.translated?.length || 0,
        hasHebrew: hasHebrew(normalizedQuery),
        openaiLatencyMs: serviceResponse.latencyMs,
        totalLatencyMs: totalLatency,
        inputTokens: serviceResponse.usage?.input_tokens,
        outputTokens: serviceResponse.usage?.output_tokens,
        model: openaiModel,
        mode: currentMode,
      },
      'openai-manager:cleanSearch:success'
    );

    // Log final cleanSearch output (OpenAI success)
    logger.info(
      {
        cleanSearch: result.cleanSearch,
        fallbackUsed: false,
        cached: false,
        correlationId,
        confidence: result.confidence,
      },
      '[OPENAI] cleanSearch output'
    );

    return {
      cleanSearch: result.cleanSearch,
      translated: result.translated,
      confidence: result.confidence,
      termsUsed: result.termsUsed || null,
      telemetry: {
        cached: false,
        openaiEnabled: true,
        fallbackUsed: false,
        latencyMs: totalLatency,
        openaiLatencyMs: serviceResponse.latencyMs,
        model: openaiModel,
        promptVersion: 'cleanSearch-v2.0',
        inputTokens: serviceResponse.usage?.input_tokens || 0,
        outputTokens: serviceResponse.usage?.output_tokens || 0,
        mode: currentMode,
      },
    };
  } catch (error) {
    const totalLatency = Date.now() - startTime;

    logger.error(
      {
        correlationId,
        error: error.message,
        errorCode: error.code,
        totalLatencyMs: totalLatency,
        model: openaiModel,
        mode: currentMode,
      },
      'openai-manager:cleanSearch:error'
    );

    // Return fallback on error
    const fallback = createFallbackCleanSearch(
      { maker, model, year, engine, subModel },
      normalizedQuery
    );

    // Log final cleanSearch output (error fallback)
    logger.info(
      {
        cleanSearch: fallback,
        fallbackUsed: true,
        cached: false,
        correlationId,
        reason: 'openai_error',
      },
      '[ERROR] cleanSearch output'
    );

    // Build termsUsed for error fallback
    const errorTermsUsed = {
      maker: maker.toUpperCase(),
      model: model.toUpperCase(),
      year: String(year),
      engine: engine?.toUpperCase() || null,
      subModel: subModel || null,
      userQueryTerm: normalizedQuery.toLowerCase(),
    };

    return {
      cleanSearch: fallback,
      translated: normalizedQuery,
      confidence: 0.6,
      termsUsed: errorTermsUsed,
      telemetry: {
        cached: false,
        openaiEnabled: true,
        fallbackUsed: true,
        error: error.message,
        latencyMs: totalLatency,
        model: 'fallback',
        promptVersion: 'fallback',
      },
    };
  }
}

module.exports = {
  resolveOEM,
  vetListings,
  generateCleanSearch,
};
