import { NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { computeRtcUnitPricing } from "@/lib/pricing";
import { getActiveCutoffSchedule } from "@/lib/time";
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
    houseAddress: string;
    subdivision: string;
    landmarkNotes?: string;
  };
  items: CreateOrderLineInput[];
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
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

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return NextResponse.json(
        { error: "Sign in is required to place an order." },
        { status: 401 }
      );
    }

    const { auth, db } = getFirebaseAdmin();
    const decoded = await auth.verifyIdToken(token);
    const body = (await request.json()) as CreateOrderBody;

    const customerName = body?.customer?.name?.trim() ?? "";
    const customerPhone = body?.customer?.phone?.trim() ?? "";
    const houseAddress = body?.customer?.houseAddress?.trim() ?? "";
    const subdivision = body?.customer?.subdivision?.trim() ?? "";
    const landmarkNotes = (body?.customer?.landmarkNotes ?? "").trim().slice(0, 300);

    if (!customerName || !customerPhone || !houseAddress || !subdivision) {
      return NextResponse.json(
        { error: "Please complete name, mobile number, house address, and subdivision." },
        { status: 400 }
      );
    }

    if (!Array.isArray(body?.items) || body.items.length === 0 || body.items.length > 30) {
      return NextResponse.json(
        { error: "Your basket must contain between 1 and 30 line items." },
        { status: 400 }
      );
    }

    const orderRef = db.collection(COLLECTIONS.ORDERS).doc();

    const result = await db.runTransaction(async (tx) => {
      const settingsRef = db.collection(COLLECTIONS.SETTINGS).doc(DOC_IDS.STORE_SETTINGS);
      const settingsSnap = await tx.get(settingsRef);
      if (!settingsSnap.exists) {
        throw new Error("STORE_NOT_CONFIGURED");
      }
      const settings = settingsSnap.data() as StoreSettings;

      const resolvedZone = resolveZoneForSubdivision(settings, subdivision);
      if (!resolvedZone) {
        throw new Error("INVALID_SUBDIVISION");
      }

      const schedule = getActiveCutoffSchedule(settings.cutoffTimePht, new Date());

      // Deduplicate Firestore dish reads inside the transaction
      const uniqueDishIds = [...new Set(body.items.map((i) => String(i.dishId)))];
      const dishSnaps = await Promise.all(
        uniqueDishIds.map((id) => tx.get(db.collection(COLLECTIONS.MENU_ITEMS).doc(id)))
      );

      const dishMap = new Map<string, MenuItem>();
      for (const snap of dishSnaps) {
        if (snap.exists) {
          dishMap.set(snap.id, snap.data() as MenuItem);
        }
      }

      // Track slot decrements per dish & mode so multiple lines of the same dish deduct accurately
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
          throw new Error(`DISH_NOT_FOUND:${line.dishId}`);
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
            ? [...new Set(line.excludedIngredientIds.map(String))]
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
            Array.isArray(line.addOnIds) ? line.addOnIds.map(String) : []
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

      // Apply atomic slot decrements
      const now = FieldValue.serverTimestamp();
      for (const dishId of new Set([...rtcDecrementMap.keys(), ...rteDecrementMap.keys()])) {
        const dish = dishMap.get(dishId)!;
        const rtcDec = rtcDecrementMap.get(dishId) ?? 0;
        const rteDec = rteDecrementMap.get(dishId) ?? 0;
        const patch: Record<string, unknown> = { updatedAt: now };
        if (rtcDec > 0) {
          patch["modes.rtc.remainingPieceSlots"] = dish.modes.rtc.remainingPieceSlots - rtcDec;
        }
        if (rteDec > 0) {
          patch["modes.rte.remainingPackSlots"] = dish.modes.rte.remainingPackSlots - rteDec;
        }
        tx.update(db.collection(COLLECTIONS.MENU_ITEMS).doc(dishId), patch);
      }

      const finalSubtotal = roundMoney(subtotal);
      const editableUntilTs = Timestamp.fromDate(schedule.cutoffDate);

      tx.set(orderRef, {
        id: orderRef.id,
        customerUid: decoded.uid,
        deliveryDate: schedule.deliveryDate,
        customer: {
          name: customerName.slice(0, 100),
          phone: customerPhone.slice(0, 30),
          houseAddress: houseAddress.slice(0, 200),
          subdivision: subdivision.slice(0, 120),
          landmarkNotes,
        },
        zone: resolvedZone.zone,
        deliveryWindow: resolvedZone.deliveryWindow,
        items: authoritativeItems,
        subtotal: finalSubtotal,
        payment: {
          method: "qrph",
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
        subtotal: finalSubtotal,
        deliveryDate: schedule.deliveryDate,
        zone: resolvedZone.zone,
        deliveryWindow: resolvedZone.deliveryWindow,
        editableUntil: schedule.cutoffDate.toISOString(),
      };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create order.";
    if (
      message.startsWith("INVALID_") ||
      message.startsWith("DISH_NOT_FOUND:") ||
      message.startsWith("MODE_UNAVAILABLE:") ||
      message.startsWith("INSUFFICIENT_SLOTS:")
    ) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
