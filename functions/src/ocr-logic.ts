export interface OcrDecisionInput {
  expectedSubtotal: number;
  extractedAmount: number | null;
  confidence: number;
  refNumber: string | null;
  isDuplicateRef: boolean;
  /** Optional expected merchant account name from settings/store.qrPhAccountName */
  expectedRecipientName?: string | null;
  /** Optional recipient name extracted by OCR */
  extractedRecipient?: string | null;
  /** Optional receipt timestamp ISO string extracted by OCR */
  receiptTimestampIso?: string | null;
  /** Optional order creation time ISO string (defaults to now) */
  orderCreatedAtIso?: string | null;
}

export interface OcrDecisionOutput {
  ocrStatus: "auto_approved" | "manual_review";
  fulfillmentStatus: "paid_verified" | "pending_payment";
  normalizedRef: string | null;
  reason: string;
}

/**
 * Strips spaces, dashes, and punctuation and uppercases the reference number
 * so "GC 1234-5678" and "gc12345678" are treated as the exact same reference.
 */
export function normalizeRefNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Checks whether an extracted recipient name matches the store's expected account name.
 * Strips punctuation and checks significant token overlap (>= 50% of expected words).
 */
export function isRecipientMatch(
  extractedRecipient: string | null | undefined,
  expectedAccountName: string | null | undefined
): boolean {
  if (!extractedRecipient || !expectedAccountName) return false;
  const clean = (s: string) =>
    s
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const ext = clean(extractedRecipient);
  const exp = clean(expectedAccountName);
  if (!ext || !exp) return false;
  if (ext.includes(exp) || exp.includes(ext)) return true;

  const stopWords = new Set(["THE", "INC", "CORP", "HUB", "STORE", "SHOP", "PH", "BY"]);
  const expTokens = exp.split(" ").filter((t) => t.length >= 3 && !stopWords.has(t));
  if (expTokens.length === 0) return false;

  const matches = expTokens.filter((token) => ext.includes(token));
  return matches.length / expTokens.length >= 0.5;
}

/**
 * Rejects stale/old receipt screenshots older than maxAgeHours before order creation
 * or timestamps more than 1 hour in the future.
 */
export function isReceiptTimestampFresh(
  receiptTimestampIso: string | null | undefined,
  orderCreatedAtIso?: string | null,
  maxAgeHours = 24
): boolean {
  if (!receiptTimestampIso) return true;
  const receiptMs = Date.parse(receiptTimestampIso);
  if (Number.isNaN(receiptMs)) return true;
  const refMs = orderCreatedAtIso ? Date.parse(orderCreatedAtIso) : Date.now();
  const baseMs = Number.isNaN(refMs) ? Date.now() : refMs;

  const oldestAllowedMs = baseMs - maxAgeHours * 60 * 60 * 1000;
  const newestAllowedMs = baseMs + 60 * 60 * 1000;
  return receiptMs >= oldestAllowedMs && receiptMs <= newestAllowedMs;
}

/**
 * Hardened Tiered OCR Verification Policy (6 Sequential Gates):
 *  1. Reference number present (normalized length >= 4)
 *  2. Not a duplicate reference number across prior orders
 *  3. Exact amount match (within ₱0.01)
 *  4. Recipient name match (when expectedRecipientName is configured)
 *  5. Receipt timestamp freshness (within 24h prior to order creation)
 *  6. Extraction confidence >= 0.90
 *
 * Passing all 6 -> Tier 1 (auto_approved -> paid_verified).
 * Failing any gate -> Tier 2 (manual_review -> pending_payment) in /admin OCR Queue.
 */
export function evaluateOcrResult(input: OcrDecisionInput): OcrDecisionOutput {
  const normalizedRef = normalizeRefNumber(input.refNumber);

  if (!normalizedRef || normalizedRef.length < 4) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      normalizedRef,
      reason: "missing_reference_number",
    };
  }
  if (input.isDuplicateRef) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      normalizedRef,
      reason: "duplicate_reference_number",
    };
  }
  if (
    input.extractedAmount === null ||
    Math.abs(input.extractedAmount - input.expectedSubtotal) > 0.01
  ) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      normalizedRef,
      reason: "amount_mismatch",
    };
  }
  if (input.expectedRecipientName) {
    if (!input.extractedRecipient) {
      return {
        ocrStatus: "manual_review",
        fulfillmentStatus: "pending_payment",
        normalizedRef,
        reason: "recipient_unverified",
      };
    }
    if (!isRecipientMatch(input.extractedRecipient, input.expectedRecipientName)) {
      return {
        ocrStatus: "manual_review",
        fulfillmentStatus: "pending_payment",
        normalizedRef,
        reason: "recipient_mismatch",
      };
    }
  }
  if (!isReceiptTimestampFresh(input.receiptTimestampIso, input.orderCreatedAtIso, 24)) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      normalizedRef,
      reason: "stale_receipt_timestamp",
    };
  }
  if (input.confidence < 0.9) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      normalizedRef,
      reason: "low_confidence",
    };
  }

  return {
    ocrStatus: "auto_approved",
    fulfillmentStatus: "paid_verified",
    normalizedRef,
    reason: "tier1_exact_match",
  };
}
