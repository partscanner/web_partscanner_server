import admin from 'firebase-admin';
import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

if (!process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_CLIENT_EMAIL || !process.env.FIREBASE_PRIVATE_KEY) {
  console.error('Missing one or more Firebase env variables');
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
  }),
});

const db = admin.firestore();

async function runFirestoreTest() {
  const collectionName = 'backend_test_logs';
  const testDocId = 'test_doc_admin_sdk_env';
  const testData = {
    message: 'This is a test log entry from Admin SDK using env vars',
    timestamp: new Date().toISOString(),
  };

  console.log('Starting Firestore Admin SDK test using environment variables...');

  try {
    // 1. Write
    const docRef = db.collection(collectionName).doc(testDocId);
    await docRef.set(testData);
    console.log(`✅ Successfully wrote document with ID: ${testDocId}`);

    // 2. Read
    const doc = await docRef.get();
    if (!doc.exists) {
      console.error('❌ Error: Test document not found after writing.');
    } else {
      console.log('✅ Successfully read document data:', doc.data());
    }

    // 3. Delete
    await docRef.delete();
    console.log(`✅ Successfully deleted document with ID: ${testDocId}`);

    console.log('🎉 Firestore Admin SDK test completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Firestore Admin SDK test failed:', error);
    process.exit(1);
  }
}

runFirestoreTest();

