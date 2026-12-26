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
  isGuest: boolean;
  isDemo?: boolean;
  createdAt: string;
}

const GUEST_ORDERS_STORAGE_KEY = "silangan_fresh_tracked_orders_v1";
const MAX_SAVED_ORDERS = 20;

export function buildTrackingPath(orderId: string, trackingToken?: string): string {
  const params = new URLSearchParams({ orderId });
  if (trackingToken) {
    params.set("token", trackingToken);
  }
  return `/track?${params.toString()}`;
}

export function loadSavedTrackedOrders(): SavedTrackedOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUEST_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedTrackedOrder =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as SavedTrackedOrder).orderId === "string"
    );
  } catch {
    return [];
  }
}

export function saveTrackedOrder(entry: SavedTrackedOrder): void {
  if (typeof window === "undefined") return;
  try {
    const existing = loadSavedTrackedOrders().filter((o) => o.orderId !== entry.orderId);
    const next = [entry, ...existing].slice(0, MAX_SAVED_ORDERS);
    window.localStorage.setItem(GUEST_ORDERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function removeSavedTrackedOrder(orderId: string): void {
  if (typeof window === "undefined") return;
  try {
    const next = loadSavedTrackedOrders().filter((o) => o.orderId !== orderId);
    window.localStorage.setItem(GUEST_ORDERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}
