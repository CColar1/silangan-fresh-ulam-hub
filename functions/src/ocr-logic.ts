export interface OcrDecisionInput {
  expectedSubtotal: number;
  extractedAmount: number | null;
  confidence: number;
  refNumber: string | null;
  isDuplicateRef: boolean;
}

export interface OcrDecisionOutput {
  ocrStatus: "auto_approved" | "manual_review";
  fulfillmentStatus: "paid_verified" | "pending_payment";
  reason: string;
}

/**
 * Tiered VLM OCR Verification Policy:
 *  - Tier 1 (auto_approved -> paid_verified): confidence >= 0.90, exact amount match
 *    (within ₱0.01), non-empty unique reference number.
 *  - Tier 2 (manual_review -> pending_payment): anything else routes to /admin triage.
 */
export function evaluateOcrResult(input: OcrDecisionInput): OcrDecisionOutput {
  if (!input.refNumber || input.refNumber.trim().length < 4) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      reason: "missing_reference_number",
    };
  }
  if (input.isDuplicateRef) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      reason: "duplicate_reference_number",
    };
  }
  if (input.extractedAmount === null || Math.abs(input.extractedAmount - input.expectedSubtotal) > 0.01) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      reason: "amount_mismatch",
    };
  }
  if (input.confidence < 0.9) {
    return {
      ocrStatus: "manual_review",
      fulfillmentStatus: "pending_payment",
      reason: "low_confidence",
    };
  }

  return {
    ocrStatus: "auto_approved",
    fulfillmentStatus: "paid_verified",
    reason: "tier1_exact_match",
  };
}
