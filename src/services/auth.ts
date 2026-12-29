import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions, isFirebaseConfigured } from '../firebase';
import type { AuthSession } from '../types';

function ensureConfiguredAuth() {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add VITE_FIREBASE_* values in .env.local to enable accounts.');
  }
  return auth;
}

async function mapUserToSession(user: User, forceRefresh = false): Promise<AuthSession> {
  const tokenResult = await user.getIdTokenResult(forceRefresh);
  const roleClaim =
    typeof tokenResult.claims.role === 'string' ? tokenResult.claims.role : null;

  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? user.email?.split('@')[0] ?? 'Student',
    isAdmin: roleClaim === 'admin',
    roleClaim,
  };
}

export function subscribeAuthSession(
  callback: (session: AuthSession | null, authReady: boolean) => void
): () => void {
  if (!isFirebaseConfigured || !auth) {
    callback(null, true);
    return () => {};
  }

  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback(null, true);
      return;
    }
    try {
      const session = await mapUserToSession(user, false);
      callback(session, true);
    } catch {
      callback(
        {
          uid: user.uid,
          email: user.email ?? '',
          displayName: user.displayName ?? user.email?.split('@')[0] ?? 'Student',
          isAdmin: false,
          roleClaim: null,
        },
        true
      );
    }
  });
}

export async function studentSignUp(
  fullName: string,
  email: string,
  password: string
): Promise<AuthSession> {
  const firebaseAuth = ensureConfiguredAuth();
  const cred = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
  const cleanName = fullName.trim().slice(0, 100);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName });
  }
  // Never assigns any admin claim or role on client sign-up.
  return mapUserToSession(cred.user, true);
}

export async function studentSignIn(email: string, password: string): Promise<AuthSession> {
  const firebaseAuth = ensureConfiguredAuth();
  const cred = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  return mapUserToSession(cred.user, false);
}

/**
 * Authenticates via Firebase Auth and verifies the server-signed custom claim
 * `role === 'admin'`. If the account lacks the claim, it is signed out and rejected.
 */
export async function adminSignIn(email: string, password: string): Promise<AuthSession> {
  const firebaseAuth = ensureConfiguredAuth();
  const cred = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  const session = await mapUserToSession(cred.user, true);

  if (!session.isAdmin) {
    await signOut(firebaseAuth);
    throw new Error(
      'Access denied: this Firebase account does not have the server-assigned role=admin custom claim.'
    );
  }
  return session;
}

export async function signOutAccount(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export async function invokeSetAdminRole(
  email: string,
  grant: boolean
): Promise<{ message: string; uid: string; email: string; role: string | null }> {
  if (!isFirebaseConfigured || !functions) {
    throw new Error('Firebase Functions are not configured.');
  }
  const fn = httpsCallable<
    { email: string; grant: boolean },
    { message: string; uid: string; email: string; role: string | null }
  >(functions, 'setAdminRole');
  const result = await fn({ email: email.trim().toLowerCase(), grant });
  return result.data;
}

export function friendlyAuthError(err: unknown): string {
  if (!(err instanceof Error)) return 'Authentication request failed.';
  const msg = err.message || '';
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('auth/user-not-found')) {
    return 'No Firebase account found with that email.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Use a password with at least 6 characters.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Enter a valid email address.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Enable Email/Password sign-in in Firebase Console → Authentication.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return msg;
}
