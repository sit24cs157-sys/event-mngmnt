import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

if (getApps().length === 0) {
  initializeApp();
}

interface SetAdminRolePayload {
  email?: unknown;
  grant?: unknown;
}

/**
 * Trusted Firebase Admin SDK callable function to grant or revoke the
 * `role=admin` custom claim on an existing Firebase Auth user.
 *
 * Security invariants:
 * - Caller MUST be authenticated and MUST already possess `role === 'admin'`
 *   in their verified Firebase ID token custom claims.
 * - No client-supplied secret or unauthenticated bootstrap endpoint exists.
 * - Grant the very first admin locally using `scripts/grant-first-admin.mjs`
 *   with Application Default Credentials (see FIREBASE_SETUP.md).
 */
export const setAdminRole = onCall<SetAdminRolePayload>(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in with an admin account to manage roles.');
  }

  if (request.auth.token.role !== 'admin') {
    throw new HttpsError(
      'permission-denied',
      'Only accounts with the verified role=admin custom claim can manage admin roles.'
    );
  }

  const rawEmail = request.data?.email;
  const grant = request.data?.grant;

  if (typeof rawEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail.trim())) {
    throw new HttpsError('invalid-argument', 'Provide a valid Firebase Auth user email address.');
  }

  if (typeof grant !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Provide a boolean "grant" value.');
  }

  const email = rawEmail.trim().toLowerCase();
  const auth = getAuth();
  const targetUser = await auth.getUserByEmail(email);

  // Prevent accidentally locking out the sole caller session from admin role
  if (!grant && targetUser.uid === request.auth.uid) {
    throw new HttpsError(
      'failed-precondition',
      'You cannot revoke your own admin role from this session.'
    );
  }

  const existingClaims = targetUser.customClaims ?? {};
  const nextClaims = { ...existingClaims };

  if (grant) {
    nextClaims.role = 'admin';
  } else {
    delete nextClaims.role;
  }

  await auth.setCustomUserClaims(targetUser.uid, nextClaims);
  // Revoke refresh tokens so the target user receives the updated claim promptly
  await auth.revokeRefreshTokens(targetUser.uid);

  return {
    uid: targetUser.uid,
    email: targetUser.email ?? email,
    role: grant ? 'admin' : null,
    message: grant
      ? `Granted role=admin custom claim to ${email}. Ask the user to sign out and back in.`
      : `Revoked role=admin custom claim from ${email}.`,
  };
});
