/**
 * Thin client for GOV IL data API. Handles raw HTTP calls only.
 *
 * Responsibilities:
 * - Make HTTP requests to GOV data API
 * - Handle timeouts and basic retries
 * - Return raw JSON response or throw typed errors
 * - NO business logic, NO DTO mapping, NO caching
 *
 * Input: carNumber (string)
 * Output: Raw GOV API response
 *
 * Layer: Clients (thin API client)
 * Dependencies: utils/http, config/gov
 *
 * @module clients/gov
 */

import { createHttpClient, withRetries, withLogging } from '../utils/http.js';
import { withCircuitBreaker } from '../utils/circuitBreaker.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { govConfig } from '../config/gov.config.js';

// Create configured HTTP client for GOV API
const baseClient = createHttpClient({
  timeoutMs: govConfig.timeoutMs,
  baseURL: govConfig.baseURL,
  headers: {
    Accept: 'application/json',
    'User-Agent': 'CarParts-Backend/1.0',
  },
});

// Wrap with retry logic and circuit breaker
const httpClient = withCircuitBreaker(
  withLogging(
    withRetries(baseClient, {
      retries: govConfig.retries,
      baseDelayMs: govConfig.baseDelayMs,
      factor: 2,
    }),
    {
      logHeaders: false,
      redactHeaders: [],
    }
  ),
  'data.gov.il' // Circuit breaker keyed by hostname
);

/**
 * Parse GOV API response
 * @param {Response} response - Fetch response object
 * @returns {Promise<Object>} Parsed response data
 */
async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    return await response.json();
  }

  // Fallback to text if not JSON
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: 'Invalid response format', raw: text };
  }
}

/**
 * Search vehicle by license number in GOV IL database
 * @param {string} carNumber - Israeli vehicle license number
 * @returns {Promise<Object>} Raw GOV API response
 */
async function searchVehicle(carNumber) {
  if (!govConfig.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'GOV API is disabled', {
      service: 'gov',
      reason: 'GOV_API_ENABLED=false',
    });
  }

  try {
    // Sanitize input: digits-only string → number for the filter
    const sanitizedNumber = Number(String(carNumber).replace(/\D/g, ''));
    
    // Build query with filters
    const filters = JSON.stringify({
      mispar_rechev: sanitizedNumber,
    });

    // Get resource IDs from environment
    const activeResourceId = process.env.GOV_RESOURCE_ID_ACTIVE || govConfig.resourceId;
    const inactiveResourceId = process.env.GOV_RESOURCE_ID_INACTIVE_WITH_DATA;

    // Try active resource first
    const activeQueryParams = new URLSearchParams({
      resource_id: activeResourceId,
      filters: filters,
      limit: 1,
    });

    const activeUrl = `?${activeQueryParams.toString()}`;

    logger.debug(
      {
        carNumber,
        resourceId: activeResourceId,
        datasetUsed: 'active',
      },
      'gov-client:search:start'
    );

    // Make API request to active resource
    const activeResponse = await httpClient.get(activeUrl);
    const activeData = await parseResponse(activeResponse);

    // If active has records, return it
    if (activeData.result?.records?.length > 0) {
      logger.info(
        {
          status: activeResponse.status,
          carNumber,
          hasData: Boolean(activeData.result?.records?.length),
          datasetUsed: 'active',
        },
        'gov-client:search:success'
      );
      return activeData;
    }

    // If no records in active and inactive resource is configured, try inactive
    if (inactiveResourceId) {
      const inactiveQueryParams = new URLSearchParams({
        resource_id: inactiveResourceId,
        filters: filters,
        limit: 1,
      });

      const inactiveUrl = `?${inactiveQueryParams.toString()}`;

      logger.debug(
        {
          carNumber,
          resourceId: inactiveResourceId,
          datasetUsed: 'inactive_with_data',
        },
        'gov-client:search:fallback'
      );

      const inactiveResponse = await httpClient.get(inactiveUrl);
      const inactiveData = await parseResponse(inactiveResponse);

      // Return inactive data if it has records, otherwise return active (empty)
      if (inactiveData.result?.records?.length > 0) {
        logger.info(
          {
            status: inactiveResponse.status,
            carNumber,
            hasData: Boolean(inactiveData.result?.records?.length),
            datasetUsed: 'inactive_with_data',
          },
          'gov-client:search:success'
        );
        return inactiveData;
      }
    }

    // Return active response (empty) if both are empty or inactive not configured
    logger.info(
      {
        status: activeResponse.status,
        carNumber,
        hasData: false,
        datasetUsed: 'active',
      },
      'gov-client:search:success'
    );

    return activeData;
  } catch (error) {
    logger.error(
      {
        error: error.message,
        code: error.code,
        carNumber,
      },
      'gov-client:search:error'
    );

    // Map different error types to AppError
    if (error.code === 'CIRCUIT_BREAKER_OPEN') {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'GOV API circuit breaker is open', {
        service: 'gov',
        reason: 'circuit_breaker_open',
      });
    }

    if (error.message.includes('timeout')) {
      throw new AppError('UPSTREAM_ERROR', 503, 'GOV API request timeout', {
        service: 'gov',
        reason: 'timeout',
      });
    }

    if (error.status >= 400 && error.status < 500) {
      throw new AppError('BAD_REQUEST', 400, 'Invalid request to GOV API', {
        service: 'gov',
        status: error.status,
        reason: 'client_error',
      });
    }

    if (error.status >= 500) {
      throw new AppError('UPSTREAM_ERROR', 500, 'GOV API server error', {
        service: 'gov',
        status: error.status,
        reason: 'server_error',
      });
    }

    // Generic network/unknown errors
    throw new AppError('UPSTREAM_ERROR', 503, 'GOV API request failed', {
      service: 'gov',
      reason: 'network_error',
      message: error.message,
    });
  }
}

export { searchVehicle };
