/**
 * Cache Utilities - Short-lived cache for OpenAI responses with VIN-aware keys
 *
 * Responsibilities:
 * - Provide short-TTL cache for Stage 1 (OEM) and Stage 2 (vetting) responses
 * - Generate privacy-compliant cache keys using VIN hashes
 * - Include prompt/schema versions for automatic invalidation
 * - Support multiple cache backends (in-memory, Redis, etc.)
 * - Handle cache expiration and memory management
 *
 * Architecture: Utils (stateless helpers)
 * Dependencies: crypto (for hashing), cache backend adapters
 * Used by: OpenAIManager (response caching)
 *
 * Cache Strategy:
 * - Stage 1: TTL 5-15m, keys include vehicle+vinHash+userQuery+versions
 * - Stage 2: TTL 2-5m, keys include vehicle+vinHash+searchClean+providerSet+versions
 * - Version bumps automatically invalidate cached entries
 * - Memory limits with LRU eviction for in-memory cache
 *
 * @module utils/cache
 */

const crypto = require('crypto');

/**
 * In-memory cache with TTL support
 * Simple Map-based cache with expiration and LRU-like eviction
 */
class MemoryCache {
  constructor(options = {}) {
    this.maxSize = options.maxSize || 500;
    this.defaultTtl = options.defaultTtl || 5 * 60 * 1000; // 5 minutes
    this.cache = new Map();
    this.stats = { hits: 0, misses: 0 };
  }

  async get(key) {
    const item = this.cache.get(key);
    if (!item) {
      this.stats.misses++;
      return null;
    }

    // Check expiration
    if (Date.now() > item.expires) {
      this.cache.delete(key);
      this.stats.misses++;
      return null;
    }

    // Update access time for LRU
    item.accessed = Date.now();
    this.stats.hits++;
    return item.value;
  }

  async set(key, value, ttl = this.defaultTtl) {
    // Evict old entries if at capacity
    if (this.cache.size >= this.maxSize) {
      this._evictOldest();
    }

    this.cache.set(key, {
      value,
      expires: Date.now() + ttl,
      accessed: Date.now()
    });
  }

  async has(key) {
    const item = this.cache.get(key);
    if (!item || Date.now() > item.expires) {
      return false;
    }
    return true;
  }

  async del(key) {
    return this.cache.delete(key);
  }

  async clear() {
    this.cache.clear();
    this.stats = { hits: 0, misses: 0 };
  }

  get size() {
    return this.cache.size;
  }

  _evictOldest() {
    let oldestKey = null;
    let oldestTime = Date.now();
    
    for (const [key, item] of this.cache) {
      if (item.accessed < oldestTime) {
        oldestTime = item.accessed;
        oldestKey = key;
      }
    }
    
    if (oldestKey) {
      this.cache.delete(oldestKey);
    }
  }
}

/**
 * Get cache instance with appropriate configuration
 * Currently supports in-memory backend with TTL and size limits
 * 
 * @param {Object} [options] - Cache configuration options
 * @param {string} [options.backend='memory'] - Cache backend type (only 'memory' for now)
 * @param {number} [options.maxSize=500] - Maximum cache entries
 * @param {number} [options.defaultTtl=300000] - Default TTL in milliseconds (5 minutes)
 * @returns {Object} Configured cache instance with get/set/delete methods
 * 
 * Cache Interface:
 * - get(key): Promise<value|null>
 * - set(key, value, ttl?): Promise<void>
 * - has(key): Promise<boolean>
 * - del(key): Promise<boolean>
 * - clear(): Promise<void>
 * - size: number (getter)
 */
function getCache(options = {}) {
  const { backend = 'memory', maxSize = 500, defaultTtl = 5 * 60 * 1000 } = options;
  
  if (backend !== 'memory') {
    throw new Error(`Cache backend '${backend}' not implemented yet`);
  }

  return new MemoryCache({ maxSize, defaultTtl });
}

