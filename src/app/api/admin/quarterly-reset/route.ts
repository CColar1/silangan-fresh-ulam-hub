import { FieldValue } from "firebase-admin/firestore";
import { isBootstrappedOwnerEmail } from "@/lib/admin-emails";
import { getFirebaseAdmin, verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import {
  checkRateLimit,
  getClientIp,
  jsonNoStore,
  readBoundedJson,
  verifySameOrigin,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_DOC_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const VALID_QUARTER_KEY_RE = /^(\d{4}-Q[1-4]|MANUAL_CLEAN_SLATE)$/;

interface QuarterlyResetPayload {
  approved?: boolean;
  exportedConfirmed?: boolean;
  quarterKey?: string;
  orderIds?: unknown[];
  stopIds?: unknown[];
  resetMenuSlots?: boolean;
  enabled?: boolean;
}

export async function POST(request: Request) {
  try {
    if (!verifySameOrigin(request)) {
      return jsonNoStore({ error: "Cross-origin requests are not allowed." }, 403);
    }

    const ipLimit = checkRateLimit(`admin-reset:ip:${getClientIp(request)}`, 10, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonNoStore(
        { error: "Too many reset requests. Please wait a few minutes." },
        429,
        { "Retry-After": String(ipLimit.retryAfterSec) }
      );
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token || token.length > 8192) {
      return jsonNoStore({ error: "Admin sign-in is required." }, 401);
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(token);
    } catch {
      return jsonNoStore({ error: "Session expired. Please sign in again." }, 401);
    }

    const { db } = getFirebaseAdmin();

    // Verify admin privileges strictly on the server
    const isBootstrappedOwner =
      isBootstrappedOwnerEmail(decoded.email) && decoded.email_verified === true;
    let isAdmin = isBootstrappedOwner;
    if (!isAdmin) {
      const userSnap = await db.collection(COLLECTIONS.USERS).doc(decoded.uid).get();
      if (userSnap.exists) {
        const u = userSnap.data() as Record<string, unknown>;
        isAdmin = u.active === true && u.role === "admin";
      }
    }

    if (!isAdmin) {
      return jsonNoStore({ error: "Only the store owner or admin can run a clean slate." }, 403);
    }

    const parsed = await readBoundedJson<QuarterlyResetPayload>(request, 512 * 1024);
    if (!parsed.ok) {
      return jsonNoStore({ error: parsed.error }, parsed.status);
    }

    const body = parsed.data;
    if (body.approved !== true || body.exportedConfirmed !== true) {
      return jsonNoStore(
        { error: "Explicit owner approval and report export confirmation are required before deleting records." },
        400
      );
    }

    const quarterKey = String(body.quarterKey ?? "").trim();
    if (!VALID_QUARTER_KEY_RE.test(quarterKey)) {
      return jsonNoStore({ error: "Invalid quarter identifier." }, 400);
    }

    const rawOrderIds = Array.isArray(body.orderIds) ? body.orderIds : [];
    const rawStopIds = Array.isArray(body.stopIds) ? body.stopIds : [];

    if (rawOrderIds.length > 5000 || rawStopIds.length > 5000) {
      return jsonNoStore({ error: "Too many records in a single batch (max 5,000)." }, 400);
    }

    const orderIds = [...new Set(rawOrderIds.map((v) => String(v ?? "").trim()))].filter((id) =>
      VALID_DOC_ID_RE.test(id)
    );
    const stopIds = [...new Set(rawStopIds.map((v) => String(v ?? "").trim()))].filter((id) =>
      VALID_DOC_ID_RE.test(id)
    );

    // Delete ONLY the exact exported orders and delivery stops in chunks of 400
    const deleteRefs = [
      ...orderIds.map((id) => db.collection(COLLECTIONS.ORDERS).doc(id)),
      ...stopIds.map((id) => db.collection(COLLECTIONS.DELIVERY_STOPS).doc(id)),
    ];

    const BATCH_LIMIT = 400;
    for (let i = 0; i < deleteRefs.length; i += BATCH_LIMIT) {
      const chunk = deleteRefs.slice(i, i + BATCH_LIMIT);
      const batch = db.batch();
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    // Optionally reset daily menu remaining slots back to daily caps for a clean slate
    let slotsResetCount = 0;
    if (body.resetMenuSlots === true) {
      const menuSnap = await db.collection(COLLECTIONS.MENU_ITEMS).get();
      if (!menuSnap.empty) {
        const batch = db.batch();
        for (const docSnap of menuSnap.docs) {
          const data = docSnap.data() as Record<string, unknown>;
          const modes = (data.modes ?? {}) as Record<string, Record<string, unknown>>;
          const rtcCap = Number(modes.rtc?.dailyPieceCap ?? 20);
          const rteCap = Number(modes.rte?.dailyPackCap ?? 15);
          batch.update(docSnap.ref, {
            "modes.rtc.remainingPieceSlots": rtcCap,
            "modes.rte.remainingPackSlots": rteCap,
            updatedAt: FieldValue.serverTimestamp(),
          });
          slotsResetCount += 1;
        }
        await batch.commit();
      }
    }

    // Record quarterly rollover audit state in system_meta/quarterly_rollover
    const metaRef = db.collection(COLLECTIONS.SYSTEM_META).doc(DOC_IDS.QUARTERLY_ROLLOVER);
    const existingMetaSnap = await metaRef.get();
    const existingMeta = existingMetaSnap.exists
      ? (existingMetaSnap.data() as Record<string, unknown>)
      : {};

    const nextEnabled =
      typeof body.enabled === "boolean"
        ? body.enabled
        : typeof existingMeta.enabled === "boolean"
          ? existingMeta.enabled
          : true;

    const nextCompletedQuarter =
      quarterKey === "MANUAL_CLEAN_SLATE"
        ? String(existingMeta.lastCompletedQuarter ?? "")
        : quarterKey;

    await metaRef.set({
      enabled: nextEnabled,
      lastCompletedQuarter: nextCompletedQuarter,
      lastDismissedQuarter: String(existingMeta.lastDismissedQuarter ?? ""),
      lastDeletedOrdersCount: orderIds.length,
      lastDeletedStopsCount: stopIds.length,
      lastExportedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return jsonNoStore({
      ok: true,
      quarterKey,
      deletedOrdersCount: orderIds.length,
      deletedStopsCount: stopIds.length,
      slotsResetCount,
    });
  } catch (err) {
    console.error("[POST /api/admin/quarterly-reset] error:", err);
    return jsonNoStore(
      { error: "Failed to complete clean-slate reset. Your exported files are safe on your device." },
      500
    );
  }
}
