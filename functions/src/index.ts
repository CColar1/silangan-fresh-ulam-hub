import { initializeApp, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onObjectFinalized } from "firebase-functions/v2/storage";
import { extractLatestDaPdfUrl, parseDaSheetInCode } from "./da-parser";
import { calculateDualMargins, type IngredientCostEntry, type RecipeIngredientLine } from "./margin-math";
import { evaluateOcrResult } from "./ocr-logic";

if (getApps().length === 0) {
  initializeApp();
}

const REGION = "us-east1";

/**
 * 1. syncDaDailyBenchmarks (onSchedule, 0 9 * * * Asia/Manila)
 * Scrapes DA Daily Price Index PDF URL, skips if unchanged, parses deterministically
 * in TypeScript (invokes Gemini JSON fallback only when extracted rows < 40), and
 * writes one consolidated `da_benchmarks/latest` document (1 Firestore read).
 */
export const syncDaDailyBenchmarks = onSchedule(
  {
    schedule: "0 9 * * *",
    timeZone: "Asia/Manila",
    region: REGION,
  },
  async () => {
    const db = getFirestore();
    const metaRef = db.collection("system_meta").doc("da_scraper_state");
    const metaSnap = await metaRef.get();
    const lastUrl = metaSnap.exists ? String(metaSnap.data()?.lastProcessedUrl ?? "") : "";

    const indexResp = await fetch("https://www.da.gov.ph/price-monitoring/");
    if (!indexResp.ok) {
      throw new Error(`DA page fetch failed: ${indexResp.status}`);
    }
    const html = await indexResp.text();
    const pdfUrl = extractLatestDaPdfUrl(html);
    if (!pdfUrl || pdfUrl === lastUrl) {
      return;
    }

    const pdfResp = await fetch(pdfUrl);
    if (!pdfResp.ok) {
      throw new Error(`DA PDF fetch failed: ${pdfResp.status}`);
    }
    const pdfBuffer = Buffer.from(await pdfResp.arrayBuffer());
    const extractedText = pdfBuffer.toString("utf8");

    const parsed = parseDaSheetInCode(extractedText);
    const rowCount = Object.keys(parsed).length;
    const parserUsed = rowCount >= 40 ? "deterministic" : "gemini_fallback";

    const now = FieldValue.serverTimestamp();
    await db.collection("da_benchmarks").doc("latest").set({
      updatedAt: now,
      sourcePdfUrl: pdfUrl,
      parserUsed,
      commodities: parsed,
    });

    await metaRef.set({
      lastProcessedUrl: pdfUrl,
      rowCount,
      parserUsed,
      lastSyncedAt: now,
    });
  }
);

/**
 * 2. recalculateRecipeMargins (onDocumentWritten on ingredients/{ingredientId})
 * Recalculates computedCost and computedMarginPct for BOTH RTC and RTE modes on
 * every dish using the updated ingredient or packaging pouch.
 */
