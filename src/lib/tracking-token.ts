import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Generates a 128-bit cryptographic opaque tracking token for guest order status lookup.
 */
export function generateTrackingToken(): string {
  return randomBytes(16).toString("hex");
}

/**
 * Computes a hex SHA-256 hash of a tracking token for storage in Firestore.
 */
export function hashTrackingToken(token: string): string {
  return createHash("sha256").update(token.trim()).digest("hex");
}

/**
 * Constant-time verification of a raw tracking token against a stored SHA-256 hex digest.
 */
export function verifyTrackingToken(rawToken: string, storedHash: string | undefined): boolean {
  if (!rawToken || !storedHash || typeof storedHash !== "string") return false;
  const candidate = hashTrackingToken(rawToken);
  if (candidate.length !== storedHash.length) return false;
  try {
    return timingSafeEqual(Buffer.from(candidate, "hex"), Buffer.from(storedHash, "hex"));
  } catch {
    return false;
  }
}
