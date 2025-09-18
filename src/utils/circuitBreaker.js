/**
 * Shared circuit breaker. Keyed per host/baseURL. Services consume this in Phase 5.
 * 
 * Responsibilities:
 * - Provide circuit breaker instances keyed by hostname
 * - Track success/failure rates per external service
 * - Prevent cascading failures by failing fast when services are down
 * - Share circuit breaker state across all marketplace services
 * - Implement half-open state for recovery testing
 * 
 * Layer: Utils (stateless, deterministic helpers)
 * Used by: Services via utils/http.js wrapper
 * 
 * @module utils/circuitBreaker
 */

/**
 * Create circuit breaker with specified configuration
 * @param {Object} [options] - Circuit breaker options
 * @param {number} [options.failureThreshold=5] - Failures before opening circuit
 * @param {number} [options.successThreshold=3] - Successes to close circuit
 * @param {number} [options.timeout=30000] - Timeout before half-open (ms)
 * @param {Function} [options.onOpen] - Callback when circuit opens
 * @param {Function} [options.onClose] - Callback when circuit closes
 * @returns {Object} Circuit breaker instance
 */
function createCircuitBreaker(options = {}) {
  const config = {
    failureThreshold: options.failureThreshold || 5,
    successThreshold: options.successThreshold || 3,
    timeout: options.timeout || 30000,
    onOpen: options.onOpen || (() => {}),
    onClose: options.onClose || (() => {}),
    onHalfOpen: options.onHalfOpen || (() => {})
  };

  let state = 'CLOSED';
  let failureCount = 0;
  let successCount = 0;
  let lastFailureTime = null;

  const breaker = {
    /**
     * Execute function with circuit breaker protection
     */
    async execute(fn) {
      if (state === 'OPEN') {
        if (lastFailureTime && (Date.now() - lastFailureTime) >= config.timeout) {
          state = 'HALF_OPEN';
          successCount = 0;
          config.onHalfOpen();
        } else {
          throw new Error('Circuit breaker is OPEN');
        }
      }

      try {
        const result = await fn();
        breaker.recordSuccess();
        return result;
      } catch (error) {
        breaker.recordFailure();
        throw error;
      }
    },

    /**
     * Check if circuit breaker is open
     */
    isOpen() {
      return state === 'OPEN';
    },

    /**
     * Get current circuit breaker state
     */
    getState() {
      return state;
    },

    /**
     * Record successful execution
     */
    recordSuccess() {
      if (state === 'HALF_OPEN') {
        successCount++;
        if (successCount >= config.successThreshold) {
          state = 'CLOSED';
          failureCount = 0;
          config.onClose();
        }
      } else if (state === 'CLOSED') {
        failureCount = 0;
      }
    },

    /**
     * Record failed execution
     */
    recordFailure() {
      failureCount++;
      lastFailureTime = Date.now();

      if (state === 'CLOSED' && failureCount >= config.failureThreshold) {
        state = 'OPEN';
        config.onOpen();
      } else if (state === 'HALF_OPEN') {
        state = 'OPEN';
        config.onOpen();
      }
    },

    /**
     * Get circuit breaker statistics
     */
    getStats() {
      return {
        state,
        failureCount,
        successCount,
        lastFailureTime
      };
    }
  };

  return breaker;
}

/**
 * Wrap HTTP client with circuit breaker protection
 * @param {Object} client - HTTP client to protect
 * @param {Object|string} breaker - Circuit breaker instance or host key
 * @returns {Object} Protected HTTP client
 */
function withCircuitBreaker(client, breaker) {
  // TODO: Phase 5 - Implement circuit breaker wrapper:
  // - Wrap client methods with circuit breaker execution
  // - Fail fast when circuit is open (return cached error)
  // - Record success/failure based on response status
  // - Use shared circuit breaker instances by hostname
  return client; // Placeholder return
}

/**
 * Get or create circuit breaker instance for host
 * @param {string} hostKey - Hostname or base URL key
 * @param {Object} [options] - Circuit breaker options
 * @returns {Object} Circuit breaker instance for host
 */
function getCircuitBreaker(hostKey, options = {}) {
  // TODO: Phase 5 - Implement shared circuit breaker registry:
  // - Maintain Map of hostKey -> circuit breaker instances
  // - Create new instances as needed with default options
  // - Share instances across all service calls to same host
  // - Examples: 'real-time-amazon-data.p.rapidapi.com', 'ebay-data-scraper.p.rapidapi.com'
  throw new Error('Circuit breaker registry not implemented');
}

/**
 * Global circuit breaker statistics
 * @returns {Object} Stats for all circuit breakers
 */
function getGlobalStats() {
  // TODO: Phase 5 - Implement global stats collection:
  // - Return stats for all registered circuit breakers
  // - Include: state, failure count, success count, last failure time
  // - Useful for health checks and monitoring
  return {};
}

module.exports = {
  createCircuitBreaker,
  withCircuitBreaker,
  getCircuitBreaker,
  getGlobalStats
};
