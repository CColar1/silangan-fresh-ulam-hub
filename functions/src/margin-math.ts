export interface RecipeIngredientLine {
  ingredientId: string;
  qtyPerUnit: number;
  unit: string;
}

export interface IngredientCostEntry {
  unit: string;
  merchantCostPerUnit: number;
}

export interface DualMarginResult {
  rtc: {
    computedIngredientCost: number;
    computedPackagingCost: number;
    computedCost: number;
    computedMarginPct: number;
  };
  rte: {
    computedIngredientCost: number;
    computedPackagingCost: number;
    computedCost: number;
    computedMarginPct: number;
  };
}

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

function unitFactor(recipeUnit: string, stockUnit: string): number {
  if (recipeUnit === stockUnit) return 1;
  if (recipeUnit === "g" && stockUnit === "kg") return 0.001;
  if (recipeUnit === "kg" && stockUnit === "g") return 1000;
  return 1;
}

function marginPct(price: number, cost: number): number {
  if (price <= 0) return 0;
  return Math.round(((price - cost) / price) * 1000) / 10;
}

export function calculateDualMargins(params: {
  ingredients: RecipeIngredientLine[];
  ingredientMap: Record<string, IngredientCostEntry>;
  rtcPricePerUnit: number;
  rtePricePerPack: number;
  rtcPackagingCost: number;
  rtePackagingCost: number;
  cookingOverheadCost: number;
  yieldShrinkageFactor: number;
}): DualMarginResult {
  let rawCost = 0;
  for (const line of params.ingredients) {
    const ing = params.ingredientMap[line.ingredientId];
    if (!ing) continue;
    rawCost += line.qtyPerUnit * unitFactor(line.unit, ing.unit) * ing.merchantCostPerUnit;
  }

  const rtcIngCost = roundMoney(rawCost);
  const rtcPackCost = roundMoney(params.rtcPackagingCost);
  const rtcTotal = roundMoney(rtcIngCost + rtcPackCost);

  const rteIngCost = roundMoney(rawCost * params.yieldShrinkageFactor);
  const rtePackCost = roundMoney(params.rtePackagingCost);
  const rteTotal = roundMoney(rteIngCost + params.cookingOverheadCost + rtePackCost);

  return {
    rtc: {
      computedIngredientCost: rtcIngCost,
      computedPackagingCost: rtcPackCost,
      computedCost: rtcTotal,
      computedMarginPct: marginPct(params.rtcPricePerUnit, rtcTotal),
    },
    rte: {
      computedIngredientCost: rteIngCost,
      computedPackagingCost: rtePackCost,
      computedCost: rteTotal,
      computedMarginPct: marginPct(params.rtePricePerPack, rteTotal),
    },
  };
}