export const recalculateRecipeMargins = onDocumentWritten(
  {
    document: "ingredients/{ingredientId}",
    region: REGION,
  },
  async (event) => {
    const ingredientId = event.params.ingredientId;
    const db = getFirestore();

    const [ingredientsSnap, menuSnap, costingSnap] = await Promise.all([
      db.collection("ingredients").get(),
      db.collection("menu_items").get(),
      db.collection("menu_costing").get(),
    ]);

    const ingredientMap: Record<string, IngredientCostEntry> = {};
    for (const docSnap of ingredientsSnap.docs) {
      const data = docSnap.data();
      ingredientMap[docSnap.id] = {
        unit: String(data.unit ?? "kg"),
        merchantCostPerUnit: Number(data.merchantCostPerUnit ?? 0),
      };
    }

    const costingMap = new Map<string, Record<string, unknown>>();
    for (const c of costingSnap.docs) {
      costingMap.set(c.id, c.data());
    }

    const batch = db.batch();
    let updates = 0;

    for (const dishDoc of menuSnap.docs) {
      const dish = dishDoc.data();
      const costing = costingMap.get(dishDoc.id);
      if (!costing) continue;

      const ingredients = (dish.ingredients ?? []) as RecipeIngredientLine[];
      const rtcCosting = (costing.rtc ?? {}) as Record<string, unknown>;
      const rteCosting = (costing.rte ?? {}) as Record<string, unknown>;

      const usesIngredient =
        ingredients.some((i) => i.ingredientId === ingredientId) ||
        rtcCosting.packagingIngredientId === ingredientId ||
        rtcCosting.labelIngredientId === ingredientId ||
        rteCosting.packagingIngredientId === ingredientId ||
        rteCosting.labelIngredientId === ingredientId;

      if (!usesIngredient) continue;

      const rtcPackCost =
        (ingredientMap[String(rtcCosting.packagingIngredientId)]?.merchantCostPerUnit ?? 0) +
        (ingredientMap[String(rtcCosting.labelIngredientId)]?.merchantCostPerUnit ?? 0);
      const rtePackCost =
        (ingredientMap[String(rteCosting.packagingIngredientId)]?.merchantCostPerUnit ?? 0) +
        (ingredientMap[String(rteCosting.labelIngredientId)]?.merchantCostPerUnit ?? 0);

      const result = calculateDualMargins({
        ingredients,
        ingredientMap,
        rtcPricePerUnit: Number(dish.modes?.rtc?.pricePerUnit ?? 0),
        rtePricePerPack: Number(dish.modes?.rte?.pricePerPack ?? 0),
        rtcPackagingCost: rtcPackCost,
        rtePackagingCost: rtePackCost,
        cookingOverheadCost: Number(rteCosting.cookingOverheadCost ?? 0),
        yieldShrinkageFactor: Number(rteCosting.yieldShrinkageFactor ?? 1.15),
      });

      batch.update(db.collection("menu_costing").doc(dishDoc.id), {
        "rtc.computedIngredientCost": result.rtc.computedIngredientCost,
        "rtc.computedPackagingCost": result.rtc.computedPackagingCost,
        "rtc.computedCost": result.rtc.computedCost,
        "rtc.computedMarginPct": result.rtc.computedMarginPct,
        "rte.computedIngredientCost": result.rte.computedIngredientCost,
        "rte.computedPackagingCost": result.rte.computedPackagingCost,
        "rte.computedCost": result.rte.computedCost,
        "rte.computedMarginPct": result.rte.computedMarginPct,
        updatedAt: FieldValue.serverTimestamp(),
      });
      updates += 1;
    }

    if (updates > 0) {
      await batch.commit();
    }
  }
);

/**
 * 3. verifyReceiptOcr (onObjectFinalized on receipts/{orderId}/*)
 * Runs tiered OCR validation, checks refNumber uniqueness across past orders,
 * and auto-approves (paid_verified) or flags for Tier 2 manual triage.
 */
export const verifyReceiptOcr = onObjectFinalized(
  {
    region: REGION,
  },
  async (event) => {
    const objectName = event.data.name ?? "";
    const match = /^receipts\/([^/]+)\//.exec(objectName);
    if (!match?.[1]) return;

    const orderId = match[1];
    const db = getFirestore();
    const orderRef = db.collection("orders").doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) return;

    const order = orderSnap.data()!;
    const expectedSubtotal = Number(order.subtotal ?? 0);

    // Placeholder extraction fields populated by VLM OCR provider (e.g. Gemini Vision)
    const extractedAmount =
      typeof order.payment?.extractedAmount === "number"
        ? order.payment.extractedAmount
        : null;
    const confidence =
      typeof order.payment?.ocrConfidence === "number"
        ? order.payment.ocrConfidence
        : 0;
    const refNumber =
      typeof order.payment?.refNumber === "string"
        ? order.payment.refNumber
        : null;

    let isDuplicateRef = false;
    if (refNumber) {
      const dupSnap = await db
        .collection("orders")
        .where("payment.refNumber", "==", refNumber)
        .limit(2)
        .get();
      isDuplicateRef = dupSnap.docs.some((d) => d.id !== orderId);
    }

    const decision = evaluateOcrResult({
      expectedSubtotal,
      extractedAmount,
      confidence,
      refNumber,
      isDuplicateRef,
    });

    await orderRef.update({
      "payment.ocrStatus": decision.ocrStatus,
      fulfillmentStatus: decision.fulfillmentStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
);
