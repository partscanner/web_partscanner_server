/**
 * Shared HTTP client wrapper with timeout/retry defaults. Marketplace services will use this.
 *
 * Exposes BOTH axios-like and fetch-like response contracts:
 * - axios-like: { status, statusText, headers<Object>, data, url }
 * - fetch-like: ok, json(), text(), headers.get(), clone()
 *
 * Layer: Utils (stateless, deterministic helpers)
 * Used by: Services (AmazonService, EbayService, TemuService, GOV)
 */

import { logger } from './logger.js';

/**
 * Create HTTP client with default configuration
 * @param {Object} [options]
 * @param {number} [options.timeoutMs=10000]
 * @param {Object} [options.headers]
 * @param {string} [options.baseURL]
 */
function createHttpClient(options = {}) {
  const { timeoutMs = 10000, headers = {}, baseURL = '' } = options;

  const defaultHeaders = {
    'User-Agent': 'Mozilla/5.0 (compatible; AutoBackend/1.0)',
    'Accept': 'application/json',
    ...headers
  };

  /** Normalize Fetch Headers into a lowercase-keyed plain object */
  function normalizeHeaders(fetchHeaders) {
    const obj = {};
    try {
      for (const [k, v] of fetchHeaders.entries()) {
        obj[String(k).toLowerCase()] = v;
      }
    } catch {
      // no-op
    }
    return obj;
  }

  /**
   * Build a headers shim that supports both object access and headers.get()
   */
  function buildHeadersShim(headersObj) {
    return new Proxy(headersObj, {
      get(target, prop, receiver) {
        if (prop === 'get') {
          return (name) => target[String(name).toLowerCase()];
        }
        return Reflect.get(target, prop, receiver);
      }
    });
  }

  /**
   * Make HTTP request with timeout
   * @param {string} method
   * @param {string} url
   * @param {Object} [config]
   * @param {Object} [config.headers]
   * @param {any}    [config.body]
   * @param {string} [config.responseType] - 'json' | 'text' (default 'json')
   */
  async function request(method, url, config = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const fullUrl = baseURL ? `${baseURL}${url}` : url;
      const requestHeaders = { ...defaultHeaders, ...config.headers };

      // Only pass fetch-understood fields; avoid leaking custom flags like responseType
      const fetchInit = {
        method,
        headers: requestHeaders,
        body: config.body,
        signal: controller.signal
      };

      const resp = await fetch(fullUrl, fetchInit);
      clearTimeout(timeoutId);

      const wantsText = config.responseType === 'text';

      // Read body once, then serve from cache via json()/text()
      let cachedData;
      let cachedText;
      let cachedJson;
      let jsonParsed = false;
      let textRead = false;

      async function readText() {
        if (!textRead) {
          cachedText = await resp.text();
          textRead = true;
        }
        return cachedText;
      }

      async function readJson() {
        if (!jsonParsed) {
          try {
            // if we already read text, parse it; else parse stream directly
            if (textRead) {
              cachedJson = JSON.parse(cachedText);
            } else {
              cachedJson = await resp.json();
              // also cache text form to keep text() consistent later
              cachedText = typeof cachedJson === 'string' ? cachedJson : JSON.stringify(cachedJson);
              textRead = true;
            }
            jsonParsed = true;
          } catch {
            // fallback: ensure text exists, then try parse again, else return null
            const t = await readText();
            try {
              cachedJson = JSON.parse(t);
              jsonParsed = true;
            } catch {
              cachedJson = null;
              jsonParsed = true;
            }
          }
        }
        return cachedJson;
      }

      // Pre-populate axios-like "data"
      if (wantsText) {
        cachedData = await readText();
      } else {
        // Try JSON first; if fails, fallback to text transparently
        try {
          cachedData = await readJson();
          if (cachedData === null) {
            cachedData = await readText();
          }
        } catch {
          cachedData = await readText();
        }
      }

      const headersObj = normalizeHeaders(resp.headers);
      const headersShim = buildHeadersShim(headersObj);

      const responseShim = {
        // axios-like
        status: resp.status,
        statusText: resp.statusText,
        headers: headersShim, // object + headers.get()
        data: cachedData,
        url: fullUrl,

        // fetch-like
        ok: resp.ok,
        // json/text return cached data; never re-read stream
        async json() {
          const j = await readJson();
          if (j === null) {
            throw new Error('Response body is not valid JSON');
          }
          return j;
        },
        async text() {
          return readText();
        },
        // clone returns a lightweight copy sharing the same cache
        clone() {
          // We just return another shim with same cached readers/values
          return {
            ...this,
            json: this.json,
            text: this.text
          };
        },

        // raw fetch Response if some caller really needs it
        _raw: resp
      };

      return responseShim;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error && error.name === 'AbortError') {
        throw new Error(`Request timeout after ${timeoutMs}ms`);
      }
      throw error;
    }
  }

  return {
    get: (url, config) => request('GET', url, config),
    post: (url, config) => request('POST', url, config),
    put: (url, config) => request('PUT', url, config),
    delete: (url, config) => request('DELETE', url, config)
  };
}

