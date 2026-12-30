import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updatePassword,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'trustpass64@gmail.com';
export const WORKSPACE_ACCOUNT_EMAIL = 'nextgenwebserv@gmail.com';
export const BOOTSTRAP_SUPER_ADMIN_EMAILS = [
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  WORKSPACE_ACCOUNT_EMAIL,
] as const;

export const TEAM_USERNAME_DOMAIN = 'nextgencrm.app';

// Preserve the provisioned Firestore database ID even if firebase-applet-config.json
// is rewritten without the firestoreDatabaseId field.
export const FIRESTORE_DATABASE_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-1eb7bae1-c2e5-4682-8529-28574307cf4f';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/meetings.space.created',
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      FIRESTORE_DATABASE_ID,
    );
  } catch {
    return getFirestore(app, FIRESTORE_DATABASE_ID);
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);

// Lazily initialized isolated auth instance solely for acquiring in-memory Google Workspace tokens
// for nextgenwebserv@gmail.com without replacing an employee's username/password CRM session.
const WORKSPACE_APP_NAME = 'workspace-oauth';
function getWorkspaceAuth(): Auth {
  const existing = getApps().find((a) => a.name === WORKSPACE_APP_NAME);
  const wsApp = existing ?? initializeApp(firebaseConfig, WORKSPACE_APP_NAME);
  return getAuth(wsApp);
}

// Basic Google Sign-In provider (no sensitive Workspace scopes) so admins and employees
// can sign in to the CRM without triggering Workspace verification blocks.
const loginProvider = new GoogleAuthProvider();
loginProvider.setCustomParameters({ prompt: 'select_account' });

// Dedicated Workspace OAuth provider for nextgenwebserv@gmail.com (Gmail, Drive, Sheets, Calendar, Docs, Meet).
const workspaceProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  workspaceProvider.addScope(scope);
}
workspaceProvider.setCustomParameters({
  prompt: 'select_account',
  login_hint: WORKSPACE_ACCOUNT_EMAIL,
});

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let connectedWorkspaceEmail: string | null = null;

export function normalizeLoginIdentifier(identifier: string): string {
  const cleaned = identifier.trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned.includes('@')) return cleaned;
  const local = cleaned.replace(/[^a-z0-9._-]/g, '');
  return local ? `${local}@${TEAM_USERNAME_DOMAIN}` : '';
}

export function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console. Open Firebase Console → Authentication → Sign-in method → enable Email/Password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid username/email or password. Check your credentials or create the shared team login under First-Time Setup.';
    case 'auth/invalid-email':
      return 'Please enter a valid username (letters/numbers) or email address.';
    case 'auth/email-already-in-use':
      return 'An account with this username/email already exists. Switch to Sign In and use that password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Wait a few minutes before trying again.';
    case 'auth/popup-blocked':
      return 'Google sign-in popup was blocked by your browser. Please allow pop-ups and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign back in before changing your password.';
    default: {
      const raw = error instanceof Error ? error.message : 'Authentication failed. Please try again.';
      if (raw.startsWith('{')) {
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (parsed.error) return parsed.error;
        } catch {
          // fall through to raw message
        }
      }
      return raw;
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function initAuth(
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void,
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      connectedWorkspaceEmail = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
}

export async function emailPasswordSignIn(
  identifier: string,
  password: string,
): Promise<User> {
  const email = normalizeLoginIdentifier(identifier);
  if (!email) throw new Error('Enter your employee username or email.');
  if (!password) throw new Error('Enter your password.');
  try {
    isSigningIn = true;
    const result = await signInWithEmailAndPassword(auth, email, password);
    return result.user;
  } finally {
    isSigningIn = false;
  }
}

export async function emailPasswordRegister(
  identifier: string,
  password: string,
  displayName?: string,
): Promise<User> {
  const email = normalizeLoginIdentifier(identifier);
  if (!email) throw new Error('Enter a valid username or email.');
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');
  try {
    isSigningIn = true;
    const result = await createUserWithEmailAndPassword(auth, email, password);
    if (displayName?.trim()) {
      await updateProfile(result.user, { displayName: displayName.trim().slice(0, 120) });
    }
    return result.user;
  } finally {
    isSigningIn = false;
  }
}

export async function sendPasswordReset(identifier: string): Promise<void> {
  const email = normalizeLoginIdentifier(identifier);
  if (!email || email.endsWith(`@${TEAM_USERNAME_DOMAIN}`)) {
    throw new Error(
      'Password reset emails require a real email address (e.g., nextgenwebserv@gmail.com). Shared usernames can be reset in Firebase Console → Authentication → Users.',
    );
  }
  await sendPasswordResetEmail(auth, email);
}

export async function changeCurrentPassword(newPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to change your password.');
  if (newPassword.length < 6) throw new Error('New password must be at least 6 characters.');
  await updatePassword(user, newPassword);
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string | null }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, loginProvider);
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

/**
 * Connect Google Workspace tools (Gmail, Drive, Sheets, Calendar, Docs, Meet)
 * hinting nextgenwebserv@gmail.com without replacing the active CRM user session.
 */
export async function connectWorkspaceAccount(): Promise<{
  email: string | null;
  accessToken: string | null;
}> {
  const result = await signInWithPopup(getWorkspaceAuth(), workspaceProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedAccessToken = credential?.accessToken ?? null;
  connectedWorkspaceEmail = result.user.email ?? null;
  return { email: connectedWorkspaceEmail, accessToken: cachedAccessToken };
}

export async function refreshWorkspaceToken(): Promise<string | null> {
  const { accessToken } = await connectWorkspaceAccount();
  return accessToken;
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function getConnectedWorkspaceEmail(): string | null {
  return connectedWorkspaceEmail;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
  connectedWorkspaceEmail = null;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  connectedWorkspaceEmail = null;
  const tasks: Promise<void>[] = [auth.signOut()];
  if (getApps().some((a) => a.name === WORKSPACE_APP_NAME)) {
    tasks.push(getWorkspaceAuth().signOut());
  }
  await Promise.allSettled(tasks);
}
