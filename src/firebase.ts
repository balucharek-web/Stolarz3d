import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import {
  disableNetwork,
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
    // Force HTTP long-polling with a 20s timeout so proxies, corporate firewalls, antivirus
    // buffers, and sandboxed preview iframes never silently stall WebChannel streaming sockets
    // and trigger 10-second backend unreachable errors.
    // memoryLocalCache avoids IndexedDB lock stalls across iframe reloads.
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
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

let firestoreNetworkPaused = false;
let backgroundPauseTimer: number | null = null;
let inflightCloudOps = 0;

/** Track active cloud reads/writes so background pause never interrupts an in-flight save. */
export function beginCloudOp(): void {
  inflightCloudOps += 1;
}

export function endCloudOp(): void {
  inflightCloudOps = Math.max(0, inflightCloudOps - 1);
}

/** Ensures Firestore network transport is enabled when the browser is online. */
export async function ensureFirestoreNetworkEnabled(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (backgroundPauseTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(backgroundPauseTimer);
    backgroundPauseTimer = null;
  }
  if (firestoreNetworkPaused) {
    firestoreNetworkPaused = false;
    try {
      await enableNetwork(db);
    } catch {
      // Ignore if already enabled
    }
  }
  return true;
}

function pauseFirestoreNetwork(): void {
  if (firestoreNetworkPaused || inflightCloudOps > 0) return;
  firestoreNetworkPaused = true;
  void disableNetwork(db).catch(() => {});
}

if (typeof window !== 'undefined') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    pauseFirestoreNetwork();
  }

  window.addEventListener('offline', () => {
    if (backgroundPauseTimer !== null) {
      window.clearTimeout(backgroundPauseTimer);
      backgroundPauseTimer = null;
    }
    pauseFirestoreNetwork();
  });

  window.addEventListener('online', () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      void ensureFirestoreNetworkEnabled();
    }
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        // Gracefully pause Firestore long-polling after 25s in background so Chrome tab
        // throttling/freezing never stalls active watch streams into 10s timeout errors.
        if (backgroundPauseTimer !== null) {
          window.clearTimeout(backgroundPauseTimer);
        }
        backgroundPauseTimer = window.setTimeout(() => {
          backgroundPauseTimer = null;
          if (document.visibilityState === 'hidden') {
            pauseFirestoreNetwork();
          }
        }, 25_000);
      } else {
        if (backgroundPauseTimer !== null) {
          window.clearTimeout(backgroundPauseTimer);
          backgroundPauseTimer = null;
        }
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void ensureFirestoreNetworkEnabled();
        }
      }
    });
  }
}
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
  const netReady = await ensureFirestoreNetworkEnabled();
  if (!netReady) return;
  beginCloudOp();
  try {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        return;
      } catch (error) {
        if (isFirestoreOfflineError(error)) {
          if (attempt === 1) {
            await ensureFirestoreNetworkEnabled();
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
  } finally {
    endCloudOp();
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
