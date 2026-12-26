import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { createWorker } from "tesseract.js";
import { isBootstrappedOwnerEmail } from "@/lib/admin-emails";
import { getFirebaseAdmin, verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { evaluateOcrResult, normalizeRefNumber } from "@/lib/ocr-logic";
import { hasHubTabAccess, isUserRole } from "@/lib/rbac";
import { parseReceiptText, type ParsedReceiptFields } from "@/lib/receipt-text-parser";
import { checkRateLimit, getClientIp, jsonNoStore, verifySameOrigin } from "@/lib/security";
import { verifyTrackingToken } from "@/lib/tracking-token";
import type { OcrProvider, StoreSettings } from "@/types";

export const runtime = "nodejs";

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // 5 MB

function methodNotAllowed() {
  return jsonNoStore({ error: "Method not allowed." }, 405, { Allow: "POST" });
}
export const GET = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;

async function runTesseractOcr(
  imageBuffer: Buffer,
  userHintRefNumber?: string | null
): Promise<ParsedReceiptFields> {
  const worker = await createWorker("eng", 1, { cachePath: "/tmp" });
  try {
    const result = await worker.recognize(imageBuffer);
    return parseReceiptText(
      result.data.text ?? "",
      result.data.confidence ?? 0,
      userHintRefNumber
    );
  } finally {
    await worker.terminate();
  }
}

async function runGeminiFlashLiteFallback(
  imageBuffer: Buffer,
  mimeType: string,
  expectedSubtotal: number,
  expectedRecipient: string
): Promise<ParsedReceiptFields | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const endpoint =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent";

  const prompt = [
    "Extract payment receipt details from this Philippine e-wallet or bank transfer screenshot (GCash, Maya, InstaPay, SeaBank, GoTyme, BPI, UnionBank).",
    `Expected amount: PHP ${expectedSubtotal.toFixed(2)}. Expected recipient: ${expectedRecipient}.`,
    'Return ONLY strict JSON matching: {"extractedAmount": number|null, "refNumber": string|null, "extractedRecipient": string|null, "receiptTimestampIso": string|null, "confidence": number}.',
    "confidence must be between 0 and 1 reflecting how clearly legible the amount, refNumber, and recipient are.",
  ].join(" ");

  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: imageBuffer.toString("base64"),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!resp.ok) {
    console.error("[OCR Gemini fallback] HTTP error:", resp.status);
    return null;
  }

  const payload = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawJson = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) return null;

  try {
    const parsed = JSON.parse(rawJson) as Partial<ParsedReceiptFields>;
    const rawAmount = parsed.extractedAmount;
    const extractedAmount =
      typeof rawAmount === "number" && Number.isFinite(rawAmount) && rawAmount >= 0 && rawAmount <= 500000
        ? Math.round(rawAmount * 100) / 100
        : null;
    const rawConf = parsed.confidence;
    const confidence =
      typeof rawConf === "number" && Number.isFinite(rawConf)
        ? Math.max(0, Math.min(1, Math.round(rawConf * 100) / 100))
        : 0;
    const normalized = normalizeRefNumber(parsed.refNumber);
    return {
      extractedAmount,
      refNumber: normalized ? normalized.slice(0, 100) : null,
      extractedRecipient:
        typeof parsed.extractedRecipient === "string"
          ? parsed.extractedRecipient.trim().slice(0, 120) || null
          : null,
      receiptTimestampIso:
        typeof parsed.receiptTimestampIso === "string"
          ? parsed.receiptTimestampIso.trim().slice(0, 60) || null
          : null,
      confidence,
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    // 1. Strict same-origin enforcement
    if (!verifySameOrigin(request)) {
      return jsonNoStore({ error: "Cross-origin requests are not permitted." }, 403);
    }

    // 2. Per-IP rate limit (15 requests / 10 min)
    const ipLimit = checkRateLimit(`ocr:ip:${getClientIp(request)}`, 15, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonNoStore(
        { error: "Too many receipt verification attempts. Please wait a moment." },
        429,
        { "Retry-After": String(ipLimit.retryAfterSec) }
      );
    }

    // 3. Parse multipart form-data first so we can authorize via Bearer ID token OR guest trackingToken
    const formData = await request.formData();
    const orderId = String(formData.get("orderId") ?? "").trim();
    const refNumberHint = String(formData.get("refNumberHint") ?? "").trim().slice(0, 60);
    const trackingToken = String(formData.get("trackingToken") ?? "").trim();
    const receiptFile = formData.get("receipt");

    if (!orderId || orderId.length > 100 || !/^[A-Za-z0-9_-]+$/.test(orderId)) {
      return jsonNoStore({ error: "Invalid order ID." }, 400);
    }
    if (!(receiptFile instanceof File)) {
      return jsonNoStore({ error: "Please attach a receipt image file." }, 400);
    }
    const ALLOWED_RECEIPT_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!ALLOWED_RECEIPT_MIMES.has(receiptFile.type.toLowerCase())) {
      return jsonNoStore({ error: "Receipt must be a JPG, PNG, or WebP image." }, 415);
    }
    if (receiptFile.size === 0 || receiptFile.size > MAX_RECEIPT_BYTES) {
      return jsonNoStore({ error: "Receipt image must be smaller than 5 MB." }, 413);
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    const { db, storage } = getFirebaseAdmin();

    // 4. Verify order exists and caller owns it (Firebase user, admin, or valid guest trackingToken)
    const orderRef = db.collection(COLLECTIONS.ORDERS).doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return jsonNoStore({ error: "Order not found." }, 404);
    }

    const order = orderSnap.data()!;
    let isAdminClaim = false;
    let rateLimitActorKey = `guest:${orderId}`;

    if (token && token.length <= 8192) {
      let decoded;
      try {
        decoded = await verifyFirebaseIdToken(token);
      } catch (err) {
        console.warn(
          "[POST /api/ocr/verify] ID token verification failed:",
          err instanceof Error ? err.message : "unknown"
        );
        return jsonNoStore({ error: "Authentication expired. Please sign in again." }, 401);
      }
      rateLimitActorKey = `uid:${decoded.uid}`;
      isAdminClaim = isBootstrappedOwnerEmail(decoded.email) && decoded.email_verified === true;
      if (!isAdminClaim) {
        const userDoc = await db.collection(COLLECTIONS.USERS).doc(decoded.uid).get();
        const userData = userDoc.exists ? (userDoc.data() as Record<string, unknown>) : null;
        if (userData?.active === true && isUserRole(userData.role)) {
          isAdminClaim = hasHubTabAccess(
            userData.role,
            "ocr",
            Array.isArray(userData.allowedHubTabs) ? (userData.allowedHubTabs as string[]) : null
          );
        }
      }
      if (order.customerUid !== decoded.uid && !isAdminClaim) {
        return jsonNoStore({ error: "Not authorized to verify this order." }, 403);
      }
    } else if (
      trackingToken &&
      verifyTrackingToken(trackingToken, order.trackingTokenHash as string | undefined)
    ) {
      rateLimitActorKey = `guest:${orderId}`;
    } else {
      return jsonNoStore({ error: "Sign in or a valid order tracking token is required to verify a receipt." }, 401);
    }

    // 5. Per-actor rate limit (10 requests / 10 min)
    const uidLimit = checkRateLimit(`ocr:${rateLimitActorKey}`, 10, 10 * 60 * 1000);
    if (!uidLimit.allowed) {
      return jsonNoStore(
        { error: "Receipt verification rate limit reached. Please try again shortly." },
        429,
        { "Retry-After": String(uidLimit.retryAfterSec) }
      );
    }

    if (
      !isAdminClaim &&
      (typeof order.editableUntil?.toMillis !== "function" ||
        Date.now() > order.editableUntil.toMillis())
    ) {
      return jsonNoStore({ error: "Order cutoff window has passed." }, 409);
    }

    if (
      order.fulfillmentStatus !== "pending_payment" ||
      order.payment?.ocrStatus === "approved" ||
      order.payment?.ocrStatus === "auto_approved"
    ) {
      return jsonNoStore({ error: "Order payment is already finalized." }, 409);
    }

    if (
      !isAdminClaim &&
      order.payment?.ocrStatus &&
      !["pending", "rejected"].includes(order.payment.ocrStatus)
    ) {
      return jsonNoStore({ error: "Receipt is already under review." }, 409);
    }

    const settingsSnap = await db.collection(COLLECTIONS.SETTINGS).doc(DOC_IDS.STORE_SETTINGS).get();
    const settings = settingsSnap.exists ? (settingsSnap.data() as StoreSettings) : null;
    const expectedRecipient = settings?.qrPhAccountName ?? "";
    const expectedSubtotal = Number(order.subtotal ?? 0);

    const imageBuffer = Buffer.from(await receiptFile.arrayBuffer());

    // 7. HYBRID STEP 1: Free local Tesseract.js OCR
    let extracted: ParsedReceiptFields;
    let ocrProvider: OcrProvider = "tesseract";
    try {
      extracted = await runTesseractOcr(imageBuffer, refNumberHint || null);
    } catch (tessErr) {
      console.error("[OCR Tesseract] error:", tessErr instanceof Error ? tessErr.message : tessErr);
      extracted = {
        extractedAmount: null,
        refNumber: normalizeRefNumber(refNumberHint),
        extractedRecipient: null,
        receiptTimestampIso: null,
        confidence: 0,
      };
    }

    // 8. HYBRID STEP 2: Call Gemini 2.5 Flash-Lite ONLY if Tesseract is unsure or incomplete
    const needsAiFallback =
      !extracted.refNumber ||
      extracted.extractedAmount === null ||
      (expectedRecipient && !extracted.extractedRecipient) ||
      extracted.confidence < 0.85;

    if (needsAiFallback && process.env.GEMINI_API_KEY?.trim()) {
      const geminiResult = await runGeminiFlashLiteFallback(
        imageBuffer,
        receiptFile.type,
        expectedSubtotal,
        expectedRecipient
      );
      if (geminiResult) {
        extracted = {
          ...geminiResult,
          refNumber: geminiResult.refNumber || extracted.refNumber || normalizeRefNumber(refNumberHint),
        };
        ocrProvider = "gemini_flash_lite";
      }
    }

    // 9. Duplicate reference check in Firestore (normalized)
    const normalizedRef = normalizeRefNumber(extracted.refNumber);
    let isDuplicateRef = false;
    if (normalizedRef) {
      const [normSnap, rawSnap] = await Promise.all([
        db
          .collection(COLLECTIONS.ORDERS)
          .where("payment.refNumberNormalized", "==", normalizedRef)
          .limit(2)
          .get(),
        db
          .collection(COLLECTIONS.ORDERS)
          .where("payment.refNumber", "==", normalizedRef)
          .limit(2)
          .get(),
      ]);
      isDuplicateRef =
        normSnap.docs.some((d) => d.id !== orderId) ||
        rawSnap.docs.some((d) => d.id !== orderId);
    }

    // 10. Evaluate hardened 6-gate Tier 1 / Tier 2 decision
    const createdAtIso =
      typeof order.createdAt?.toDate === "function"
        ? order.createdAt.toDate().toISOString()
        : new Date().toISOString();

    const decision = evaluateOcrResult({
      expectedSubtotal,
      extractedAmount: extracted.extractedAmount,
      confidence: extracted.confidence,
      refNumber: normalizedRef,
      isDuplicateRef,
      expectedRecipientName: expectedRecipient || null,
      extractedRecipient: extracted.extractedRecipient,
      receiptTimestampIso: extracted.receiptTimestampIso,
      orderCreatedAtIso: createdAtIso,
    });

    // 11. Best-effort Admin Storage upload so retries update the receipt shown in /admin
    let uploadedReceiptUrl: string | null = null;
    try {
      const bucket = storage.bucket();
      const bucketName = bucket.name;
      if (bucketName) {
        const mime = receiptFile.type.toLowerCase();
        const safeExt = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
        const filePath = `receipts/${orderId}/${Date.now()}-receipt.${safeExt}`;
        const downloadToken = randomUUID();
        await bucket.file(filePath).save(imageBuffer, {
          resumable: false,
          metadata: {
            contentType: receiptFile.type,
            metadata: { firebaseStorageDownloadTokens: downloadToken },
          },
        });
        uploadedReceiptUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(filePath)}?alt=media&token=${downloadToken}`;
      }
    } catch (storageErr) {
      console.warn(
        "[POST /api/ocr/verify] storage upload skipped:",
        storageErr instanceof Error ? storageErr.message : storageErr
      );
    }

    // 12. Clamp all OCR values to firestore.rules isValidOrderPayment bounds and persist
    const safeConfidence =
      typeof extracted.confidence === "number" && Number.isFinite(extracted.confidence)
        ? Math.max(0, Math.min(1, Math.round(extracted.confidence * 100) / 100))
        : 0;
    const safeAmount =
      typeof extracted.extractedAmount === "number" &&
      Number.isFinite(extracted.extractedAmount) &&
      extracted.extractedAmount >= 0 &&
      extracted.extractedAmount <= 500000
        ? Math.round(extracted.extractedAmount * 100) / 100
        : null;
    const safeRef = extracted.refNumber ? String(extracted.refNumber).slice(0, 100) : null;
    const safeNormRef = decision.normalizedRef
      ? String(decision.normalizedRef).slice(0, 100)
      : null;
    const safeRecipient = extracted.extractedRecipient
      ? String(extracted.extractedRecipient).slice(0, 120)
      : null;
    const safeTimestamp = extracted.receiptTimestampIso
      ? String(extracted.receiptTimestampIso).slice(0, 60)
      : null;
    const safeReason = decision.reason ? String(decision.reason).slice(0, 100) : null;

    const updatePayload: Record<string, unknown> = {
      "payment.ocrStatus": decision.ocrStatus,
      "payment.ocrConfidence": safeConfidence,
      "payment.refNumber": safeRef,
      "payment.refNumberNormalized": safeNormRef,
      "payment.extractedAmount": safeAmount,
      "payment.extractedRecipient": safeRecipient,
      "payment.receiptTimestamp": safeTimestamp,
      "payment.ocrProvider": ocrProvider,
      "payment.ocrReason": safeReason,
      "payment.rejectionReason": FieldValue.delete(),
      fulfillmentStatus: decision.fulfillmentStatus,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (uploadedReceiptUrl) {
      updatePayload["payment.receiptUrl"] = uploadedReceiptUrl;
    }

    await orderRef.update(updatePayload);

    return jsonNoStore({
      orderId,
      ocrStatus: decision.ocrStatus,
      fulfillmentStatus: decision.fulfillmentStatus,
      ocrProvider,
      ocrReason: safeReason,
      refNumber: safeRef,
      extractedAmount: safeAmount,
      confidence: safeConfidence,
      receiptUrl: uploadedReceiptUrl,
    });
  } catch (err) {
    console.error("[POST /api/ocr/verify] internal error:", err instanceof Error ? err.message : err);
    return jsonNoStore({ error: "Could not verify receipt right now." }, 500);
  }
}
