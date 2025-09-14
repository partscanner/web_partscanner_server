const OpenAI = require("openai");

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

console.log("[CHATGPT] OPENAI_API_KEY present?", Boolean(process.env.OPENAI_API_KEY));

// Rate limiting and caching configuration
const RATE_LIMIT_DELAY = 1000; // 1 second between requests
const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 2000, 4000]; // Exponential backoff
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache TTL

// In-memory cache and rate limiting state
const cache = new Map();
let lastRequestTime = 0;

// Model fallback chain for reliability
const MODELS = [
  "gpt-3.5-turbo",
  "gpt-4o-mini",
  "gpt-4-turbo-preview"
];

/**
 * Utility function for delays
 */
async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Generate cache key from prompt
 */
function getCacheKey(prompt) {
  return Buffer.from(prompt).toString('base64');
}

/**
 * Check if cached entry is still valid
 */
function isCacheValid(timestamp) {
  return Date.now() - timestamp < CACHE_TTL;
}

/**
 * Make OpenAI API request with retry logic and model fallback
 * Handles rate limiting, authentication, and server errors gracefully
 */
async function makeRequestWithRetry(prompt, modelIndex = 0) {
  const model = MODELS[modelIndex];
  
  try {
    console.log(`[CHATGPT] Attempting request with model: ${model}`);
    
    const response = await client.chat.completions.create({
      model: model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
      max_tokens: 500,
    });

    const content = response.choices[0].message.content;
    console.log(`[CHATGPT] Success with model: ${model}`);
    return { success: true, content, model };
    
  } catch (error) {
    console.error(`[CHATGPT] Error with model ${model}:`, error.message);
    
    // Handle model not found - try next model
    if (error.status === 404) {
      console.error(`[CHATGPT] Model ${model} not found, trying next model`);
      if (modelIndex < MODELS.length - 1) {
        return await makeRequestWithRetry(prompt, modelIndex + 1);
      }
    }
    
    // Handle rate limiting - try next model after delay
    if (error.status === 429) {
      console.error(`[CHATGPT] Rate limit exceeded for model ${model}`);
      if (modelIndex < MODELS.length - 1) {
        await sleep(RETRY_DELAYS[modelIndex] || 2000);
        return await makeRequestWithRetry(prompt, modelIndex + 1);
      }
    }
    
    // Handle authentication errors - fail immediately
    if (error.status === 401) {
      console.error(`[CHATGPT] Authentication failed - check API key`);
      throw new Error("OpenAI API authentication failed");
    }
    
    // Handle server errors - try next model after delay
    if (error.status === 500) {
      console.error(`[CHATGPT] OpenAI server error`);
      if (modelIndex < MODELS.length - 1) {
        await sleep(RETRY_DELAYS[modelIndex] || 2000);
        return await makeRequestWithRetry(prompt, modelIndex + 1);
      }
    }
    
    throw error;
  }
}

/**
 * Main ChatGPT service function with caching and rate limiting
 * Returns AI-generated content for automotive OEM extraction
 */
async function askChatGPT(prompt) {
  // Check cache for existing response
  const cacheKey = getCacheKey(prompt);
  const cached = cache.get(cacheKey);
  if (cached && isCacheValid(cached.timestamp)) {
    console.log("[CHATGPT] Returning cached result");
    return cached.content;
  }

  // Apply rate limiting between requests
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;
  if (timeSinceLastRequest < RATE_LIMIT_DELAY) {
    const delay = RATE_LIMIT_DELAY - timeSinceLastRequest;
    console.log(`[CHATGPT] Rate limiting: waiting ${delay}ms`);
    await sleep(delay);
  }

  try {
    const result = await makeRequestWithRetry(prompt);
    
    if (result.success) {
      // Cache successful result for future use
      cache.set(cacheKey, {
        content: result.content,
        timestamp: Date.now()
      });
      
      // Clean old cache entries to prevent memory leaks
      if (cache.size > 100) {
        const entries = Array.from(cache.entries());
        entries.sort((a, b) => a[1].timestamp - b[1].timestamp);
        const toDelete = entries.slice(0, 20);
        toDelete.forEach(([key]) => cache.delete(key));
      }
      
      lastRequestTime = Date.now();
      return result.content;
    }
    
    throw new Error("All models failed");
    
  } catch (error) {
    console.error("[CHATGPT] All attempts failed:", error.message);
    throw new Error(`OpenAI API failed: ${error.message}`);
  }
}

module.exports = { askChatGPT };
