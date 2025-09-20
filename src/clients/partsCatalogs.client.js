/**
 * Parts-Catalogs.com HTTP client
 * 
 * Responsibilities:
 * - Raw HTTP requests to Parts-Catalogs.com API
 * - Handle timeouts, basic error handling
 * - Return raw API responses
 * - No business logic or data transformation
 * 
 * Layer: Clients (HTTP transport)
 * Next Layer: Services
 * 
 * @module clients/partsCatalogs.client
 */

const https = require('https');
const { URL } = require('url');
const { logger } = require('../utils/logger');
const partsCatalogsConfig = require('../config/partsCatalogs.config');

/**
 * Make HTTP request to Parts-Catalogs.com API
 * @param {Object} options - Request options
 * @param {string} options.path - API endpoint path
 * @param {string} [options.method='GET'] - HTTP method
 * @param {Object} [options.params={}] - Query parameters
 * @param {Object} [options.headers={}] - Additional headers
 * @param {string} [options.correlationId] - Request correlation ID for logging
 * @returns {Promise<Object>} Raw API response
 * @throws {Error} On network or HTTP errors
 */
async function makeRequest(options) {
  const { path, method = 'GET', params = {}, headers = {}, correlationId } = options;
  const startTime = Date.now();

  return new Promise((resolve, reject) => {
    try {
      // Build URL with query parameters
      const url = new URL(path, partsCatalogsConfig.baseURL);
      Object.entries(params).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          url.searchParams.append(key, String(value));
        }
      });

      // Prepare headers
      const requestHeaders = {
        'User-Agent': 'auto-parts-backend/1.0',
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        ...headers
      };

      // Add API key if configured
      if (partsCatalogsConfig.apiKey) {
        requestHeaders['Authorization'] = `Bearer ${partsCatalogsConfig.apiKey}`;
      }

      logger.debug({
        method,
        url: url.toString(),
        correlationId,
        hasApiKey: Boolean(partsCatalogsConfig.apiKey)
      }, 'parts-catalogs-client:request-start');

      // Setup request with timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        controller.abort();
      }, partsCatalogsConfig.timeoutMs);

      const req = https.request(url, {
        method,
        headers: requestHeaders,
        signal: controller.signal
      }, (res) => {
        clearTimeout(timeoutId);
        
        let data = '';
        res.on('data', chunk => {
          data += chunk;
        });
        
        res.on('end', () => {
          const latency = Date.now() - startTime;
          
          try {
            // Try to parse JSON response
            let responseData;
            try {
              responseData = data ? JSON.parse(data) : {};
            } catch (parseError) {
              // If not JSON, return raw text
              responseData = { rawText: data };
            }

            logger.debug({
              status: res.statusCode,
              latency,
              correlationId,
              dataLength: data.length
            }, 'parts-catalogs-client:response-received');

            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({
                status: res.statusCode,
                headers: res.headers,
                data: responseData,
                latency
              });
            } else {
              const error = new Error(`Parts-Catalogs API error: ${res.statusCode}`);
              error.status = res.statusCode;
              error.response = responseData;
              error.latency = latency;
              reject(error);
            }
          } catch (error) {
            logger.error({
              error: error.message,
              correlationId,
              latency
            }, 'parts-catalogs-client:response-parse-error');
            reject(error);
          }
        });
      });

      req.on('error', (error) => {
        clearTimeout(timeoutId);
        const latency = Date.now() - startTime;
        
        logger.error({
          error: error.message,
          correlationId,
          latency
        }, 'parts-catalogs-client:request-error');
        
        reject(error);
      });

      req.on('timeout', () => {
        clearTimeout(timeoutId);
        const latency = Date.now() - startTime;
        
        const timeoutError = new Error(`Parts-Catalogs API timeout after ${partsCatalogsConfig.timeoutMs}ms`);
        timeoutError.name = 'TimeoutError';
        timeoutError.latency = latency;
        
        logger.error({
          error: timeoutError.message,
          correlationId,
          latency,
          timeoutMs: partsCatalogsConfig.timeoutMs
        }, 'parts-catalogs-client:request-timeout');
        
        reject(timeoutError);
      });

      // For POST/PUT requests, write body if provided
      if (options.body) {
        req.write(JSON.stringify(options.body));
      }
      
      req.end();

    } catch (error) {
      const latency = Date.now() - startTime;
      logger.error({
        error: error.message,
        correlationId,
        latency
      }, 'parts-catalogs-client:request-setup-error');
      reject(error);
    }
  });
}

/**
 * Search parts by VIN
 * @param {string} vin - Vehicle identification number
 * @param {Object} [options={}] - Additional options
 * @param {string} [options.correlationId] - Request correlation ID
 * @returns {Promise<Object>} Raw API response
 */
async function searchByVin(vin, options = {}) {
  if (!vin || typeof vin !== 'string') {
    throw new Error('VIN is required and must be a string');
  }

  // Mask VIN for logging (show first 3 and last 3 characters)
  const maskedVin = vin.length > 6 ? `${vin.substring(0, 3)}***${vin.substring(vin.length - 3)}` : '***';
  
  logger.debug({
    vin: maskedVin,
    correlationId: options.correlationId
  }, 'parts-catalogs-client:search-by-vin-start');

  return makeRequest({
    path: '/api/search/vin', // This might need to be adjusted based on actual API
    method: 'GET',
    params: { vin },
    correlationId: options.correlationId
  });
}

module.exports = {
  makeRequest,
  searchByVin
};
