import type { FirestoreTimestamp } from "./store";

export type IngredientCategory = "protein" | "produce" | "pantry" | "packaging";

export type IngredientUnit = "kg" | "g" | "pcs" | "pack" | "ml" | "bundle";

/**
 * Firestore document: `ingredients/{ingredientId}`
 * Admin-only collection tracking raw palengke ingredients and vacuum-seal packaging.
 */
export interface Ingredient {
  id: string;
  name: string;
  category: IngredientCategory;
  unit: IngredientUnit;
  /** Actual merchant palengke / supplier cost per `unit` in PHP */
  merchantCostPerUnit: number;
  /** Optional slug key inside `da_benchmarks/latest.commodities` */
  daBenchmarkSlug?: string;
  updatedAt: FirestoreTimestamp;
}

export interface DaCommodityEntry {
  commodity: string;
  specification: string;
  prevailingPricePerKg: number;
}

export type DaParserMode = "deterministic" | "gemini_fallback";

/**
 * Firestore document: `da_benchmarks/latest`
 * Single consolidated benchmark document (1 Firestore read for all commodities).
 */
export interface DaBenchmarksLatest {
  updatedAt: FirestoreTimestamp;
  sourcePdfUrl: string;
  parserUsed: DaParserMode;
  commodities: Record<string, DaCommodityEntry>;
}

/**
 * Firestore document: `system_meta/da_scraper_state`
 * Tracks the last processed Department of Agriculture Daily Price Index PDF.
 */
export interface DaScraperState {
  lastProcessedUrl: string;
  rowCount: number;
  parserUsed: DaParserMode;
  lastSyncedAt: FirestoreTimestamp;
}
