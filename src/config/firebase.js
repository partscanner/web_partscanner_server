/**
 * Firebase Admin SDK Initialization
 * 
 * Responsibilities:
 * - Initialize Firebase Admin SDK with service account credentials
 * - Provide Firestore database client for logging
 * - Handle graceful degradation when Firebase is not configured
 * - Support both inline JSON credentials and environment variables
 * 
 * Architecture: Config (Firebase infrastructure)
 * Dependencies: firebase-admin, config/env
 * Used by: FirebaseSearchLogService
 * 
 * @module config/firebase
 */

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './env.js';
import { logger } from '../utils/logger.js';

let db = null;

/**
 * Initialize Firebase Admin SDK if credentials are configured
 * Handles \n replacement in private key for environment variable compatibility
 */
if (config.firebase.enabled) {
  try {
    // Check if already initialized (avoid duplicate initialization)
    const existingApp = getApps()[0];
    
    if (existingApp) {
      // Use existing app
      db = getFirestore(existingApp);
      logger.info(
        { projectId: config.firebase.projectId },
        'firebase:using-existing-app'
      );
    } else {
      // Initialize new app
      const app = initializeApp({
        credential: cert({
          projectId: config.firebase.projectId,
          clientEmail: config.firebase.clientEmail,
          // Handle escaped newlines in private key (common in env variables)
          privateKey: config.firebase.privateKey.replace(/\\n/g, '\n'),
        }),
      });

      db = getFirestore(app);

      logger.info(
        { 
          projectId: config.firebase.projectId,
          clientEmail: config.firebase.clientEmail 
        },
        'firebase:initialized'
      );

      console.log(`[FIREBASE] ✅ Firestore initialized for project: ${config.firebase.projectId}`);
    }
  } catch (error) {
    logger.error(
      {
        error: error.message,
        projectId: config.firebase.projectId,
      },
      'firebase:initialization-failed'
    );

    console.error(`[FIREBASE] ❌ Failed to initialize Firebase Admin:`, error.message);
    
    // Set db to null on initialization failure
    db = null;
  }
} else {
  logger.debug({}, 'firebase:not-configured');
  console.log('[FIREBASE] ⚠️  Firebase not configured - search logging disabled');
}

/**
 * Firestore database client
 * @type {Firestore|null}
 * @description null if Firebase is not configured or initialization failed
 */
export { db };











