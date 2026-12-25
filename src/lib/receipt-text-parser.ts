import { normalizeRefNumber } from "./ocr-logic";

export interface ParsedReceiptFields {
  extractedAmount: number | null;
  refNumber: string | null;
  extractedRecipient: string | null;
  receiptTimestampIso: string | null;
  confidence: number;
}

/**
 * Deterministic parser for raw Tesseract.js OCR text from Philippine e-wallet
 * and bank transfer receipts (GCash, Maya, InstaPay, SeaBank, GoTyme, BPI, UnionBank).
 */
export function parseReceiptText(
  rawText: string,
  tesseractConfidencePct = 0,
  userHintRefNumber?: string | null
): ParsedReceiptFields {
  const cleanedLines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const fullText = cleanedLines.join("\n");

  // 1. Extract Amount (PHP / ₱ / Total Amount / Amount Sent)
  let extractedAmount: number | null = null;
  const amountPatterns = [
    /(?:total\s+amount(?:\s+sent)?|amount\s+sent|amount\s+paid|you\s+sent|total)\s*[:\-]?\s*(?:PHP|P|₱)?\s*([\d,]+\.\d{2})/i,
    /(?:PHP|₱)\s*([\d,]+\.\d{2})/i,
    /\b([\d,]+\.\d{2})\b/,
  ];
  for (const regex of amountPatterns) {
    const match = regex.exec(fullText);
    if (match?.[1]) {
      const val = Number(match[1].replace(/,/g, ""));
      if (Number.isFinite(val) && val > 0 && val <= 500000) {
        extractedAmount = Math.round(val * 100) / 100;
        break;
      }
    }
  }

  // 2. Extract Reference Number (GCash Ref No., Maya Reference ID, InstaPay Trace No.)
  let refNumber: string | null = null;
  const refPatterns = [
    /(?:ref(?:erence)?\s*(?:no|num|number|id)?\.?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\s\-]{5,24})/i,
    /(?:transaction\s*(?:id|no|number)\.?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-]{5,24})/i,
    /(?:gcash|instapay)\s*(?:ref)?\.?\s*[:#\-]?\s*(\d{4}\s*\d{3}\s*\d{4,6})/i,
  ];
  for (const regex of refPatterns) {
    const match = regex.exec(fullText);
    if (match?.[1]) {
      const normalized = normalizeRefNumber(match[1].split(/\s{2,}/)[0] ?? match[1]);
      if (normalized && normalized.length >= 6 && normalized.length <= 28) {
        refNumber = normalized;
        break;
      }
    }
  }

  // Fall back to user-typed ref hint if OCR missed it (marked lower confidence)
  const usedHintRef = !refNumber && Boolean(normalizeRefNumber(userHintRefNumber));
  if (usedHintRef) {
    refNumber = normalizeRefNumber(userHintRefNumber);
  }

  // 3. Extract Recipient Name (Sent to / Paid to / To / Merchant)
  let extractedRecipient: string | null = null;
  const recipientPatterns = [
    /(?:sent\s+to|paid\s+to|recipient|merchant|beneficiary|to)\s*[:\-]?\s*([A-Za-z][A-Za-z0-9 •.&'\-]{2,60})/i,
  ];
  for (const regex of recipientPatterns) {
    const match = regex.exec(fullText);
    if (match?.[1]) {
      extractedRecipient = match[1].trim().slice(0, 80);
      break;
    }
  }

  // 4. Extract Date/Time when parseable
  let receiptTimestampIso: string | null = null;
  const datePatterns = [
    /([A-Z][a-z]{2,8}\s+\d{1,2},?\s+20\d{2}(?:\s+\d{1,2}:\d{2}(?:\s*[AP]M)?)?)/i,
    /(20\d{2}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?)/,
  ];
  for (const regex of datePatterns) {
    const match = regex.exec(fullText);
    if (match?.[1]) {
      const parsedMs = Date.parse(match[1]);
      if (!Number.isNaN(parsedMs)) {
        receiptTimestampIso = new Date(parsedMs).toISOString();
        break;
      }
    }
  }

  // 5. Compute calibrated heuristic confidence (0..1)
  const base = Math.max(0, Math.min(1, tesseractConfidencePct / 100));
  let completeness = 0;
  if (extractedAmount !== null) completeness += 0.35;
  if (refNumber && !usedHintRef) completeness += 0.4;
  if (usedHintRef) completeness += 0.15;
  if (extractedRecipient) completeness += 0.25;

  const confidence = Math.round(Math.min(0.99, base * 0.5 + completeness * 0.5) * 100) / 100;

  return {
    extractedAmount,
    refNumber,
    extractedRecipient,
    receiptTimestampIso,
    confidence,
  };
}