/**
 * Generate cache key for OpenAI responses
 * Supports both Stage 1 (OEM) and Stage 2 (vetting) caching
 * 
 * @param {Object} payload - Cache key payload
 * @param {Object} payload.vehicle - Vehicle context (make, model, year, engine?)
 * @param {string} [payload.vinHash] - Hashed VIN for privacy-compliant caching  
 * @param {string} [payload.userQuery] - User search query (Stage 1)
 * @param {string} [payload.searchClean] - Clean search phrase (Stage 2)
 * @param {string[]} [payload.providerSet] - Provider list for vetting (Stage 2)
 * @param {string} payload.promptVer - Prompt version (e.g., 'oem-v1.2')
 * @param {string} payload.schemaVer - Schema version (e.g., 'schema-v1.0')
 * @returns {string} Generated cache key
 * 
 * Key Format: {stage}:{vehicle-norm}:{vin-hash}:{query-norm}:{versions}
 */
function makeCacheKey(payload) {
  const { 
    vehicle, 
    vinHash, 
    userQuery, 
    searchClean, 
    providerSet, 
    promptVer = 'v1', 
    schemaVer = 'v1' 
  } = payload;
  
  if (!vehicle) {
    throw new Error('Vehicle context required for cache key');
  }

  // Normalize vehicle data
  const vehicleNorm = [
    vehicle.make || 'unknown',
    vehicle.model || 'unknown', 
    vehicle.year || 'unknown'
  ]
    .map(s => String(s).toLowerCase().trim().replace(/\s+/g, '-'))
    .join('_');

  // Determine stage and query component
  let stage, queryComponent;
  if (userQuery) {
    // Stage 1: OEM Resolution
    stage = 'oem';
    queryComponent = String(userQuery)
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .substring(0, 20); // Truncate for key length
  } else if (searchClean) {
    // Stage 2: Vetting
    stage = 'vet';
    const providers = Array.isArray(providerSet) ? providerSet.sort().join(',') : 'all';
    queryComponent = `${String(searchClean).toLowerCase().replace(/\s+/g, '-').substring(0, 15)}_${providers}`;
  } else {
    throw new Error('Either userQuery or searchClean required for cache key');
  }

  // Build final cache key
  const parts = [
    stage,
    vehicleNorm,
    vinHash || 'no-vin',
    queryComponent,
    `${promptVer}_${schemaVer}`
  ];

  return parts.join(':');
}

/**
 * Generate cache key for Stage 2 (Listings Vetting) responses
 * Includes vehicle context, VIN hash, search phrase, providers, and versions
 * 
 * @param {Object} payload - Stage 2 cache key payload
 * @param {Object} payload.vehicle - Vehicle context with VIN hash
 * @param {string} [payload.vinHash] - Hashed VIN for cache key
 * @param {string} payload.searchClean - Clean search phrase from Stage 1
 * @param {string[]} payload.providers - Provider list (amazon, ebay, temu)
 * @param {string[]} [payload.oemNumbers] - Target OEM numbers for matching
 * @param {Object} payload.versions - Version information
 * @param {string} payload.versions.prompt - Vetting prompt version
 * @param {string} payload.versions.schema - Vetting schema version
 * @returns {string} Generated cache key for Stage 2
 * 
 * Key Format: vet:v1:{vehicle-hash}:{vin-hash?}:{search-hash}:{providers}:{oems?}:{versions}
 * 
 * TODO: Implement Stage 2 cache key generation with provider and OEM support
 */
