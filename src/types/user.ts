import type { CustomerLocationPin } from "./order";
import type { DeliveryZoneId, FirestoreTimestamp } from "./store";

export type UserRole =
  | "admin"
  | "manager"
  | "cashier"
  | "kitchen"
  | "rider"
  | "customer";

export type HubRole = "admin" | "manager" | "cashier" | "kitchen";
export type StaffRole = "admin" | "manager" | "cashier" | "kitchen" | "rider";

export type OperationalHubTab = "ocr" | "palengke" | "prep" | "costing" | "reports";
export type HubTab = OperationalHubTab | "settings";

export interface AuthCustomClaims {
  role?: UserRole;
  active?: boolean;
}

export interface SavedCustomerAddress {
  houseAddress: string;
  subdivision: string;
  landmarkNotes: string;
  location?: CustomerLocationPin;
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
  /**
   * Optional owner-configured Merchant Hub tab overrides for non-admin hub roles
   * (`manager`, `cashier`, `kitchen`). When omitted, role preset defaults apply.
   */
  allowedHubTabs?: OperationalHubTab[];
  /** Optional saved Barangay Silangan delivery details for faster repeat checkouts */
  savedAddress?: SavedCustomerAddress;
  /** Optional rider wave assignment (used for Rider Portal defaults) */
  assignedZones?: DeliveryZoneId[];
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}