/**
 * Wrap HTTP client with retry logic
 */
function withRetries(client, policy = {}) {
  const { retries = 2, baseDelayMs = 200, factor = 2 } = policy;

  function shouldRetry(method, errorOrResponse) {
    // Only retry idempotent methods
    if (!['GET', 'PUT', 'DELETE'].includes(method.toUpperCase())) return false;

    // network errors
    if (errorOrResponse instanceof Error) return true;

    // 5xx or 429
    if (errorOrResponse && typeof errorOrResponse.status === 'number') {
      const s = errorOrResponse.status;
      if (s >= 500 || s === 429) return true;
    }
    return false;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function wrap(method, fn) {
    return async (url, config = {}) => {
      let last;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const resp = await fn(url, config);
          if (!shouldRetry(method, resp)) return resp;
          if (attempt === retries) return resp;
          last = resp;
        } catch (err) {
          last = err;
          if (!shouldRetry(method, err) || attempt === retries) throw err;
        }
        const delay = baseDelayMs * Math.pow(factor, attempt);
        const jitter = Math.random() * 0.1 * delay;
        await sleep(delay + jitter);
        logger.debug(
          {
            method,
            url: typeof url === 'string' ? url.split('?')[0] : url,
            attempt: attempt + 1,
            delayMs: Math.round(delay + jitter)
          },
          'http:retry'
        );
      }
      throw last;
    };
  }

  return {
    get: wrap('GET', client.get),
    post: wrap('POST', client.post),
    put: wrap('PUT', client.put),
    delete: wrap('DELETE', client.delete)
  };
}

/**
 * Add request/response logging to HTTP client
 */
function withLogging(client, options = {}) {
  const { logHeaders = false, redactHeaders = ['x-rapidapi-key', 'authorization', 'x-api-key'] } = options;

  function redactHeadersForLog(headers = {}) {
    if (!logHeaders) return {};
    const safe = {};
    for (const [k, v] of Object.entries(headers)) {
      if (redactHeaders.some((pat) => k.toLowerCase().includes(pat.toLowerCase()))) {
        safe[k] = '[REDACTED]';
      } else {
        safe[k] = v;
      }
    }
    return safe;
  }

  function wrap(method, fn) {
    return async (url, config = {}) => {
      const start = Date.now();
      const urlPath = typeof url === 'string' ? url.split('?')[0] : url;
      try {
        logger.debug({ method, url: urlPath, headers: redactHeadersForLog(config.headers) }, 'http:request');
        const resp = await fn(url, config);
        const latencyMs = Date.now() - start;
        logger.info(
          { method, url: urlPath, status: typeof resp.status === 'number' ? resp.status : 'n/a', latencyMs },
          'http:response'
        );
        return resp;
      } catch (error) {
        const latencyMs = Date.now() - start;
        logger.error({ method, url: urlPath, error: error?.message || String(error), latencyMs }, 'http:error');
        throw error;
      }
    };
  }

  return {
    get: wrap('GET', client.get),
    post: wrap('POST', client.post),
    put: wrap('PUT', client.put),
    delete: wrap('DELETE', client.delete)
  };
}

export {
  createHttpClient,
  withRetries,
  withLogging
};


// /**
//  * Shared HTTP client wrapper with timeout/retry defaults. Marketplace services will use this.
//  * 
//  * Responsibilities:
//  * - Provide consistent HTTP client for all marketplace services
//  * - Handle timeouts, retries with exponential backoff
//  * - Support different retry policies per request type
//  * - Log requests/responses with proper redaction
//  * - Reusable across Amazon, eBay, Temu services
//  * 
//  * Layer: Utils (stateless, deterministic helpers)
//  * Used by: Services (AmazonService, EbayService, TemuService)
//  * 
//  * @module utils/http
//  */

// const { logger } = require('./logger');