function makeVettingCacheKey(payload) {
  const { vehicle, vinHash, searchClean, providers, oemNumbers, versions } = payload;
  
  // TODO: Implement Stage 2 cache key generation:
  // 1. Create stable vehicle hash (consistent with Stage 1)
  // 2. Include VIN hash if available
  // 3. Hash search clean phrase
  // 4. Sort and include provider list (amazon,ebay,temu)
  // 5. Include OEM numbers if specified (affects vetting strategy)
  // 6. Append prompt and schema versions
  // 7. Generate collision-resistant key under 250 characters
  
  const vehicleKey = `${vehicle.make}-${vehicle.model}-${vehicle.year}`.toLowerCase();
  const providerKey = providers.sort().join(',');
  return `vet:TODO:${vehicleKey}:${vinHash || 'no-vin'}:${searchClean.slice(0, 10)}:${providerKey}:${versions.prompt}:${versions.schema}`;
}

/**
 * Hash VIN for privacy-compliant cache keys and logging
 * Provides consistent hashing with truncation for readability
 * 
 * @param {string} vin - Raw VIN to hash (never stored)
 * @returns {string} Truncated hash for cache keys (8 characters)
 * 
 * Privacy Requirements:
 * - Never store raw VIN in cache keys or logs
 * - Use consistent hash algorithm (SHA-256)
 * - Truncate to 8 characters for readability
 * - Salt with application-specific prefix
 * 
 * TODO: Implement VIN hashing with privacy compliance
 */
function hashVin(vin) {
  if (!vin || typeof vin !== 'string') {
    return null;
  }
  
  // TODO: Implement secure VIN hashing:
  // 1. Normalize VIN (uppercase, alphanumeric only)
  // 2. Apply SHA-256 with application-specific salt
  // 3. Truncate to 8 characters for cache key usage
  // 4. Ensure consistent hashing for same VIN
  // 5. Document hashing algorithm for compliance
  
  const normalized = vin.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hash = crypto.createHash('sha256')
    .update(`vin-salt-${normalized}`)
    .digest('hex');
  
  return hash.substring(0, 8); // 8 characters for readability
}

/**
 * Generate cache key component from object
 * Creates stable hash from object properties for cache key inclusion
 * 
 * @param {Object} obj - Object to hash for cache key
 * @param {string[]} [includeKeys] - Specific keys to include in hash
 * @returns {string} Stable hash string for cache key component
 * 
 * TODO: Implement stable object hashing for cache keys
 */
function hashObject(obj, includeKeys = null) {
  if (!obj || typeof obj !== 'object') {
    return 'null';
  }
  
  // TODO: Implement stable object hashing:
  // 1. Sort object keys for consistent ordering
  // 2. Filter to includeKeys if specified
  // 3. Create JSON representation
  // 4. Apply SHA-256 hash
  // 5. Truncate to appropriate length (6-8 characters)
  
  const keys = includeKeys || Object.keys(obj).sort();
  const filtered = keys.reduce((acc, key) => {
    if (obj[key] !== undefined) {
      acc[key] = obj[key];
    }
    return acc;
  }, {});
  
  const jsonString = JSON.stringify(filtered);
  return crypto.createHash('sha256')
    .update(jsonString)
    .digest('hex')
    .substring(0, 6);
}

/**
 * Invalidate cache entries by version bump
 * Used when prompt or schema versions change
 * 
 * @param {Object} cache - Cache instance to invalidate
 * @param {Object} versions - Version information for invalidation
 * @param {string} [versions.prompt] - New prompt version
 * @param {string} [versions.schema] - New schema version
 * @returns {Promise<number>} Number of invalidated cache entries
 * 
 * TODO: Implement version-based cache invalidation
 */
async function invalidateByVersion(cache, versions) {
  // TODO: Implement version-based invalidation:
  // 1. Scan cache keys for version patterns
  // 2. Compare with provided new versions
  // 3. Delete outdated entries
  // 4. Return count of invalidated entries
  // 5. Log invalidation activity for monitoring
  
  return 0; // Placeholder - no invalidation yet
}

module.exports = {
  getCache,
  makeCacheKey,
  makeVettingCacheKey,
  hashVin,
  hashObject,
  invalidateByVersion
};
