import type { DeliveryZoneId, PaymentMethod } from "@/types";

export interface SavedTrackedOrder {
  orderId: string;
  trackingToken?: string;
  subtotal: number;
  paymentMethod: PaymentMethod;
  deliveryDate: string;
  zone: DeliveryZoneId;
  deliveryWindow: string;
  itemsSummary?: string[];
  isGuest: true;
  isDemo?: boolean;
  createdAt: string;
}

const GUEST_ORDERS_STORAGE_KEY = "silangan_fresh_guest_orders_v2";
const LEGACY_STORAGE_KEY = "silangan_fresh_tracked_orders_v1";
const MAX_SAVED_ORDERS = 20;

export function buildTrackingPath(orderId?: string, trackingToken?: string): string {
  if (!orderId) return "/track";
  const params = new URLSearchParams({ orderId });
  if (trackingToken) {
    params.set("token", trackingToken);
  }
  return `/track?${params.toString()}`;
}

export function loadSavedGuestOrders(): SavedTrackedOrder[] {
  if (typeof window === "undefined") return [];
  try {
    // Clean up legacy key that previously mixed signed-in and guest orders on shared devices
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = window.localStorage.getItem(GUEST_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedTrackedOrder =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as SavedTrackedOrder).orderId === "string" &&
        (item as SavedTrackedOrder).isGuest === true
    );
  } catch {
    return [];
  }
}

export function saveGuestTrackedOrder(entry: SavedTrackedOrder): void {
  if (typeof window === "undefined" || !entry.isGuest) return;
  try {
    const existing = loadSavedGuestOrders().filter((o) => o.orderId !== entry.orderId);
    const next = [entry, ...existing].slice(0, MAX_SAVED_ORDERS);
    window.localStorage.setItem(GUEST_ORDERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function clearSavedGuestOrders(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_ORDERS_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
