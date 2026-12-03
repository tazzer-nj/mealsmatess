import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  type User,
} from "firebase/auth";
import { getFirestore, doc, getDocFromServer } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import firebaseAppletConfig from "../../firebase-applet-config.json";
import { isAndroid, isInAppBrowser, isIOS } from "@/lib/in-app-browser";

const requiredFirebaseEnv = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey || "test-api-key",
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    firebaseAppletConfig.authDomain ||
    "mealmate-d2e53.firebaseapp.com",
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId || "mealmate-d2e53",
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
    firebaseAppletConfig.storageBucket ||
    "mealmate-d2e53.appspot.com",
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    firebaseAppletConfig.messagingSenderId ||
    "1234567890",
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID || firebaseAppletConfig.appId || "1:1234567890:web:test",
};

if (!import.meta.env.VITE_FIREBASE_API_KEY && !firebaseAppletConfig.apiKey) {
  console.warn(
    "[MealMate] VITE_FIREBASE_API_KEY not found in environment; using preview fallback configuration.",
  );
}

if (
  requiredFirebaseEnv.projectId !== "mealmate-d2e53" &&
  requiredFirebaseEnv.projectId !== firebaseAppletConfig.projectId
) {
  console.warn(
    `Firebase project mismatch: expected mealmate-d2e53 or ${firebaseAppletConfig.projectId}, received ${requiredFirebaseEnv.projectId}`,
  );
}

const firebaseConfig = {
  ...requiredFirebaseEnv,
  ...(import.meta.env.FIREBASE_MEASUREMENT_ID
    ? { measurementId: import.meta.env.FIREBASE_MEASUREMENT_ID }
    : {}),
} as {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
};

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const analytics =
  import.meta.env.SSR || !firebaseConfig.measurementId
    ? Promise.resolve(null)
    : import("firebase/analytics").then(async ({ getAnalytics, isSupported }) =>
        (await isSupported()) ? getAnalytics(app) : null,
      );
const rawEnvDatabaseId = (import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || "").trim();
const isClientVercelProd = import.meta.env.VITE_VERCEL_ENV === "production";
const previewDatabaseId = (firebaseAppletConfig.firestoreDatabaseId || "").trim();
const OFFICIAL_PROJECT_ID = "mealmate-d2e53";
const isOfficialProject = requiredFirebaseEnv.projectId === OFFICIAL_PROJECT_ID;
const isCustomClientProject =
  Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID) &&
  import.meta.env.VITE_FIREBASE_PROJECT_ID !== firebaseAppletConfig.projectId &&
  !isOfficialProject;

let clientConfigError: string | null = null;
if (!rawEnvDatabaseId && isCustomClientProject) {
  clientConfigError =
    "VITE_FIREBASE_FIRESTORE_DATABASE_ID is required when overriding VITE_FIREBASE_PROJECT_ID.";
} else if (isClientVercelProd && previewDatabaseId && rawEnvDatabaseId === previewDatabaseId) {
  clientConfigError =
    "Production deployment cannot use the AI Studio preview database ID in VITE_FIREBASE_FIRESTORE_DATABASE_ID.";
}

export const firebaseConfigError: string | null = clientConfigError;

export function getFirebaseClientConfigStatus() {
  const databaseId = clientConfigError
    ? rawEnvDatabaseId
    : rawEnvDatabaseId || (isOfficialProject ? "default" : previewDatabaseId);
  return {
    configured: clientConfigError === null,
    databaseId,
    usingPreviewFallback:
      clientConfigError === null &&
      !rawEnvDatabaseId &&
      !isOfficialProject &&
      Boolean(previewDatabaseId),
    error: clientConfigError,
  };
}

const rawFirestoreDatabaseId = (
  rawEnvDatabaseId || (clientConfigError ? "" : isOfficialProject ? "default" : previewDatabaseId)
).trim();
export const db =
  rawFirestoreDatabaseId &&
  rawFirestoreDatabaseId !== "default" &&
  rawFirestoreDatabaseId !== "(default)"
    ? getFirestore(app, rawFirestoreDatabaseId)
    : getFirestore(app);
export const storage = getStorage(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let authStateReady: Promise<void> | null = null;

export async function waitForFirebaseAuth() {
  if (!authStateReady) {
    authStateReady = new Promise<void>((resolve) => {
      const timer = globalThis.setTimeout(() => {
        unsubscribe();
        resolve();
      }, 3000);
      const unsubscribe = onAuthStateChanged(auth, () => {
        globalThis.clearTimeout(timer);
        unsubscribe();
        resolve();
      });
    });
  }
  await authStateReady;
  return auth.currentUser;
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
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
) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

const GOOGLE_REDIRECT_FALLBACK_CODES = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/internal-error",
]);

function getErrorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
}

function inAppBrowserError(cause?: unknown) {
  return Object.assign(
    new Error(
      "Google sign-in is blocked inside this app's browser. Tap “Open in Chrome/Safari” above, or continue with email and password.",
    ),
    { code: "auth/in-app-browser-blocked", cause },
  );
}

let persistencePromise: Promise<void> | null = null;

/**
 * Firebase defaults to IndexedDB persistence, which some in-app WebViews
 * restrict. Try local, then session, then in-memory so sign-in still works and
 * a reload keeps the session whenever the browser allows it.
 */
export function ensureAuthPersistence(): Promise<void> {
  if (!persistencePromise) {
    persistencePromise = (async () => {
      try {
        await setPersistence(auth, browserLocalPersistence);
        return;
      } catch {
        // IndexedDB/localStorage blocked.
      }
      try {
        await setPersistence(auth, browserSessionPersistence);
        return;
      } catch {
        // Session storage blocked.
      }
      try {
        await setPersistence(auth, inMemoryPersistence);
      } catch {
        // Auth still works for this page even without explicit persistence.
      }
    })();
  }
  return persistencePromise;
}

export async function signInWithGoogle() {
  await ensureAuthPersistence();

  // Embedded browsers cannot share the OAuth state or keep a popup alive.
  // Fail before opening a window so the page can offer a real-browser link.
  if (isInAppBrowser()) {
    throw inAppBrowserError();
  }

  // Redirect is the most reliable flow on mobile browsers, where popups are
  // frequently dismissed by the OS and partitioned storage breaks the return.
  if (isAndroid() || isIOS()) {
    await signInWithRedirect(auth, googleProvider);
    return null;
  }

  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (error) {
    const code = getErrorCode(error);

    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      throw error;
    }

    // Some desktop browsers block the popup or lose its opener. A full-page
    // redirect preserves the OAuth state and gets the user back to /auth.
    if (GOOGLE_REDIRECT_FALLBACK_CODES.has(code)) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return null;
      } catch (redirectError) {
        throw Object.assign(redirectError as Error, { cause: error });
      }
    }

    throw error;
  }
}

export async function signInWithEmail(email: string, pass: string) {
  if (firebaseConfigError) {
    throw new Error(firebaseConfigError);
  }
  await ensureAuthPersistence();
  return signInWithEmailAndPassword(auth, email, pass);
}

export async function signUpWithEmail(email: string, pass: string, displayName?: string) {
  await ensureAuthPersistence();
  const cred = await createUserWithEmailAndPassword(auth, email, pass);
  if (displayName && cred.user) {
    await updateProfile(cred.user, { displayName });
  }
  return cred;
}

export async function sendPasswordReset(email: string, continueUrl?: string) {
  return sendPasswordResetEmail(
    auth,
    email,
    continueUrl ? { url: continueUrl, handleCodeInApp: false } : undefined,
  );
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

export { getRedirectResult, onAuthStateChanged, type User };