// /**
//  * Create HTTP client with default configuration
//  * @param {Object} [options] - Client options
//  * @param {number} [options.timeoutMs=10000] - Request timeout in milliseconds
//  * @param {Object} [options.headers] - Default headers
//  * @param {string} [options.baseURL] - Base URL for requests
//  * @returns {Object} Configured HTTP client
//  */
// function createHttpClient(options = {}) {
//   const { timeoutMs = 10000, headers = {}, baseURL = '' } = options;
  
//   const defaultHeaders = {
//     'User-Agent': 'auto-backend/1.0',
//     'Accept': 'application/json',
//     ...headers
//   };

//   /**
//    * Make HTTP request with timeout
//    * @param {string} method - HTTP method
//    * @param {string} url - Request URL
//    * @param {Object} [config] - Request configuration
//    * @returns {Promise<Response>}
//    */
//   async function request(method, url, config = {}) {
//     const controller = new AbortController();
//     const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    
//     try {
//       const fullUrl = baseURL ? `${baseURL}${url}` : url;
//       const requestHeaders = { ...defaultHeaders, ...config.headers };
      
//       const response = await fetch(fullUrl, {
//         method,
//         headers: requestHeaders,
//         body: config.body,
//         signal: controller.signal,
//         ...config
//       });
      
//       clearTimeout(timeoutId);
//       return response;
//     } catch (error) {
//       clearTimeout(timeoutId);
//       if (error.name === 'AbortError') {
//         throw new Error(`Request timeout after ${timeoutMs}ms`);
//       }
//       throw error;
//     }
//   }

//   return {
//     get: (url, config) => request('GET', url, config),
//     post: (url, config) => request('POST', url, config),
//     put: (url, config) => request('PUT', url, config),
//     delete: (url, config) => request('DELETE', url, config)
//   };
// }

// /**
//  * Wrap HTTP client with retry logic
//  * @param {Object} client - HTTP client to wrap
//  * @param {Object} [policy] - Retry policy configuration
//  * @param {number} [policy.retries=2] - Maximum retry attempts
//  * @param {number} [policy.baseDelayMs=200] - Base delay between retries
//  * @param {number} [policy.factor=2] - Backoff multiplier
//  * @returns {Object} HTTP client with retry capability
//  */
// function withRetries(client, policy = {}) {
//   const { retries = 2, baseDelayMs = 200, factor = 2 } = policy;
  
//   /**
//    * Check if request should be retried
//    * @param {string} method - HTTP method
//    * @param {Response|Error} error - Response or error from request
//    * @returns {boolean}
//    */
//   function shouldRetry(method, error) {
//     // Only retry idempotent methods
//     if (!['GET', 'PUT', 'DELETE'].includes(method.toUpperCase())) {
//       return false;
//     }
    
//     // Retry on network errors
//     if (error instanceof Error) {
//       return true;
//     }
    
//     // Retry on 5xx server errors and 429 rate limiting
//     if (error.status >= 500 || error.status === 429) {
//       return true;
//     }
    
//     return false;
//   }
  
//   /**
//    * Sleep for specified milliseconds
//    * @param {number} ms - Milliseconds to sleep
//    * @returns {Promise}
//    */
//   function sleep(ms) {
//     return new Promise(resolve => setTimeout(resolve, ms));
//   }
  
//   /**
//    * Wrap client method with retry logic
//    * @param {string} method - HTTP method name
//    * @param {Function} clientMethod - Original client method
//    * @returns {Function} Wrapped method with retry
//    */
//   function wrapWithRetry(method, clientMethod) {
//     return async (url, config = {}) => {
//       let lastError;
      
//       for (let attempt = 0; attempt <= retries; attempt++) {
//         try {
//           const response = await clientMethod(url, config);
          
//           // Check if response indicates failure that should be retried
//           if (!shouldRetry(method, response)) {
//             return response;
//           }
          
//           // If this is the last attempt, return the response even if it failed
//           if (attempt === retries) {
//             return response;
//           }
          
//           lastError = response;
//         } catch (error) {
//           lastError = error;
          
//           // If shouldn't retry or last attempt, throw error
//           if (!shouldRetry(method, error) || attempt === retries) {
//             throw error;
//           }
//         }
        
//         // Calculate delay with exponential backoff and jitter
//         const delay = baseDelayMs * Math.pow(factor, attempt);
//         const jitter = Math.random() * 0.1 * delay;
//         const totalDelay = delay + jitter;
        
