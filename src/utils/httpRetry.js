/**
 * HTTP Retry & Timeout Utility
 * 
 * Purpose: Handle exponential-backoff retries and timeout logic globally
 * Phase: 6 - Utility Modules Integration
 * 
 * @module utils/httpRetry
 */

import { logger } from './logger.js';

/**
 * Retry configuration
 * @typedef {Object} RetryConfig
 * @property {number} retries - Maximum number of retry attempts (default: 2)
 * @property {number} baseDelayMs - Base delay between retries in ms (default: 300)
 * @property {number} maxDelayMs - Maximum delay between retries in ms (default: 10000)
 * @property {number} factor - Exponential backoff factor (default: 2)
 * @property {Function} shouldRetry - Function to determine if error is retryable
 */

/**
 * Default retry-able error checker
 * Retries on network errors, timeouts, and 5xx server errors
 * 
 * @param {Error} error - Error object to check
 * @returns {boolean} True if error is retryable
 */
function defaultShouldRetry(error) {
  // Retry on network errors
  if (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
    return true;
  }

  // Retry on timeout errors
  if (error.message && error.message.toLowerCase().includes('timeout')) {
    return true;
  }

  // Retry on 5xx server errors
  if (error.status >= 500 && error.status < 600) {
    return true;
  }

  // Retry on 429 Too Many Requests
  if (error.status === 429) {
    return true;
  }

  // Don't retry on 4xx client errors (except 429)
  if (error.status >= 400 && error.status < 500) {
    return false;
  }

  // Default: don't retry
  return false;
}

/**
 * Calculate delay for next retry attempt with exponential backoff
 * 
 * @param {number} attempt - Current attempt number (1-based)
 * @param {number} baseDelayMs - Base delay in milliseconds
 * @param {number} factor - Exponential backoff factor
 * @param {number} maxDelayMs - Maximum delay in milliseconds
 * @returns {number} Delay in milliseconds
 */
function calculateDelay(attempt, baseDelayMs, factor, maxDelayMs) {
  const exponentialDelay = baseDelayMs * Math.pow(factor, attempt - 1);
  return Math.min(exponentialDelay, maxDelayMs);
}

/**
 * Sleep for specified milliseconds
 * 
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Execute function with retry logic and exponential backoff
 * 
 * @param {Function} fn - Async function to execute
 * @param {RetryConfig} config - Retry configuration
 * @returns {Promise<*>} Result from successful function execution
 * @throws {Error} Last error if all retries fail
 * 
 * @example
 * const data = await withRetry(
 *   () => makeApiRequest('/products'),
 *   { retries: 3, baseDelayMs: 500 }
 * );
 */
export async function withRetry(fn, config = {}) {
  const {
    retries = 2,
    baseDelayMs = 300,
    maxDelayMs = 10000,
    factor = 2,
    shouldRetry = defaultShouldRetry,
  } = config;

  let lastError;
  const maxAttempts = retries + 1; // Initial attempt + retries

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await fn();
      
      // Log success if there were previous failures
      if (attempt > 1) {
        logger.info(
          {
            attempt,
            totalAttempts: maxAttempts,
          },
          'http-retry:success-after-retry'
        );
      }
      
      return result;
    } catch (error) {
      lastError = error;

      // Check if we should retry this error
      const isRetryable = shouldRetry(error);
      const hasMoreAttempts = attempt < maxAttempts;

      if (!isRetryable || !hasMoreAttempts) {
        logger.warn(
          {
            attempt,
            totalAttempts: maxAttempts,
            errorMessage: error.message,
            errorCode: error.code,
            errorStatus: error.status,
            isRetryable,
            hasMoreAttempts,
          },
          'http-retry:final-failure'
        );
        throw error;
      }

      // Calculate delay and wait before retry
      const delayMs = calculateDelay(attempt, baseDelayMs, factor, maxDelayMs);
      
      logger.debug(
        {
          attempt,
          totalAttempts: maxAttempts,
          delayMs,
          errorMessage: error.message,
          errorCode: error.code,
          errorStatus: error.status,
        },
        'http-retry:retrying'
      );

      await sleep(delayMs);
    }
  }

  // This should never be reached, but just in case
  throw lastError;
}

/**
 * Execute function with timeout
 * Throws error if function takes longer than specified timeout
 * 
 * @param {Function} fn - Async function to execute
 * @param {number} timeoutMs - Timeout in milliseconds
 * @param {string} [timeoutMessage] - Custom timeout error message
 * @returns {Promise<*>} Result from function execution
 * @throws {Error} Timeout error if execution takes too long
 * 
 * @example
 * const data = await withTimeout(
 *   () => makeApiRequest('/products'),
 *   5000,
 *   'API request timed out'
 * );
 */
export async function withTimeout(fn, timeoutMs, timeoutMessage = null) {
  return Promise.race([
    fn(),
    new Promise((_, reject) => {
      setTimeout(() => {
        const error = new Error(timeoutMessage || `Operation timed out after ${timeoutMs}ms`);
        error.code = 'ETIMEDOUT';
        reject(error);
      }, timeoutMs);
    }),
  ]);
}

/**
 * Execute function with both retry and timeout logic
 * Combines withRetry and withTimeout for robust API calls
 * 
 * @param {Function} fn - Async function to execute
 * @param {Object} options - Combined configuration
 * @param {number} options.timeoutMs - Timeout in milliseconds
 * @param {RetryConfig} options.retry - Retry configuration
 * @returns {Promise<*>} Result from successful function execution
 * 
 * @example
 * const data = await withRetryAndTimeout(
 *   () => makeApiRequest('/products'),
 *   {
 *     timeoutMs: 10000,
 *     retry: { retries: 3, baseDelayMs: 500 }
 *   }
 * );
 */
export async function withRetryAndTimeout(fn, options = {}) {
  const { timeoutMs = 30000, retry = {} } = options;

  return withRetry(
    () => withTimeout(fn, timeoutMs, `Request timed out after ${timeoutMs}ms`),
    retry
  );
}

/**
 * Create a retryable version of any async function
 * Returns a new function that automatically retries on failure
 * 
 * @param {Function} fn - Async function to make retryable
 * @param {RetryConfig} config - Retry configuration
 * @returns {Function} Wrapped function with retry logic
 * 
 * @example
 * const retryableFetch = makeRetryable(
 *   async (url) => fetch(url),
 *   { retries: 3, baseDelayMs: 500 }
 * );
 * 
 * const response = await retryableFetch('https://api.example.com/data');
 */
export function makeRetryable(fn, config = {}) {
  return async (...args) => {
    return withRetry(() => fn(...args), config);
  };
}

export default {
  withRetry,
  withTimeout,
  withRetryAndTimeout,
  makeRetryable,
  defaultShouldRetry,
};

