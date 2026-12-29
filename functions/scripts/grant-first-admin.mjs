/**
 * One-time trusted bootstrap script to grant the FIRST `role=admin` custom claim
 * using Firebase Admin SDK and Application Default Credentials (NO embedded secrets).
 *
 * Usage:
 *   cd functions && npm install
 *   gcloud auth application-default login
 *   export GOOGLE_CLOUD_PROJECT="your-firebase-project-id"
 *   node scripts/grant-first-admin.mjs admin@yourcollege.edu.in
 */

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = process.argv[2]?.trim().toLowerCase();
const projectId = process.env.GOOGLE_CLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/grant-first-admin.mjs <user-email>');
  process.exit(1);
}

if (!projectId) {
  console.error(
    'Missing GOOGLE_CLOUD_PROJECT (or FIREBASE_PROJECT_ID) environment variable.'
  );
  process.exit(1);
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

const auth = getAuth();
const user = await auth.getUserByEmail(email);
const nextClaims = { ...(user.customClaims ?? {}), role: 'admin' };

await auth.setCustomUserClaims(user.uid, nextClaims);
await auth.revokeRefreshTokens(user.uid);

console.log(`Granted custom claim role="admin" to ${user.email} (uid: ${user.uid}).`);
console.log('Ask the user to sign out and sign back in to refresh their ID token.');