//         logger.debug({
//           method,
//           url: typeof url === 'string' ? url.split('?')[0] : url,
//           attempt: attempt + 1,
//           delayMs: Math.round(totalDelay)
//         }, 'http:retry');
        
//         await sleep(totalDelay);
//       }
      
//       throw lastError;
//     };
//   }
  
//   return {
//     get: wrapWithRetry('GET', client.get),
//     post: wrapWithRetry('POST', client.post),
//     put: wrapWithRetry('PUT', client.put),
//     delete: wrapWithRetry('DELETE', client.delete)
//   };
// }

// /**
//  * Add request/response logging to HTTP client
//  * @param {Object} client - HTTP client to wrap
//  * @param {Object} [options] - Logging options
//  * @param {boolean} [options.logHeaders=false] - Whether to log headers
//  * @param {string[]} [options.redactHeaders] - Headers to redact
//  * @returns {Object} HTTP client with logging
//  */
// function withLogging(client, options = {}) {
//   const { 
//     logHeaders = false, 
//     redactHeaders = ['x-rapidapi-key', 'authorization', 'x-api-key'] 
//   } = options;
  
//   /**
//    * Redact sensitive headers for logging
//    * @param {Object} headers - Headers object
//    * @returns {Object} Headers with sensitive values redacted
//    */
//   function redactHeadersForLog(headers = {}) {
//     if (!logHeaders) return {};
    
//     const safeHeaders = {};
//     for (const [key, value] of Object.entries(headers)) {
//       if (redactHeaders.some(pattern => key.toLowerCase().includes(pattern.toLowerCase()))) {
//         safeHeaders[key] = '[REDACTED]';
//       } else {
//         safeHeaders[key] = value;
//       }
//     }
//     return safeHeaders;
//   }
  
//   /**
//    * Wrap client method with logging
//    * @param {string} method - HTTP method name
//    * @param {Function} clientMethod - Original client method
//    * @returns {Function} Wrapped method with logging
//    */
//   function wrapWithLogging(method, clientMethod) {
//     return async (url, config = {}) => {
//       const startTime = Date.now();
//       const urlPath = typeof url === 'string' ? url.split('?')[0] : url;
      
//       try {
//         logger.debug({
//           method,
//           url: urlPath,
//           headers: redactHeadersForLog(config.headers)
//         }, 'http:request');
        
//         const response = await clientMethod(url, config);
//         const latencyMs = Date.now() - startTime;
        
//         logger.info({
//           method,
//           url: urlPath,
//           status: response.status,
//           latencyMs
//         }, 'http:response');
        
//         return response;
//       } catch (error) {
//         const latencyMs = Date.now() - startTime;
        
//         logger.error({
//           method,
//           url: urlPath,
//           error: error.message,
//           latencyMs
//         }, 'http:error');
        
//         throw error;
//       }
//     };
//   }
  
//   return {
//     get: wrapWithLogging('GET', client.get),
//     post: wrapWithLogging('POST', client.post),
//     put: wrapWithLogging('PUT', client.put),
//     delete: wrapWithLogging('DELETE', client.delete)
//   };
// }

// module.exports = {
//   createHttpClient,
//   withRetries,
//   withLogging
// };
/**
 * Shared HTTP client wrapper with timeout/retry defaults. Marketplace services will use this.
 * 
 * Responsibilities:
 * - Provide consistent HTTP client for all marketplace services
 * - Handle timeouts, retries with exponential backoff
 * - Support different retry policies per request type
 * - Log requests/responses with proper redaction
 * - Reusable across Amazon, eBay, Temu services
 * 
 * Layer: Utils (stateless, deterministic helpers)
 * Used by: Services (AmazonService, EbayService, TemuService)
 * 
 * @module utils/http
 */

// const { logger } = require('./logger');

// /**
//  * Create HTTP client with default configuration
//  * @param {Object} [options] - Client options
//  * @param {number} [options.timeoutMs=10000] - Request timeout in milliseconds
//  * @param {Object} [options.headers] - Default headers
//  * @param {string} [options.baseURL] - Base URL for requests
//  * @returns {Object} Configured HTTP client
//  */
// function createHttpClient(options = {}) {
//   const { timeoutMs = 10000, headers = {}, baseURL = '' } = options;
  
//   const defaultHeaders = {
//     'User-Agent': 'auto-backend/1.0',
//     'Accept': 'application/json',
//     ...headers
//   };

