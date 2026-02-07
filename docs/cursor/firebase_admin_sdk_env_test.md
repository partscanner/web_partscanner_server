# Firebase Admin SDK Environment Variables Test

## Date
November 14, 2025

## Purpose
Verify that Firebase Admin SDK can successfully authenticate and perform write/read/delete operations in Firestore using environment variables instead of a JSON key file.

## Files Created/Modified

### Created:
- `scripts/admin-firebase-test.js` - Test script for Firebase Admin SDK operations

### Modified:
- `package.json` - Added npm script `test:firebase-admin`

## Test Configuration

The script uses the following environment variables:
- `FIREBASE_PROJECT_ID=partscanner-ee5bc`
- `FIREBASE_CLIENT_EMAIL=firebase-adminsdk-fbsvc@partscanner-ee5bc.iam.gserviceaccount.com`
- `FIREBASE_PRIVATE_KEY` (loaded from .env with escaped `\n`)

## Command Executed

```bash
npm run test:firebase-admin
```

## Test Results

### ❌ Test Failed

**Error:** `5 NOT_FOUND`

**Failed at:** Write operation (Step 1)

### Detailed Output

```
Starting Firestore Admin SDK test using environment variables...
❌ Firestore Admin SDK test failed: Error: 5 NOT_FOUND:
```

The script successfully:
1. ✅ Loaded environment variables from .env file
2. ✅ Initialized Firebase Admin SDK with credentials
3. ❌ Failed to write document to Firestore

### Error Analysis

The error code `5 NOT_FOUND` indicates one of the following issues:
- The Firestore database may not be provisioned/enabled for this project
- The database location may not be configured in Firebase Console
- The Firestore API may not be enabled
- The service account may lack necessary permissions

The credentials themselves appear to be valid (authentication succeeded), but the Firestore database resource was not found.

## Conclusion

**Firebase Admin SDK initialization with environment variables succeeded, but Firestore write operation failed with "NOT_FOUND" error. The Firestore database configuration or permissions should be checked in the Firebase Console.**

## Next Steps

To resolve this issue:
1. Verify Firestore is enabled in Firebase Console for project `partscanner-ee5bc`
2. Ensure a Firestore database has been created and a location selected
3. Confirm the service account has appropriate IAM roles (e.g., "Cloud Datastore User" or "Firebase Admin")
4. Verify the Firestore API is enabled in Google Cloud Console

## Script Location

The test script can be re-run at any time using:
```bash
npm run test:firebase-admin
```











