import type { Timestamp as ClientTimestamp } from "firebase/firestore";

/**
 * Shared timestamp representation compatible with both Firebase Web SDK
 * and Firebase Admin SDK documents, plus serialized ISO strings.
 */
export type FirestoreTimestamp =
  | ClientTimestamp
  | { seconds: number; nanoseconds: number; toDate?: () => Date }
  | Date
  | string;

export type DeliveryZoneId = "east" | "west";

export interface DeliveryZoneConfig {
  id: DeliveryZoneId;
  label: string;
  shortLabel: string;
  window: string;
  description: string;
  subdivisions: string[];
}

export interface DeliveryZonesMap {
  east: DeliveryZoneConfig;
  west: DeliveryZoneConfig;
}

/**
 * Firestore document: `settings/store`
 * Single-business store configuration editable from `/admin`.
 */
export interface StoreSettings {
  businessName: string;
  tagline: string;
  barangay: string;
  qrPhStorageUrl: string;
  qrPhAccountName: string;
  /** 24-hour HH:mm cutoff in Asia/Manila (PHT), default "19:30" */
  cutoffTimePht: string;
  deliveryZones: DeliveryZonesMap;
  updatedAt: FirestoreTimestamp;
}

/**
 * Firestore document: `system_meta/quarterly_rollover`
 * Tracks quarterly auto-export & clean-slate approval settings and audit history.
 */
export interface QuarterlyRolloverMeta {
  enabled: boolean;
  lastCompletedQuarter: string;
  lastDismissedQuarter: string;
  lastDeletedOrdersCount: number;
  lastDeletedStopsCount: number;
  lastExportedAt?: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}