//   /**
//    * Normalize Fetch headers to a plain lowercase-keyed object.
//    * @param {Headers} fetchHeaders
//    * @returns {Object}
//    */
//   function normalizeHeaders(fetchHeaders) {
//     const obj = {};
//     try {
//       for (const [k, v] of fetchHeaders.entries()) {
//         obj[String(k).toLowerCase()] = v;
//       }
//     } catch {
//       // no-op (defensive)
//     }
//     return obj;
//   }

//   /**
//    * Make HTTP request with timeout
//    * @param {string} method - HTTP method
//    * @param {string} url - Request URL
//    * @param {Object} [config] - Request configuration
//    * @param {Object} [config.headers] - Extra headers
//    * @param {any}    [config.body] - Request body
//    * @param {string} [config.responseType] - 'json' (default) | 'text'
//    * @returns {Promise<{status:number,statusText:string,headers:Object,data:any,url:string,_raw?:Response}>}
//    */
//   async function request(method, url, config = {}) {
//     const controller = new AbortController();
//     const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    
//     try {
//       const fullUrl = baseURL ? `${baseURL}${url}` : url;
//       const requestHeaders = { ...defaultHeaders, ...config.headers };

//       // Solo pasamos campos que Fetch entiende; evitamos leak de flags custom (p.ej. responseType)
//       const fetchInit = {
//         method,
//         headers: requestHeaders,
//         body: config.body,
//         signal: controller.signal
//       };

//       const resp = await fetch(fullUrl, fetchInit);

//       clearTimeout(timeoutId);

//       // Decidir cómo leer el cuerpo
//       const wantsText = (config.responseType === 'text');
//       let data;
//       try {
//         if (wantsText) {
//           data = await resp.text();
//         } else {
//           // Por defecto intentamos JSON; si falla, caemos a text
//           try {
//             data = await resp.json();
//           } catch {
//             data = await resp.text();
//           }
//         }
//       } catch {
//         data = null; // último recurso
//       }

//       const headersObj = normalizeHeaders(resp.headers);

//       // Devolvemos forma "axios-like" (usada por servicios)
//       return {
//         status: resp.status,
//         statusText: resp.statusText,
//         headers: headersObj,
//         data,
//         url: fullUrl,
//         _raw: resp // por si algún servicio necesita acceder a detalles de Fetch
//       };
//     } catch (error) {
//       clearTimeout(timeoutId);
//       if (error && error.name === 'AbortError') {
//         throw new Error(`Request timeout after ${timeoutMs}ms`);
//       }
//       throw error;
//     }
//   }

//   return {
//     get: (url, config) => request('GET', url, config),
//     post: (url, config) => request('POST', url, config),
//     put: (url, config) => request('PUT', url, config),
//     delete: (url, config) => request('DELETE', url, config)
//   };
// }

// /**
//  * Wrap HTTP client with retry logic
//  * @param {Object} client - HTTP client to wrap
//  * @param {Object} [policy] - Retry policy configuration
//  * @param {number} [policy.retries=2] - Maximum retry attempts
//  * @param {number} [policy.baseDelayMs=200] - Base delay between retries
//  * @param {number} [policy.factor=2] - Backoff multiplier
//  * @returns {Object} HTTP client with retry capability
//  */
// function withRetries(client, policy = {}) {
//   const { retries = 2, baseDelayMs = 200, factor = 2 } = policy;
  
//   /**
//    * Check if request should be retried
//    * @param {string} method - HTTP method
//    * @param {Object|Error} errorOrResponse - Axios-like response or Error
//    * @returns {boolean}
//    */
//   function shouldRetry(method, errorOrResponse) {
//     // Only retry idempotent methods
//     if (!['GET', 'PUT', 'DELETE'].includes(method.toUpperCase())) {
//       return false;
//     }
    
//     // Retry on network errors
//     if (errorOrResponse instanceof Error) {
//       return true;
//     }
    
//     // Retry on 5xx server errors and 429 rate limiting
//     if (errorOrResponse && typeof errorOrResponse.status === 'number') {
//       const s = errorOrResponse.status;
//       if (s >= 500 || s === 429) {
//         return true;
//       }
//     }
    
//     return false;
//   }
  
//   /**
//    * Sleep for specified milliseconds
//    * @param {number} ms - Milliseconds to sleep
//    * @returns {Promise}
//    */
//   function sleep(ms) {
//     return new Promise(resolve => setTimeout(resolve, ms));
//   }
  
