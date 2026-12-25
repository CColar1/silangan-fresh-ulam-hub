import type {
  DishIngredientItem,
  Ingredient,
  MenuItem,
  RtcCostingBreakdown,
  RteCostingBreakdown,
} from "@/types";

/**
 * Formats a PHP currency amount cleanly (e.g. "₱154" or "₱154.50").
 */
export function formatPhp(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const hasDecimals = Math.abs(rounded % 1) > 0.001;
  return `₱${rounded.toLocaleString("en-PH", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Computes live RTC unit price and pantry savings for a single dish unit.
 * Only ingredients marked `removable: true` can be deducted.
 */
export function computeRtcUnitPricing(
  dish: Pick<MenuItem, "ingredients" | "modes">,
  excludedIngredientIds: string[]
): {
  basePrice: number;
  pantrySavings: number;
  unitPrice: number;
  excludedLabels: string[];
} {
  const excludedSet = new Set(excludedIngredientIds);
  let pantrySavings = 0;
  const excludedLabels: string[] = [];

  if (dish.modes.rtc.allowIngredientRemoval) {
    for (const item of dish.ingredients) {
      if (item.removable && excludedSet.has(item.ingredientId)) {
        pantrySavings += Math.max(0, item.deductionPrice);
        excludedLabels.push(item.label);
      }
    }
  }

  const basePrice = dish.modes.rtc.pricePerUnit;
  const unitPrice = Math.max(0, roundMoney(basePrice - pantrySavings));

  return {
    basePrice,
    pantrySavings: roundMoney(pantrySavings),
    unitPrice,
    excludedLabels,
  };
}

/**
 * Computes raw ingredient cost for 1 unit of a dish given the merchant's ingredient ledger.
 * Handles unit conversion between kg <-> g automatically.
 */
export function computeRecipeIngredientCost(
  dishIngredients: DishIngredientItem[],
  ingredientMap: Record<string, Ingredient>
): number {
  let total = 0;
  for (const line of dishIngredients) {
    const ing = ingredientMap[line.ingredientId];
    if (!ing) continue;
    const multiplier = getUnitConversionFactor(line.unit, ing.unit);
    total += line.qtyPerUnit * multiplier * ing.merchantCostPerUnit;
  }
  return roundMoney(total);
}

/**
 * Dual-Margin Costing Calculator (Admin):
 *  - RTC COGS = sum(ingredient qty * merchant cost) + RTC pouch & thermal label cost
 *  - RTE COGS = (sum(ingredient qty * merchant cost) * yieldShrinkageFactor)
 *               + cookingOverheadCost + RTE boil-in-bag pouch & thermal label cost
 */
export function computeDualModeCosting(params: {
  dishIngredients: DishIngredientItem[];
  ingredientMap: Record<string, Ingredient>;
  rtcPricePerUnit: number;
  rtePricePerPack: number;
  rtcPackagingId: string;
  rtePackagingId: string;
  labelIngredientId: string;
  cookingOverheadCost: number;
  yieldShrinkageFactor: number;
}): {
  rtc: RtcCostingBreakdown;
  rte: RteCostingBreakdown;
} {
  const rawIngredientCost = computeRecipeIngredientCost(
    params.dishIngredients,
    params.ingredientMap
  );

  const labelCost = params.ingredientMap[params.labelIngredientId]?.merchantCostPerUnit ?? 0;
  const rtcPouchCost = params.ingredientMap[params.rtcPackagingId]?.merchantCostPerUnit ?? 0;
  const rtePouchCost = params.ingredientMap[params.rtePackagingId]?.merchantCostPerUnit ?? 0;

  const rtcPackagingCost = roundMoney(rtcPouchCost + labelCost);
  const rtcComputedCost = roundMoney(rawIngredientCost + rtcPackagingCost);
  const rtcMarginPct = computeMarginPct(params.rtcPricePerUnit, rtcComputedCost);

  const rteIngredientCost = roundMoney(rawIngredientCost * params.yieldShrinkageFactor);
  const rtePackagingCost = roundMoney(rtePouchCost + labelCost);
  const rteComputedCost = roundMoney(
    rteIngredientCost + params.cookingOverheadCost + rtePackagingCost
  );
  const rteMarginPct = computeMarginPct(params.rtePricePerPack, rteComputedCost);

  return {
    rtc: {
      packagingIngredientId: params.rtcPackagingId,
      labelIngredientId: params.labelIngredientId,
      computedIngredientCost: rawIngredientCost,
      computedPackagingCost: rtcPackagingCost,
      computedCost: rtcComputedCost,
      computedMarginPct: rtcMarginPct,
    },
    rte: {
      packagingIngredientId: params.rtePackagingId,
      labelIngredientId: params.labelIngredientId,
      cookingOverheadCost: roundMoney(params.cookingOverheadCost),
      yieldShrinkageFactor: params.yieldShrinkageFactor,
      computedIngredientCost: rteIngredientCost,
      computedPackagingCost: rtePackagingCost,
      computedCost: rteComputedCost,
      computedMarginPct: rteMarginPct,
    },
  };
}

export function computeMarginPct(sellingPrice: number, cost: number): number {
  if (sellingPrice <= 0) return 0;
  return Math.round(((sellingPrice - cost) / sellingPrice) * 1000) / 10;
}

function getUnitConversionFactor(recipeUnit: string, stockUnit: string): number {
  if (recipeUnit === stockUnit) return 1;
  if (recipeUnit === "g" && stockUnit === "kg") return 0.001;
  if (recipeUnit === "kg" && stockUnit === "g") return 1000;
  return 1;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}
