/**
 * Telemetry and Performance Tracking Utility
 * 
 * Purpose: Uniform performance tracking and logging across services
 * Phase: 6 - Utility Modules Integration
 * 
 * @module utils/telemetry
 */

import { logger } from './logger.js';

/**
 * Telemetry data structure
 * @typedef {Object} TelemetryData
 * @property {string} service - Service name (e.g., 'rainforest_api', 'ebay_official_api')
 * @property {number} phase - Implementation phase number
 * @property {number} latencyMs - Request latency in milliseconds
 * @property {boolean} success - Whether the operation succeeded
 * @property {string} timestamp - ISO timestamp of the operation
 * @property {number} [itemsReturned] - Number of items returned (if applicable)
 * @property {Object} [metadata] - Additional service-specific metadata
 */

/**
 * Create telemetry tracker for a service operation
 * Returns an object with methods to track start, end, and generate telemetry
 * 
 * @param {string} service - Service identifier
 * @param {number} phase - Implementation phase
 * @param {Object} metadata - Additional metadata to include
 * @returns {Object} Telemetry tracker with start(), end(), and getData() methods
 * 
 * @example
 * const tracker = createTelemetryTracker('rainforest_api', 3, { cleanSearch: 'test' });
 * tracker.start();
 * // ... perform operation ...
 * const telemetry = tracker.end({ success: true, itemsReturned: 10 });
 */
export function createTelemetryTracker(service, phase, metadata = {}) {
  let startTime = null;
  let endTime = null;

  return {
    /**
     * Mark the start of the operation
     */
    start() {
      startTime = Date.now();
    },

    /**
     * Mark the end of the operation and return telemetry data
     * @param {Object} result - Operation result
     * @param {boolean} result.success - Whether operation succeeded
     * @param {number} [result.itemsReturned] - Number of items returned
     * @param {Object} [result.metadata] - Additional metadata
     * @returns {TelemetryData} Complete telemetry data
     */
    end(result = {}) {
      endTime = Date.now();
      const latencyMs = startTime ? endTime - startTime : 0;

      const telemetry = {
        service,
        phase,
        latencyMs,
        success: result.success !== false, // Default to true unless explicitly false
        timestamp: new Date(endTime).toISOString(),
        ...metadata,
      };

      if (result.itemsReturned !== undefined) {
        telemetry.itemsReturned = result.itemsReturned;
      }

      if (result.metadata) {
        telemetry.metadata = { ...telemetry.metadata, ...result.metadata };
      }

      return telemetry;
    },

    /**
     * Get current telemetry data without ending the operation
     * @returns {TelemetryData} Current telemetry snapshot
     */
    getData() {
      const currentTime = Date.now();
      const latencyMs = startTime ? currentTime - startTime : 0;

      return {
        service,
        phase,
        latencyMs,
        timestamp: new Date(currentTime).toISOString(),
        ...metadata,
      };
    },
  };
}

/**
 * Create simple telemetry data from parameters
 * Use when you already have start/end times
 * 
 * @param {string} service - Service identifier
 * @param {number} phase - Implementation phase
 * @param {number} startTime - Operation start timestamp (ms)
 * @param {Object} params - Additional parameters
 * @returns {TelemetryData} Telemetry data object
 * 
 * @example
 * const startTime = Date.now();
 * // ... perform operation ...
 * const telemetry = createTelemetry('rainforest_api', 3, startTime, {
 *   cleanSearch: 'test',
 *   page: 1,
 *   itemsReturned: 10
 * });
 */
export function createTelemetry(service, phase, startTime, params = {}) {
  const latencyMs = Date.now() - startTime;

  return {
    service,
    phase,
    latencyMs,
    timestamp: new Date().toISOString(),
    ...params,
  };
}

/**
 * Log telemetry data with appropriate log level
 * 
 * @param {TelemetryData} telemetry - Telemetry data to log
 * @param {string} operation - Operation description
 * @param {string} level - Log level ('info', 'warn', 'error', 'debug')
 */
