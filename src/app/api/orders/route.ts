import { randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdmin, verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { computeRtcUnitPricing } from "@/lib/pricing";
import {
  checkRateLimit,
  getClientIp,
  jsonNoStore,
  readBoundedJson,
  verifySameOrigin,
} from "@/lib/security";
import { buildSeedCatalogWithCosting, SEED_STORE_SETTINGS } from "@/lib/seed-data";
import { getActiveCutoffSchedule } from "@/lib/time";
import { generateTrackingToken, hashTrackingToken } from "@/lib/tracking-token";
import type {
  DeliveryZoneId,
  DishMode,
  MenuItem,
  OrderItem,
  StoreSettings,
} from "@/types";

interface CreateOrderLineInput {
  dishId: string;
  mode: DishMode;
  qty: number;
  excludedIngredientIds?: string[];
  addOnIds?: string[];
}

interface CreateOrderBody {
  customer: {
    name: string;
    phone: string;
    houseAddress?: string;
    subdivision?: string;
    landmarkNotes?: string;
    location?: {
      lat?: unknown;
      lng?: unknown;
      accuracyMeters?: unknown;
    };
  };
  paymentMethod?: "qrph" | "cod";
  guestCheckout?: boolean;
  items: CreateOrderLineInput[];
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Barangay Silangan East/West split runs roughly along Langka St. (~121.1345° E).
 * Used only when the customer shares GPS without explicitly picking a subdivision.
 */
function inferZoneFromCoordinates(
  settings: StoreSettings,
  lng: number
): { zone: DeliveryZoneId; deliveryWindow: string; label: string } {
  if (lng >= 121.1345) {
    return {
      zone: "east",
      deliveryWindow: settings.deliveryZones.east.window,
      label: "GPS Pin — Silangan East",
    };
  }
  return {
    zone: "west",
    deliveryWindow: settings.deliveryZones.west.window,
    label: "GPS Pin — Silangan West",
  };
}

function resolveZoneForSubdivision(
  settings: StoreSettings,
  subdivision: string
): { zone: DeliveryZoneId; deliveryWindow: string } | null {
  if (settings.deliveryZones.east.subdivisions.includes(subdivision)) {
    return { zone: "east", deliveryWindow: settings.deliveryZones.east.window };
  }
  if (settings.deliveryZones.west.subdivisions.includes(subdivision)) {
    return { zone: "west", deliveryWindow: settings.deliveryZones.west.window };
  }
  return null;
}

function methodNotAllowed() {
  return jsonNoStore({ error: "Method not allowed." }, 405, { Allow: "POST" });
}

export function GET() {
  return methodNotAllowed();
}
export function PUT() {
  return methodNotAllowed();
}
export function PATCH() {
  return methodNotAllowed();
}
export function DELETE() {
  return methodNotAllowed();
}

export async function POST(request: Request) {
  try {
    // 1. Strict same-origin enforcement (blocks external sites from calling this API)
    if (!verifySameOrigin(request)) {
      return jsonNoStore({ error: "Cross-origin requests are not permitted." }, 403);
    }

    // 2. Per-IP sliding-window rate limit (20 requests / 10 min)
    const ipLimit = checkRateLimit(`orders:ip:${getClientIp(request)}`, 20, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonNoStore(
        { error: "Too many checkout requests. Please wait a moment and try again." },
        429,
        { "Retry-After": String(ipLimit.retryAfterSec) }
      );
    }

    // 3. Enforce JSON Content-Type and 32 KB max payload size
    const parsed = await readBoundedJson<CreateOrderBody>(request, 32 * 1024);
    if (!parsed.ok) {
      return jsonNoStore({ error: parsed.error }, parsed.status);
    }
    const body = parsed.data;

    // 4. Authenticate via Firebase Auth Bearer ID token OR explicit Guest Checkout
    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const clientIp = getClientIp(request);

    const { db } = getFirebaseAdmin();
    let customerUid = "";
    let isGuest = false;

    if (token) {
      if (token.length > 8192) {
        return jsonNoStore({ error: "Invalid authentication token." }, 401);
      }
      try {
        const decoded = await verifyFirebaseIdToken(token);
        customerUid = decoded.uid;
      } catch (err) {
        console.warn(
          "[POST /api/orders] ID token verification failed:",
          err instanceof Error ? err.message : "unknown"
        );
        return jsonNoStore({ error: "Authentication expired. Please sign in again." }, 401);
      }

      const uidLimit = checkRateLimit(`orders:uid:${customerUid}`, 10, 10 * 60 * 1000);
      if (!uidLimit.allowed) {
        return jsonNoStore(
          { error: "Order rate limit reached. Please try again shortly." },
          429,
          { "Retry-After": String(uidLimit.retryAfterSec) }
        );
      }
    } else if (body?.guestCheckout === true) {
      const guestLimit = checkRateLimit(`orders:guest:${clientIp}`, 8, 10 * 60 * 1000);
      if (!guestLimit.allowed) {
        return jsonNoStore(
          { error: "Guest order limit reached. Please sign in or wait a few minutes." },
          429,
          { "Retry-After": String(guestLimit.retryAfterSec) }
        );
      }
      isGuest = true;
      customerUid = `guest_${randomBytes(8).toString("hex")}`;
    } else {
      return jsonNoStore(
        { error: "Sign in with Google or choose Continue as Guest to place your order." },
        401
      );
    }

    const customerName = String(body?.customer?.name ?? "").trim();
    const customerPhone = String(body?.customer?.phone ?? "").trim();
    const rawHouseAddress = String(body?.customer?.houseAddress ?? "").trim();
    const rawSubdivision = String(body?.customer?.subdivision ?? "").trim();
    const landmarkNotes = String(body?.customer?.landmarkNotes ?? "").trim().slice(0, 300);

    let customerLocation: { lat: number; lng: number; accuracyMeters?: number } | undefined;
    if (body?.customer?.location && typeof body.customer.location === "object") {
      const lat = Number(body.customer.location.lat);
      const lng = Number(body.customer.location.lng);
      const rawAcc = body.customer.location.accuracyMeters;
      const accuracyMeters =
        rawAcc !== undefined && rawAcc !== null ? Number(rawAcc) : undefined;
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
      ) {
        customerLocation = {
          lat: Math.round(lat * 1_000_000) / 1_000_000,
          lng: Math.round(lng * 1_000_000) / 1_000_000,
          ...(accuracyMeters !== undefined &&
          Number.isFinite(accuracyMeters) &&
          accuracyMeters >= 0 &&
          accuracyMeters <= 50_000
            ? { accuracyMeters: Math.round(accuracyMeters) }
            : {}),
        };
      }
    }

    const houseAddress =
      rawHouseAddress ||
      (customerLocation
        ? `GPS Pin: ${customerLocation.lat.toFixed(5)}, ${customerLocation.lng.toFixed(5)}`
        : "");

    if (
      !customerName ||
      customerName.length > 100 ||
      !customerPhone ||
      customerPhone.length > 30 ||
      !houseAddress ||
      houseAddress.length > 200 ||
      (!rawSubdivision && !customerLocation) ||
      rawSubdivision.length > 120
    ) {
      return jsonNoStore(
        {
          error:
            "Please provide your name, mobile number, and either share your GPS location or enter your Barangay Silangan address.",
        },
        400
      );
    }

    if (!Array.isArray(body?.items) || body.items.length === 0 || body.items.length > 30) {
      return jsonNoStore(
        { error: "Your basket must contain between 1 and 30 line items." },
        400
      );
    }

    const orderRef = db.collection(COLLECTIONS.ORDERS).doc();
    const seededCatalog = buildSeedCatalogWithCosting().menuItems;
    const seededById = new Map(seededCatalog.map((d) => [d.id, d]));

    const result = await db.runTransaction(async (tx) => {
      const settingsRef = db.collection(COLLECTIONS.SETTINGS).doc(DOC_IDS.STORE_SETTINGS);
      const settingsSnap = await tx.get(settingsRef);
      const settingsMissing = !settingsSnap.exists;
      const settings: StoreSettings = settingsSnap.exists
        ? (settingsSnap.data() as StoreSettings)
        : ({ ...SEED_STORE_SETTINGS, updatedAt: new Date().toISOString() } as StoreSettings);

      let resolvedZone = rawSubdivision
        ? resolveZoneForSubdivision(settings, rawSubdivision)
        : null;
      let subdivision = rawSubdivision;

      if (!resolvedZone && customerLocation) {
        const inferred = inferZoneFromCoordinates(settings, customerLocation.lng);
        resolvedZone = { zone: inferred.zone, deliveryWindow: inferred.deliveryWindow };
        subdivision = rawSubdivision || inferred.label;
      }

      if (!resolvedZone) {
        throw new Error("INVALID_SUBDIVISION");
      }

      const schedule = getActiveCutoffSchedule(settings.cutoffTimePht, new Date());

      const uniqueDishIds = [...new Set(body.items.map((i) => String(i.dishId)))];
      const dishSnaps = await Promise.all(
        uniqueDishIds.map((id) => tx.get(db.collection(COLLECTIONS.MENU_ITEMS).doc(id)))
      );

      const dishMap = new Map<string, MenuItem>();
      const missingSeedDishes = new Set<string>();
      for (let i = 0; i < uniqueDishIds.length; i++) {
        const id = uniqueDishIds[i]!;
        const snap = dishSnaps[i]!;
        if (snap.exists) {
          dishMap.set(snap.id, snap.data() as MenuItem);
        } else {
          const seeded = seededById.get(id);
          if (seeded) {
            dishMap.set(id, { ...seeded, updatedAt: new Date().toISOString() });
            missingSeedDishes.add(id);
          }
        }
      }

      const rtcDecrementMap = new Map<string, number>();
      const rteDecrementMap = new Map<string, number>();
      const authoritativeItems: OrderItem[] = [];
      let subtotal = 0;

      for (const line of body.items) {
        const qty = Number(line.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
          throw new Error("INVALID_QUANTITY");
        }
        const dish = dishMap.get(String(line.dishId));
        if (!dish) {
          throw new Error("DISH_NOT_FOUND");
        }

        if (line.mode === "rtc") {
          if (dish.modes.rtc.status !== "active") {
            throw new Error(`MODE_UNAVAILABLE:${dish.name} (Ready-to-Cook)`);
          }
          const nextDec = (rtcDecrementMap.get(dish.id) ?? 0) + qty;
          if (nextDec > dish.modes.rtc.remainingPieceSlots) {
            throw new Error(`INSUFFICIENT_SLOTS:${dish.name} (RTC)`);
          }
          rtcDecrementMap.set(dish.id, nextDec);

          const excludedIds = Array.isArray(line.excludedIngredientIds)
            ? [...new Set(line.excludedIngredientIds.slice(0, 25).map(String))]
            : [];
          const pricing = computeRtcUnitPricing(dish, excludedIds);
          const validExcludedIds = dish.ingredients
            .filter((ing) => ing.removable && excludedIds.includes(ing.ingredientId))
            .map((ing) => ing.ingredientId);
          const lineTotal = roundMoney(pricing.unitPrice * qty);
          subtotal += lineTotal;

          authoritativeItems.push({
            dishId: dish.id,
            dishName: dish.name,
            mode: "rtc",
            qty,
            unitPrice: pricing.unitPrice,
            excludedIngredientIds: validExcludedIds,
            excludedLabels: pricing.excludedLabels,
            addOnIds: [],
            addOnLabels: [],
            addOnsTotal: 0,
            lineTotal,
          });
        } else if (line.mode === "rte") {
          if (dish.modes.rte.status !== "active") {
            throw new Error(`MODE_UNAVAILABLE:${dish.name} (Ready-to-Eat)`);
          }
          const nextDec = (rteDecrementMap.get(dish.id) ?? 0) + qty;
          if (nextDec > dish.modes.rte.remainingPackSlots) {
            throw new Error(`INSUFFICIENT_SLOTS:${dish.name} (RTE)`);
          }
          rteDecrementMap.set(dish.id, nextDec);

          const addOnIdSet = new Set(
            Array.isArray(line.addOnIds) ? line.addOnIds.slice(0, 15).map(String) : []
          );
          const chosenAddOns = dish.modes.rte.addOns.filter((a) => addOnIdSet.has(a.id));
          const addOnsTotalPerUnit = roundMoney(
            chosenAddOns.reduce((sum, a) => sum + a.price, 0)
          );
          const unitPrice = dish.modes.rte.pricePerPack;
          const lineTotal = roundMoney((unitPrice + addOnsTotalPerUnit) * qty);
          subtotal += lineTotal;

          authoritativeItems.push({
            dishId: dish.id,
            dishName: dish.name,
            mode: "rte",
            qty,
            unitPrice,
            excludedIngredientIds: [],
            excludedLabels: [],
            addOnIds: chosenAddOns.map((a) => a.id),
            addOnLabels: chosenAddOns.map((a) => a.name),
            addOnsTotal: roundMoney(addOnsTotalPerUnit * qty),
            lineTotal,
          });
        } else {
          throw new Error("INVALID_MODE");
        }
      }

      const now = FieldValue.serverTimestamp();
      if (settingsMissing) {
        tx.set(settingsRef, {
          ...SEED_STORE_SETTINGS,
          updatedAt: now,
        });
      }

      for (const dishId of new Set([...rtcDecrementMap.keys(), ...rteDecrementMap.keys()])) {
        const dish = dishMap.get(dishId)!;
        const rtcDec = rtcDecrementMap.get(dishId) ?? 0;
        const rteDec = rteDecrementMap.get(dishId) ?? 0;
        if (missingSeedDishes.has(dishId)) {
          const seeded = seededById.get(dishId)!;
          tx.set(db.collection(COLLECTIONS.MENU_ITEMS).doc(dishId), {
            ...seeded,
            modes: {
              rtc: {
                ...seeded.modes.rtc,
                remainingPieceSlots: seeded.modes.rtc.remainingPieceSlots - rtcDec,
              },
              rte: {
                ...seeded.modes.rte,
                remainingPackSlots: seeded.modes.rte.remainingPackSlots - rteDec,
              },
            },
            updatedAt: now,
          });
        } else {
          const patch: Record<string, unknown> = { updatedAt: now };
          if (rtcDec > 0) {
            patch["modes.rtc.remainingPieceSlots"] = dish.modes.rtc.remainingPieceSlots - rtcDec;
          }
          if (rteDec > 0) {
            patch["modes.rte.remainingPackSlots"] = dish.modes.rte.remainingPackSlots - rteDec;
          }
          tx.update(db.collection(COLLECTIONS.MENU_ITEMS).doc(dishId), patch);
        }
      }

      const finalSubtotal = roundMoney(subtotal);
      const editableUntilTs = Timestamp.fromDate(schedule.cutoffDate);

      const paymentMethod = body.paymentMethod === "cod" ? "cod" : "qrph";
      const trackingToken = isGuest ? generateTrackingToken() : undefined;
      const trackingTokenHash = trackingToken ? hashTrackingToken(trackingToken) : undefined;

      tx.set(orderRef, {
        id: orderRef.id,
        customerUid,
        isGuest,
        ...(trackingTokenHash ? { trackingTokenHash } : {}),
        deliveryDate: schedule.deliveryDate,
        customer: {
          name: customerName,
          phone: customerPhone,
          houseAddress,
          subdivision,
          landmarkNotes,
          ...(customerLocation ? { location: customerLocation } : {}),
        },
        zone: resolvedZone.zone,
        deliveryWindow: resolvedZone.deliveryWindow,
        items: authoritativeItems,
        subtotal: finalSubtotal,
        payment: {
          method: paymentMethod,
          receiptUrl: "",
          ocrStatus: "pending",
          ocrConfidence: null,
          refNumber: null,
          extractedAmount: null,
        },
        fulfillmentStatus: "pending_payment",
        delivery: {},
        editableUntil: editableUntilTs,
        createdAt: now,
        updatedAt: now,
      });

      return {
        orderId: orderRef.id,
        ...(trackingToken ? { trackingToken } : {}),
        isGuest,
        subtotal: finalSubtotal,
        paymentMethod,
        deliveryDate: schedule.deliveryDate,
        zone: resolvedZone.zone,
        deliveryWindow: resolvedZone.deliveryWindow,
        editableUntil: schedule.cutoffDate.toISOString(),
      };
    });

    return jsonNoStore(result, 201);
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (code === "INVALID_SUBDIVISION") {
      return jsonNoStore({ error: "Selected subdivision is outside Barangay Silangan zones." }, 400);
    }
    if (code === "INVALID_QUANTITY" || code === "INVALID_MODE" || code === "DISH_NOT_FOUND") {
      return jsonNoStore({ error: "One or more basket items are invalid." }, 400);
    }
    if (code.startsWith("MODE_UNAVAILABLE:") || code.startsWith("INSUFFICIENT_SLOTS:")) {
      return jsonNoStore({ error: code.split(":")[1] || "Item currently unavailable." }, 409);
    }
    // Never leak internal server/Firebase errors to API clients
    console.error("[POST /api/orders] internal error:", code);
    return jsonNoStore({ error: "Unable to process order right now. Please try again." }, 500);
  }
}
