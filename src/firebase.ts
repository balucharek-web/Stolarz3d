import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

export const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId || undefined;
  try {
    // Use native HTTP/2 WebChannel with automatic long-polling detection for proxies
    // and memoryLocalCache so sandboxed preview iframes / multi-tab reloads never stall on IndexedDB locks.
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: memoryLocalCache(),
      },
      dbId
    );
  } catch {
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export class FirestoreOfflineError extends Error {
  readonly code = 'unavailable';
  constructor(message = 'Failed to reach Cloud Firestore because the client is offline.') {
    super(message);
    this.name = 'FirestoreOfflineError';
  }
}

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof FirestoreOfflineError) return true;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'auth/network-request-failed' ||
    lower.includes('client is offline') ||
    lower.includes('could not reach cloud firestore') ||
    lower.includes('code=unavailable') ||
    lower.includes('auth/network-request-failed') ||
    lower.includes('fetching auth token failed') ||
    lower.includes('network-request-failed') ||
    lower.includes('failed to fetch')
  );
}

/**
 * Verifies the browser is online and (when signed in) that Firebase Auth can provide a valid
 * ID token before opening Firestore requests, preventing Firestore SDK from logging unhandled
 * "Fetching auth token failed: auth/network-request-failed" errors during transient drops.
 */
export async function ensureFreshAuthToken(user?: User | null): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const targetUser = user ?? auth.currentUser;
  if (!targetUser) return true;
  try {
    await targetUser.getIdToken();
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return false;
    }
    throw error;
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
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
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return;
  }
  try {
    await auth.authStateReady();
  } catch {
    return;
  }
  // If a cached user session exists, verify token availability first so a transient network drop
  // during boot does not force Firestore into offline mode with "Fetching auth token failed".
  try {
    const tokenReady = await ensureFreshAuthToken(auth.currentUser);
    if (!tokenReady) {
      return;
    }
  } catch {
    return;
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        if (attempt === 1) {
          await enableNetwork(db).catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, 2000));
          const tokenStillReady = await ensureFreshAuthToken(auth.currentUser).catch(() => false);
          if (!tokenStillReady) return;
          continue;
        }
        // Only log config warning if browser still reports online after retry
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          console.error('Please check your Firebase configuration.');
        }
      }
      return;
    }
  }
}

if (typeof window !== 'undefined') {
  // Defer startup probe slightly so the initial render & iframe network stack settle cleanly
  window.setTimeout(() => {
    void testConnection();
  }, 600);
} else {
  void testConnection();
}
