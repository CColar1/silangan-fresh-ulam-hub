import type { DeliveryZoneId, FirestoreTimestamp } from "./store";

export type UserRole = "admin" | "rider" | "customer";

export interface AuthCustomClaims {
  role?: UserRole;
  active?: boolean;
}

/**
 * Firestore document: `users/{uid}`
 * Backed by Firebase Auth Custom Claims (`role`, `active`).
 * Readable only by the owning user or an admin (never exposed publicly or to riders).
 */
export interface UserProfile {
  uid: string;
  name: string;
  phone: string;
  email?: string;
  role: UserRole;
  active: boolean;
  /** Optional rider wave assignment (used for Rider Portal defaults) */
  assignedZones?: DeliveryZoneId[];
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}
