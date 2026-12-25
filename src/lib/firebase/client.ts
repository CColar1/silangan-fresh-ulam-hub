import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage, type FirebaseStorage } from "firebase/storage";

export interface ClientFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  databaseId: string;
}

let runtimeConfig: ClientFirebaseConfig | null = null;
let emulatorsConnected = false;

/**
 * Sets runtime Firebase client config injected at request time by the Next.js server.
 * No API keys or config files are statically imported or baked into client JS chunks.
 */
export function configureFirebaseClient(config: ClientFirebaseConfig | null): void {
  runtimeConfig = config;
}

export function isFirebaseConfigured(): boolean {
  return Boolean(runtimeConfig?.apiKey && runtimeConfig?.projectId);
}

export function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  if (!runtimeConfig) {
    throw new Error("Firebase runtime configuration has not been initialized.");
  }
  return initializeApp({
    apiKey: runtimeConfig.apiKey,
    authDomain: runtimeConfig.authDomain,
    projectId: runtimeConfig.projectId,
    storageBucket: runtimeConfig.storageBucket,
    messagingSenderId: runtimeConfig.messagingSenderId,
    appId: runtimeConfig.appId,
  });
}

export function getFirebaseServices(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  storage: FirebaseStorage;
} {
  const app = getFirebaseApp();
  const auth = getAuth(app);
  const db = getFirestore(app, runtimeConfig?.databaseId || "silangan-fresh-db");
  const storage = getStorage(app);

  if (
    !emulatorsConnected &&
    typeof window !== "undefined" &&
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true"
  ) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectStorageEmulator(storage, "127.0.0.1", 9199);
    emulatorsConnected = true;
  }

  return { app, auth, db, storage };
}
