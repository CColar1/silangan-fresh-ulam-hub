const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { parseDaSheetInCode, slugifyCommodity, extractLatestDaPdfUrl } = require("../lib/da-parser");
const { calculateDualMargins } = require("../lib/margin-math");
const { evaluateOcrResult } = require("../lib/ocr-logic");

describe("DA Daily Price Index parser", () => {
  it("slugifies commodity names cleanly", () => {
    assert.equal(slugifyCommodity("Pork Liempo (Fresh)"), "pork_liempo_fresh");
  });

  it("extracts latest Daily Price Index PDF link", () => {
    const html = '<a href="https://www.da.gov.ph/wp-content/uploads/2026/12/Daily-Price-Index-12-24-2026.pdf">PDF</a>';
    assert.equal(
      extractLatestDaPdfUrl(html),
      "https://www.da.gov.ph/wp-content/uploads/2026/12/Daily-Price-Index-12-24-2026.pdf"
    );
  });

  it("parses prevailing prices per kg deterministically", () => {
    const sample = [
      "COMMODITY PREVAILING PRICE",
      "Pork Liempo 380.00",
      "Red Onion, Local 140.50",
      "Tilapia 150",
    ].join("\n");
    const parsed = parseDaSheetInCode(sample);
    assert.equal(parsed.pork_liempo.prevailingPricePerKg, 380);
    assert.equal(parsed.red_onion.prevailingPricePerKg, 140.5);
    assert.equal(parsed.tilapia.prevailingPricePerKg, 150);
  });
});

describe("Dual-Margin costing math", () => {
  it("calculates RTC and RTE COGS with shrinkage and overhead", () => {
    const res = calculateDualMargins({
      ingredients: [
        { ingredientId: "pork_liempo", qtyPerUnit: 0.25, unit: "kg" },
        { ingredientId: "sinigang_mix", qtyPerUnit: 1, unit: "pack" },
      ],
      ingredientMap: {
        pork_liempo: { unit: "kg", merchantCostPerUnit: 360 },
        sinigang_mix: { unit: "pack", merchantCostPerUnit: 15 },
      },
      rtcPricePerUnit: 180,
      rtePricePerPack: 240,
      rtcPackagingCost: 6.5,
      rtePackagingCost: 9.5,
      cookingOverheadCost: 18,
      yieldShrinkageFactor: 1.2,
    });
    assert.equal(res.rtc.computedIngredientCost, 105);
    assert.equal(res.rtc.computedCost, 111.5);
    assert.equal(res.rte.computedIngredientCost, 126);
    assert.equal(res.rte.computedCost, 153.5);
    assert.ok(res.rtc.computedMarginPct > 35);
    assert.ok(res.rte.computedMarginPct > 35);
  });
});

describe("Tiered OCR receipt verification", () => {
  it("auto-approves exact high-confidence unique receipt", () => {
    const res = evaluateOcrResult({
      expectedSubtotal: 360,
      extractedAmount: 360,
      confidence: 0.96,
      refNumber: "GC-123456789",
      isDuplicateRef: false,
    });
    assert.equal(res.ocrStatus, "auto_approved");
    assert.equal(res.fulfillmentStatus, "paid_verified");
  });

  it("flags duplicate ref or amount mismatch for manual triage", () => {
    const dup = evaluateOcrResult({
      expectedSubtotal: 360,
      extractedAmount: 360,
      confidence: 0.99,
      refNumber: "GC-DUP12345",
      isDuplicateRef: true,
    });
    assert.equal(dup.ocrStatus, "manual_review");
    assert.equal(dup.reason, "duplicate_reference_number");

    const mismatch = evaluateOcrResult({
      expectedSubtotal: 360,
      extractedAmount: 350,
      confidence: 0.95,
      refNumber: "GC-999999",
      isDuplicateRef: false,
    });
    assert.equal(mismatch.ocrStatus, "manual_review");
    assert.equal(mismatch.reason, "amount_mismatch");
  });
});
