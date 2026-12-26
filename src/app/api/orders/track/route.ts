import { isBootstrappedOwnerEmail } from "@/lib/admin-emails";
import { getFirebaseAdmin, verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { hasHubTabAccess, isUserRole } from "@/lib/rbac";
import { checkRateLimit, getClientIp, jsonNoStore } from "@/lib/security";
import { verifyTrackingToken } from "@/lib/tracking-token";
import type { DeliveryIssueReason, DeliveryZoneId, FulfillmentStatus, OcrStatus, PaymentMethod } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface TrackedOrderView {
  orderId: string;
  isGuest: boolean;
  deliveryDate: string;
  zone: DeliveryZoneId;
  deliveryWindow: string;
  customerFirstName: string;
  subdivision: string;
  items: Array<{
    dishName: string;
    mode: "rtc" | "rte";
    qty: number;
    lineTotal: number;
    excludedLabels: string[];
    addOnLabels: string[];
  }>;
  subtotal: number;
  paymentMethod: PaymentMethod;
  ocrStatus: OcrStatus;
  fulfillmentStatus: FulfillmentStatus;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  issueReason: DeliveryIssueReason | null;
  createdAt: string | null;
  updatedAt: string | null;
}

function toIsoString(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === "string") return val;
  if (typeof val === "object" && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function toSafeTrackedView(
  orderId: string,
  order: Record<string, unknown>,
  stop: Record<string, unknown> | null
): TrackedOrderView {
  const customer = (order.customer ?? {}) as Record<string, unknown>;
  const payment = (order.payment ?? {}) as Record<string, unknown>;
  const delivery = (order.delivery ?? {}) as Record<string, unknown>;
  const fullName = String(customer.name ?? "Customer").trim();
  const customerFirstName = fullName.split(/\s+/)[0] || "Customer";

  // Reflect live rider status from delivery_stops if packed/out_for_delivery/delivered/issue
  const orderStatus = String(order.fulfillmentStatus ?? "pending_payment") as FulfillmentStatus;
  const stopStatus = stop?.fulfillmentStatus ? (String(stop.fulfillmentStatus) as FulfillmentStatus) : null;
  const effectiveStatus: FulfillmentStatus =
    orderStatus === "cancelled" ? "cancelled" : stopStatus ?? orderStatus;

  const rawItems = Array.isArray(order.items) ? order.items : [];
  const items = rawItems.map((raw) => {
    const it = (raw ?? {}) as Record<string, unknown>;
    return {
      dishName: String(it.dishName ?? "Dish"),
      mode: it.mode === "rte" ? ("rte" as const) : ("rtc" as const),
      qty: Number(it.qty ?? 1),
      lineTotal: Number(it.lineTotal ?? 0),
      excludedLabels: Array.isArray(it.excludedLabels) ? it.excludedLabels.map(String) : [],
      addOnLabels: Array.isArray(it.addOnLabels) ? it.addOnLabels.map(String) : [],
    };
  });

  return {
    orderId,
    isGuest: Boolean(order.isGuest),
    deliveryDate: String(order.deliveryDate ?? ""),
    zone: order.zone === "west" ? "west" : "east",
    deliveryWindow: String(order.deliveryWindow ?? ""),
    customerFirstName,
    subdivision: String(customer.subdivision ?? ""),
    items,
    subtotal: Number(order.subtotal ?? 0),
    paymentMethod: payment.method === "cod" ? "cod" : "qrph",
    ocrStatus: (String(payment.ocrStatus ?? "pending") as OcrStatus),
    fulfillmentStatus: effectiveStatus,
    dispatchedAt: toIsoString(stop?.dispatchedAt ?? delivery.dispatchedAt),
    deliveredAt: toIsoString(stop?.deliveredAt ?? delivery.deliveredAt),
    issueReason: (stop?.issueReason ?? delivery.issueReason ?? null) as DeliveryIssueReason | null,
    createdAt: toIsoString(order.createdAt),
    updatedAt: toIsoString(stop?.updatedAt ?? order.updatedAt),
  };
}

export async function GET(request: Request) {
  try {
    const ipLimit = checkRateLimit(`track:ip:${getClientIp(request)}`, 60, 5 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonNoStore(
        { error: "Too many tracking requests. Please wait a moment and retry." },
        429,
        { "Retry-After": String(ipLimit.retryAfterSec) }
      );
    }

    const url = new URL(request.url);
    const orderId = (url.searchParams.get("orderId") ?? "").trim();
    const tokenParam = (url.searchParams.get("token") ?? "").trim();

    const authHeader = request.headers.get("authorization") ?? "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    const { db } = getFirebaseAdmin();

    // Case 1: Specific order lookup via guest tracking token (or signed-in owner)
    if (orderId) {
      if (orderId.length > 100 || !/^[A-Za-z0-9_-]+$/.test(orderId)) {
        return jsonNoStore({ error: "Invalid order reference." }, 400);
      }

      const [orderSnap, stopSnap] = await Promise.all([
        db.collection(COLLECTIONS.ORDERS).doc(orderId).get(),
        db.collection(COLLECTIONS.DELIVERY_STOPS).doc(orderId).get(),
      ]);

      if (!orderSnap.exists) {
        return jsonNoStore({ error: "Order not found." }, 404);
      }

      const orderData = orderSnap.data() as Record<string, unknown>;
      const stopData = stopSnap.exists ? (stopSnap.data() as Record<string, unknown>) : null;

      let authorized = false;

      if (tokenParam && verifyTrackingToken(tokenParam, orderData.trackingTokenHash as string | undefined)) {
        authorized = true;
      } else if (bearer && bearer.length <= 8192) {
        try {
          const decoded = await verifyFirebaseIdToken(bearer);
          if (
            orderData.customerUid === decoded.uid ||
            (isBootstrappedOwnerEmail(decoded.email) && decoded.email_verified === true)
          ) {
            authorized = true;
          } else {
            const userSnap = await db.collection(COLLECTIONS.USERS).doc(decoded.uid).get();
            const userData = userSnap.exists ? (userSnap.data() as Record<string, unknown>) : null;
            if (userData?.active === true && isUserRole(userData.role)) {
              const tabs = Array.isArray(userData.allowedHubTabs)
                ? (userData.allowedHubTabs as string[])
                : null;
              if (
                hasHubTabAccess(userData.role, "ocr", tabs) ||
                hasHubTabAccess(userData.role, "prep", tabs) ||
                hasHubTabAccess(userData.role, "reports", tabs)
              ) {
                authorized = true;
              }
            }
          }
        } catch {
          // Invalid token; stay unauthorized
        }
      }

      if (!authorized) {
        return jsonNoStore(
          { error: "Valid tracking link or account sign-in is required to view this order." },
          403
        );
      }

      return jsonNoStore({ order: toSafeTrackedView(orderSnap.id, orderData, stopData) }, 200);
    }

    // Case 2: Signed-in customer fetching all of their orders
    if (!bearer || bearer.length > 8192) {
      return jsonNoStore({ error: "Provide an order tracking link or sign in to view your orders." }, 401);
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(bearer);
    } catch {
      return jsonNoStore({ error: "Sign-in expired. Please sign in again." }, 401);
    }

    const ordersSnap = await db
      .collection(COLLECTIONS.ORDERS)
      .where("customerUid", "==", decoded.uid)
      .limit(25)
      .get();

    const stopSnaps = await Promise.all(
      ordersSnap.docs.map((d) => db.collection(COLLECTIONS.DELIVERY_STOPS).doc(d.id).get())
    );

    const orders = ordersSnap.docs
      .map((docSnap, idx) => {
        const stopSnap = stopSnaps[idx];
        return toSafeTrackedView(
          docSnap.id,
          docSnap.data() as Record<string, unknown>,
          stopSnap?.exists ? (stopSnap.data() as Record<string, unknown>) : null
        );
      })
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));

    return jsonNoStore({ orders }, 200);
  } catch (err) {
    console.error("[GET /api/orders/track] error:", err instanceof Error ? err.message : "unknown");
    return jsonNoStore({ error: "Unable to load order status right now." }, 500);
  }
}