//   /**
//    * Wrap client method with retry logic
//    * @param {string} method - HTTP method name
//    * @param {Function} clientMethod - Original client method
//    * @returns {Function} Wrapped method with retry
//    */
//   function wrapWithRetry(method, clientMethod) {
//     return async (url, config = {}) => {
//       let lastErrorOrResponse;
      
//       for (let attempt = 0; attempt <= retries; attempt++) {
//         try {
//           const response = await clientMethod(url, config);
          
//           // Check if response indicates failure that should be retried
//           if (!shouldRetry(method, response)) {
//             return response;
//           }
          
//           // If this is the last attempt, return the response even if it failed
//           if (attempt === retries) {
//             return response;
//           }
          
//           lastErrorOrResponse = response;
//         } catch (error) {
//           lastErrorOrResponse = error;
          
//           // If shouldn't retry or last attempt, throw error
//           if (!shouldRetry(method, error) || attempt === retries) {
//             throw error;
//           }
//         }
        
//         // Calculate delay with exponential backoff and jitter
//         const delay = baseDelayMs * Math.pow(factor, attempt);
//         const jitter = Math.random() * 0.1 * delay;
//         const totalDelay = delay + jitter;
        
//         logger.debug({
//           method,
//           url: typeof url === 'string' ? url.split('?')[0] : url,
//           attempt: attempt + 1,
//           delayMs: Math.round(totalDelay)
//         }, 'http:retry');
        
//         await sleep(totalDelay);
//       }
      
//       throw lastErrorOrResponse;
//     };
//   }
  
//   return {
//     get: wrapWithRetry('GET', client.get),
//     post: wrapWithRetry('POST', client.post),
//     put: wrapWithRetry('PUT', client.put),
//     delete: wrapWithRetry('DELETE', client.delete)
//   };
// }

// /**
//  * Add request/response logging to HTTP client
//  * @param {Object} client - HTTP client to wrap
//  * @param {Object} [options] - Logging options
//  * @param {boolean} [options.logHeaders=false] - Whether to log headers
//  * @param {string[]} [options.redactHeaders] - Headers to redact
//  * @returns {Object} HTTP client with logging
//  */
// function withLogging(client, options = {}) {
//   const { 
//     logHeaders = false, 
//     redactHeaders = ['x-rapidapi-key', 'authorization', 'x-api-key'] 
//   } = options;
  
//   /**
//    * Redact sensitive headers for logging
//    * @param {Object} headers - Headers object
//    * @returns {Object} Headers with sensitive values redacted
//    */
//   function redactHeadersForLog(headers = {}) {
//     if (!logHeaders) return {};
    
//     const safeHeaders = {};
//     for (const [key, value] of Object.entries(headers)) {
//       if (redactHeaders.some(pattern => key.toLowerCase().includes(pattern.toLowerCase()))) {
//         safeHeaders[key] = '[REDACTED]';
//       } else {
//         safeHeaders[key] = value;
//       }
//     }
//     return safeHeaders;
//   }
  
//   /**
//    * Wrap client method with logging
//    * @param {string} method - HTTP method name
//    * @param {Function} clientMethod - Original client method
//    * @returns {Function} Wrapped method with logging
//    */
//   function wrapWithLogging(method, clientMethod) {
//     return async (url, config = {}) => {
//       const startTime = Date.now();
//       const urlPath = typeof url === 'string' ? url.split('?')[0] : url;
      
//       try {
//         logger.debug({
//           method,
//           url: urlPath,
//           headers: redactHeadersForLog(config.headers)
//         }, 'http:request');
        
//         const response = await clientMethod(url, config);
//         const latencyMs = Date.now() - startTime;
        
//         logger.info({
//           method,
//           url: urlPath,
//           status: response && typeof response.status === 'number' ? response.status : 'n/a',
//           latencyMs
//         }, 'http:response');
        
//         return response;
//       } catch (error) {
//         const latencyMs = Date.now() - startTime;
        
//         logger.error({
//           method,
//           url: urlPath,
//           error: error && error.message ? error.message : String(error),
//           latencyMs
//         }, 'http:error');
        
//         throw error;
//       }
//     };
//   }
  
//   return {
//     get: wrapWithLogging('GET', client.get),
//     post: wrapWithLogging('POST', client.post),
//     put: wrapWithLogging('PUT', client.put),
//     delete: wrapWithLogging('DELETE', client.delete)
//   };
// }

// module.exports = {
//   createHttpClient,
//   withRetries,
//   withLogging
// };