export function logTelemetry(telemetry, operation, level = 'info') {
  const logData = {
    ...telemetry,
    operation,
  };

  switch (level) {
    case 'error':
      logger.error(logData, `telemetry:${operation}:error`);
      break;
    case 'warn':
      logger.warn(logData, `telemetry:${operation}:warn`);
      break;
    case 'debug':
      logger.debug(logData, `telemetry:${operation}:debug`);
      break;
    case 'info':
    default:
      logger.info(logData, `telemetry:${operation}:info`);
      break;
  }
}

/**
 * Calculate performance statistics from multiple telemetry entries
 * 
 * @param {TelemetryData[]} telemetryArray - Array of telemetry data
 * @returns {Object} Performance statistics
 * 
 * @example
 * const stats = calculatePerformanceStats([telemetry1, telemetry2, telemetry3]);
 * // Returns: { avgLatencyMs: 1500, minLatencyMs: 1200, maxLatencyMs: 1800, ... }
 */
export function calculatePerformanceStats(telemetryArray) {
  if (!Array.isArray(telemetryArray) || telemetryArray.length === 0) {
    return {
      count: 0,
      avgLatencyMs: 0,
      minLatencyMs: 0,
      maxLatencyMs: 0,
      successRate: 0,
    };
  }

  const latencies = telemetryArray.map(t => t.latencyMs).filter(l => typeof l === 'number');
  const successes = telemetryArray.filter(t => t.success === true).length;

  return {
    count: telemetryArray.length,
    avgLatencyMs: Math.round(latencies.reduce((sum, l) => sum + l, 0) / latencies.length),
    minLatencyMs: Math.min(...latencies),
    maxLatencyMs: Math.max(...latencies),
    successRate: successes / telemetryArray.length,
    totalLatencyMs: latencies.reduce((sum, l) => sum + l, 0),
  };
}

/**
 * Format latency for human-readable display
 * 
 * @param {number} latencyMs - Latency in milliseconds
 * @returns {string} Formatted latency string
 * 
 * @example
 * formatLatency(1234) // Returns "1.23s"
 * formatLatency(500) // Returns "500ms"
 */
export function formatLatency(latencyMs) {
  if (latencyMs >= 1000) {
    return `${(latencyMs / 1000).toFixed(2)}s`;
  }
  return `${Math.round(latencyMs)}ms`;
}

/**
 * Create a performance summary for multiple service calls
 * Useful for aggregating results from multiple marketplace services
 * 
 * @param {Object} telemetryByService - Object mapping service names to telemetry data
 * @returns {Object} Performance summary
 * 
 * @example
 * const summary = createPerformanceSummary({
 *   amazon: telemetryAmazon,
 *   ebay: telemetryEbay
 * });
 */
export function createPerformanceSummary(telemetryByService) {
  const summary = {
    services: {},
    totals: {
      servicesQueried: 0,
      servicesSucceeded: 0,
      servicesFailed: 0,
      totalLatencyMs: 0,
      totalItems: 0,
    },
  };

  for (const [serviceName, telemetry] of Object.entries(telemetryByService)) {
    summary.totals.servicesQueried++;
    
    if (telemetry.success) {
      summary.totals.servicesSucceeded++;
    } else {
      summary.totals.servicesFailed++;
    }

    summary.totals.totalLatencyMs += telemetry.latencyMs || 0;
    summary.totals.totalItems += telemetry.itemsReturned || 0;

    summary.services[serviceName] = {
      latency: formatLatency(telemetry.latencyMs || 0),
      success: telemetry.success,
      items: telemetry.itemsReturned || 0,
    };
  }

  summary.totals.successRate = summary.totals.servicesQueried > 0
    ? summary.totals.servicesSucceeded / summary.totals.servicesQueried
    : 0;

  return summary;
}

/**
 * Measure execution time of an async function
 * Returns both the result and the execution time
 * 
 * @param {Function} fn - Async function to measure
 * @returns {Promise<{result: *, durationMs: number}>} Result and duration
 * 
 * @example
 * const { result, durationMs } = await measureExecutionTime(async () => {
 *   return await fetchData();
 * });
 */
export async function measureExecutionTime(fn) {
  const startTime = Date.now();
  const result = await fn();
  const durationMs = Date.now() - startTime;

  return { result, durationMs };
}

export default {
  createTelemetryTracker,
  createTelemetry,
  logTelemetry,
  calculatePerformanceStats,
  formatLatency,
  createPerformanceSummary,
  measureExecutionTime,
};

