/**
 * MongoDB Configuration - Connection management for marketplace search logs
 * 
 * Responsibilities:
 * - Provide singleton MongoClient instance (lazy initialization)
 * - Connect to MongoDB Atlas cluster using connection string from env
 * - Expose getDb() for accessing the database instance
 * - Handle connection errors gracefully with clear error messages
 * - Only connect when LOGS_ENABLED=true
 * 
 * Architecture: Config (database connection management)
 * Dependencies: mongodb driver, config/env, utils/logger
 * Used by: MongoMarketplaceLogService
 * 
 * Connection Strategy:
 * - Lazy initialization: Connection is established on first getDb() call
 * - Connection reuse: Single MongoClient instance reused across all requests
 * - No per-request connections: Avoids connection pool exhaustion
 * 
 * @module config/mongo
 */

import { MongoClient } from 'mongodb';
import { logger } from '../utils/logger.js';
import { config } from './env.js';

// Singleton client instance
let client = null;
let db = null;
let connectionPromise = null;

/**
 * Connect to MongoDB Atlas cluster (lazy initialization)
 * Creates a single MongoClient and caches it for reuse
 * 
 * @returns {Promise<MongoClient>} Connected MongoDB client
 * @throws {Error} If MONGODB_URI is missing or connection fails
 * @private
 */
async function connectMongo() {
  // Return existing client if already connected
  if (client) {
    return client;
  }

  // If connection is in progress, wait for it
  if (connectionPromise) {
    return connectionPromise;
  }

  // Start new connection
  connectionPromise = (async () => {
    try {
      const mongoUri = config.mongo.uri;
      
      if (!mongoUri) {
        throw new Error('MONGODB_URI environment variable is required but not set');
      }

      logger.info({}, 'mongo:connecting');

      // Create MongoClient with recommended options
      client = new MongoClient(mongoUri, {
        maxPoolSize: 10,
        minPoolSize: 2,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      });

      // Connect to MongoDB
      await client.connect();

      // Verify connection
      await client.db('admin').command({ ping: 1 });

      logger.info(
        {
          dbName: config.mongo.dbName,
          poolSize: 10,
        },
        'mongo:connected'
      );

      return client;
    } catch (error) {
      // Reset state on connection failure
      client = null;
      connectionPromise = null;

      logger.error(
        {
          error: error.message,
          code: error.code,
        },
        'mongo:connection-failed'
      );

      throw new Error(`MongoDB connection failed: ${error.message}`);
    }
  })();

  return connectionPromise;
}

/**
 * Get MongoDB database instance
 * Establishes connection on first call (lazy initialization)
 * 
 * @returns {Promise<Db>} MongoDB database instance
 * @throws {Error} If LOGS_ENABLED is false or connection fails
 * 
 * @example
 * const db = await getDb();
 * const collection = db.collection('marketplace_search_logs');
 * await collection.insertOne(document);
 */
export async function getDb() {
  // Check if logging is enabled
  if (!config.logs?.enabled) {
    throw new Error('MongoDB logging is disabled (LOGS_ENABLED=false)');
  }

  // Return cached database instance if available
  if (db) {
    return db;
  }

  // Establish connection and cache database instance
  const connectedClient = await connectMongo();
  db = connectedClient.db(config.mongo.dbName);

  return db;
}

/**
 * Close MongoDB connection
 * Should be called on application shutdown
 * 
 * @returns {Promise<void>}
 */
export async function closeMongo() {
  if (client) {
    try {
      await client.close();
      logger.info({}, 'mongo:connection-closed');
    } catch (error) {
      logger.error(
        {
          error: error.message,
        },
        'mongo:close-error'
      );
    } finally {
      client = null;
      db = null;
      connectionPromise = null;
    }
  }
}

/**
 * Health check for MongoDB connectivity
 * Tests database ping operation
 * 
 * @returns {Promise<Object>} Health status { available: boolean, error?: string }
 */
export async function checkMongoHealth() {
  if (!config.logs?.enabled) {
    return { available: false, error: 'Logging disabled (LOGS_ENABLED=false)' };
  }

  if (!config.mongo.uri) {
    return { available: false, error: 'MongoDB URI not configured' };
  }

  try {
    const database = await getDb();
    await database.command({ ping: 1 });
    
    return { available: true };
  } catch (error) {
    return { 
      available: false, 
      error: error.message,
      code: error.code,
    };
  }
}










