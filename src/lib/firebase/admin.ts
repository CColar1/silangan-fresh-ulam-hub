import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth, type DecodedIdToken } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage, type Storage } from "firebase-admin/storage";
import { getServerFirebaseWebConfig } from "./server-config";

function resolveAdminRuntimeConfig() {
  const webCfg = getServerFirebaseWebConfig();
  return {
    projectId:
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.FIREBASE_WEB_PROJECT_ID?.trim() ||
      process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
      process.env.GCLOUD_PROJECT?.trim() ||
      webCfg?.projectId ||
      undefined,
    storageBucket:
      process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
      process.env.FIREBASE_WEB_STORAGE_BUCKET?.trim() ||
      webCfg?.storageBucket ||
      undefined,
    databaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() ||
      webCfg?.databaseId ||
      "silangan-fresh-db",
  };
}

function createAdminApp(): App {
  if (getApps().length > 0) {
    return getApps()[0]!;
  }

  const { projectId, storageBucket } = resolveAdminRuntimeConfig();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    return initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId,
      storageBucket,
    });
  }

  return initializeApp({
    credential: applicationDefault(),
    projectId,
    storageBucket,
  });
}

export function getFirebaseAdmin(): {
  app: App;
  auth: Auth;
  db: Firestore;
  storage: Storage;
} {
  const app = createAdminApp();
  const { databaseId } = resolveAdminRuntimeConfig();
  return {
    app,
    auth: getAuth(app),
    db: getFirestore(app, databaseId),
    storage: getStorage(app),
  };
}

const TOKEN_REJECT_CODES = new Set([
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/user-disabled",
  "auth/argument-error",
  "auth/invalid-id-token",
]);

/**
 * Cryptographically verifies a Firebase ID token.
 * Attempts revocation check first; if the Cloud Run runtime service account lacks
 * Identity Toolkit user-lookup IAM (e.g. Starter Tier), falls back to standard
 * RS256 signature + issuer + projectId audience + expiration verification.
 */
export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  const { auth } = getFirebaseAdmin();
  try {
    return await auth.verifyIdToken(token, true);
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";

    if (TOKEN_REJECT_CODES.has(code)) {
      throw err;
    }

    console.warn(
      "[verifyFirebaseIdToken] revocation check unavailable; falling back to cryptographic JWT verification:",
      code || (err instanceof Error ? err.message : "unknown")
    );
    return await auth.verifyIdToken(token, false);
  }
}
