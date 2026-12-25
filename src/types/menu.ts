import type { FirestoreTimestamp } from "./store";
import type { IngredientUnit } from "./ingredient";

export type DishMode = "rtc" | "rte";

export type DishModeStatus = "active" | "coming_soon" | "sold_out";

export type ReheatMethod = "boil_5_8m" | "microwave_2m" | "pan_reheat";

export interface DishIngredientItem {
  ingredientId: string;
  /** Customer-facing ingredient name (e.g. "Red Onion", "Sinigang Mix") */
  label: string;
  /** Quantity required per 1 unit/piece of this dish */
  qtyPerUnit: number;
  unit: IngredientUnit;
  /** Core protein is locked (false); aromatics/veggies/sauces/mixes can be unchecked (true) */
  removable: boolean;
  /** Price deducted in PHP when customer unchecks this pantry item (0 if not removable) */
  deductionPrice: number;
}

export interface RteAddOn {
  id: string;
  name: string;
  price: number;
  unitLabel: string;
}

export interface RtcModePublicConfig {
  status: DishModeStatus;
  pricePerUnit: number;
  allowIngredientRemoval: boolean;
  dailyPieceCap: number;
  remainingPieceSlots: number;
}

export interface RteModePublicConfig {
  status: DishModeStatus;
  pricePerPack: number;
  allowIngredientRemoval: false;
  reheatMethods: ReheatMethod[];
  addOns: RteAddOn[];
  dailyPackCap: number;
  remainingPackSlots: number;
}

/**
 * Firestore document: `menu_items/{dishId}`
 * Storefront-safe public catalog document. Financial COGS and margins are
 * intentionally stored in admin-only `menu_costing/{dishId}` so neither
 * customers nor riders can read merchant costs or profit margins.
 */
export interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: "pork" | "chicken" | "beef" | "seafood" | "vegetable";
  photoRtcUrl: string;
  photoRteUrl: string;
  /** Ordering unit label shown to customers, e.g. "1 pc kit (~500g cut)" */
  baseUnit: string;
  servingNote: string;
  sortOrder: number;
  ingredients: DishIngredientItem[];
  modes: {
    rtc: RtcModePublicConfig;
    rte: RteModePublicConfig;
  };
  updatedAt: FirestoreTimestamp;
}

export interface RtcCostingBreakdown {
  packagingIngredientId: string;
  labelIngredientId: string;
  computedIngredientCost: number;
  computedPackagingCost: number;
  computedCost: number;
  computedMarginPct: number;
}

export interface RteCostingBreakdown {
  packagingIngredientId: string;
  labelIngredientId: string;
  cookingOverheadCost: number;
  /** Multiplier >= 1.0 accounting for moisture/cooking weight loss (e.g. 1.18) */
  yieldShrinkageFactor: number;
  computedIngredientCost: number;
  computedPackagingCost: number;
  computedCost: number;
  computedMarginPct: number;
}

/**
 * Firestore document: `menu_costing/{dishId}`
 * Strictly ADMIN-ONLY document updated by `recalculateRecipeMargins` and `/admin`.
 */
export interface MenuCosting {
  dishId: string;
  rtc: RtcCostingBreakdown;
  rte: RteCostingBreakdown;
  updatedAt: FirestoreTimestamp;
}

/**
 * Combined view hydrated exclusively inside `/admin` Dual-Margin Costing Calculator.
 */
export interface AdminMenuItemWithCosting extends MenuItem {
  costing: MenuCosting;
}
