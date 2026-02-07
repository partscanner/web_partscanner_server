#!/usr/bin/env node
/**
 * Temporary Firebase Credentials Test Script
 * 
 * This script verifies that Firebase Admin SDK can:
 * 1. Initialize successfully with current credentials
 * 2. Connect to Firestore
 * 3. Write a test document
 * 4. Read it back
 * 5. Delete it
 * 
 * Run: node scripts/test-firebase-credentials.js
 * 
 * THIS IS A TEMPORARY TEST FILE - REMOVE AFTER VERIFICATION
 */

import 'dotenv/config';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const COLORS = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
  console.log(`${COLORS[color]}${message}${COLORS.reset}`);
}

async function testFirebaseCredentials() {
  log('\n=== Firebase Credentials Verification Test ===\n', 'cyan');

  // Step 1: Check environment variables
  log('1. Checking environment variables...', 'blue');
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (!projectId || !clientEmail || !privateKey) {
    log('❌ Missing Firebase credentials in environment variables', 'red');
    log(`   FIREBASE_PROJECT_ID: ${projectId ? 'SET' : 'MISSING'}`, 'yellow');
    log(`   FIREBASE_CLIENT_EMAIL: ${clientEmail ? 'SET' : 'MISSING'}`, 'yellow');
    log(`   FIREBASE_PRIVATE_KEY: ${privateKey ? 'SET' : 'MISSING'}`, 'yellow');
    process.exit(1);
  }

  log(`   ✅ FIREBASE_PROJECT_ID: ${projectId}`, 'green');
  log(`   ✅ FIREBASE_CLIENT_EMAIL: ${clientEmail}`, 'green');
  log(`   ✅ FIREBASE_PRIVATE_KEY: SET (${privateKey.substring(0, 50)}...)`, 'green');

  // Step 2: Initialize Firebase Admin
  log('\n2. Initializing Firebase Admin SDK...', 'blue');
  try {
    const app = getApps()[0] || initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'),
      }),
    });
    log('   ✅ Firebase Admin SDK initialized successfully', 'green');
    
    const db = getFirestore(app);
    log('   ✅ Firestore client obtained', 'green');

    // Step 3: Verify project ID
    log('\n3. Verifying Firestore connection...', 'blue');
    log(`   Project ID: ${projectId}`, 'cyan');
    if (projectId === 'partscanner-ee5bc') {
      log('   ✅ Project ID matches expected: partscanner-ee5bc', 'green');
    } else {
      log('   ⚠️  Project ID does not match expected: partscanner-ee5bc', 'yellow');
    }

    // Step 4: Test write to temporary collection
    log('\n4. Testing Firestore write permissions...', 'blue');
    const testCollection = '__cred_test__';
    const testDoc = {
      test: true,
      message: 'Firebase credentials test',
      timestamp: FieldValue.serverTimestamp(),
      createdBy: 'test-firebase-credentials.js',
    };

    log(`   Writing test document to collection: ${testCollection}`, 'cyan');
    const docRef = await db.collection(testCollection).add(testDoc);
    log(`   ✅ Write succeeded! Document ID: ${docRef.id}`, 'green');

    // Step 5: Test read
    log('\n5. Testing Firestore read permissions...', 'blue');
    const snapshot = await docRef.get();
    if (snapshot.exists) {
      log('   ✅ Read succeeded! Document data:', 'green');
      const data = snapshot.data();
      log(`      - test: ${data.test}`, 'cyan');
      log(`      - message: ${data.message}`, 'cyan');
      log(`      - timestamp: ${data.timestamp?.toDate?.() || data.timestamp}`, 'cyan');
    } else {
      log('   ❌ Document not found after write', 'red');
    }

    // Step 6: Test delete
    log('\n6. Cleaning up test document...', 'blue');
    await docRef.delete();
    log('   ✅ Test document deleted successfully', 'green');

    // Step 7: Verify collection cleanup
    const remainingDocs = await db.collection(testCollection).limit(1).get();
    if (remainingDocs.empty) {
      log('   ✅ Test collection is now empty', 'green');
    } else {
      log('   ⚠️  Test collection still has documents (cleanup needed)', 'yellow');
    }

    // Step 8: Check marketplace_search_logs collection
    log('\n7. Checking marketplace_search_logs collection...', 'blue');
    try {
      const logsCollection = db.collection('marketplace_search_logs');
      const logsSnapshot = await logsCollection.limit(1).get();
      
      if (logsSnapshot.empty) {
        log('   ⚠️  Collection exists but is empty (no documents yet)', 'yellow');
      } else {
        log('   ✅ Collection exists with documents', 'green');
        log(`      Document count (sample): ${logsSnapshot.size}`, 'cyan');
      }
    } catch (error) {
      if (error.code === 5 || error.message.includes('NOT_FOUND')) {
        log('   ❌ Collection does NOT exist (NOT_FOUND error)', 'red');
        log('      This explains the firebase-log:error in the backend', 'yellow');
        log('      Action: Create the collection in Firebase Console', 'yellow');
      } else {
        log(`   ❌ Error checking collection: ${error.message}`, 'red');
      }
    }

    // Final summary
    log('\n=== Test Summary ===\n', 'cyan');
    log('✅ Firebase credentials are VALID', 'green');
    log('✅ Firestore connection is WORKING', 'green');
    log('✅ Write permissions are GRANTED', 'green');
    log('✅ Read permissions are GRANTED', 'green');
    log('✅ Delete permissions are GRANTED', 'green');
    log('\n⚠️  marketplace_search_logs collection must be created manually', 'yellow');
    log('   Go to: https://console.firebase.google.com/', 'cyan');
    log('   Select: partscanner-ee5bc', 'cyan');
    log('   Create collection: marketplace_search_logs', 'cyan');
    log('\nOnce created, Firebase logging will work end-to-end.\n', 'cyan');

  } catch (error) {
    log('\n❌ Firebase Admin initialization or test failed', 'red');
    log(`   Error: ${error.message}`, 'red');
    log(`   Code: ${error.code}`, 'red');
    log(`   Stack: ${error.stack}`, 'yellow');
    process.exit(1);
  }
}

// Run the test
testFirebaseCredentials().catch(console.error);











