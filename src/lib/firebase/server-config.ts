import fs from "node:fs";
import path from "node:path";
import type { ClientFirebaseConfig } from "./client";

/**
 * Reads non-secret Firebase Web runtime config strictly on the server.
 * Never imported into client JS bundles and never baked into static build files.
 */
export function getServerFirebaseWebConfig(): ClientFirebaseConfig | null {
  let fileCfg: Partial<Record<string, string>> = {};
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      fileCfg = JSON.parse(fs.readFileSync(configPath, "utf8")) as Partial<
        Record<string, string>
      >;
    }
  } catch {
    fileCfg = {};
  }

  const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim() || fileCfg.apiKey || "";
  const projectId =
    process.env.FIREBASE_WEB_PROJECT_ID?.trim() ||
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    fileCfg.projectId ||
    "";

  if (!apiKey || !projectId) {
    return null;
  }

  return {
    apiKey,
    authDomain:
      process.env.FIREBASE_WEB_AUTH_DOMAIN?.trim() || fileCfg.authDomain || "",
    projectId,
    storageBucket:
      process.env.FIREBASE_WEB_STORAGE_BUCKET?.trim() ||
      process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
      fileCfg.storageBucket ||
      "",
    messagingSenderId:
      process.env.FIREBASE_WEB_MESSAGING_SENDER_ID?.trim() ||
      fileCfg.messagingSenderId ||
      "",
    appId: process.env.FIREBASE_WEB_APP_ID?.trim() || fileCfg.appId || "",
    databaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() ||
      fileCfg.firestoreDatabaseId ||
      "silangan-fresh-db",
  };
}
