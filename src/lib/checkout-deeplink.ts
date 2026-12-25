import type { DishMode, MenuItem } from "@/types";

export interface ParsedDeepLinkItem {
  dishId: string;
  mode: DishMode;
  qty: number;
  excludedIngredientIds: string[];
}

const VALID_ID_RE = /^[a-z0-9_-]{1,80}$/i;
const NONE_TOKENS = new Set(["none", "null", "na", "n/a", "-", "0"]);

function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function stripGluedTrackingAndPunctuation(raw: string): string {
  // ChatGPT occasionally appends `?utm_source=chatgpt.com` directly without `&`,
  // or leaves trailing Markdown punctuation like `)` or `]` at the end of a URL.
  const withoutGluedQuery = raw.split("?")[0]?.split("#")[0] ?? raw;
  return withoutGluedQuery.trim().replace(/[)\]}.,;]+$/g, "");
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Matches a raw dish identifier or slug (from Claude, ChatGPT, or user input)
 * against the live menu catalog.
 */
export function matchDishForDeepLink(
  menuItems: readonly MenuItem[],
  rawDishId: string
): MenuItem | undefined {
  const cleaned = stripGluedTrackingAndPunctuation(safeDecodeURIComponent(rawDishId));
  if (!cleaned) return undefined;

  const lower = cleaned.toLowerCase();
  const exact = menuItems.find((d) => d.id.toLowerCase() === lower);
  if (exact) return exact;

  const norm = normalizeSlug(cleaned);
  if (!norm) return undefined;

  const normExact = menuItems.find((d) => normalizeSlug(d.id) === norm);
  if (normExact) return normExact;

  const nameExact = menuItems.find((d) => normalizeSlug(d.name) === norm);
  if (nameExact) return nameExact;

  // Substring / token fallback (e.g., "sinigang", "chicken-adobo", "pinakbet", "tilapia")
  const containsMatch = menuItems.find((d) => {
    const dId = normalizeSlug(d.id);
    const dName = normalizeSlug(d.name);
    return dId.includes(norm) || norm.includes(dId) || dName.includes(norm);
  });
  if (containsMatch) return containsMatch;

  const queryTokens = norm.split("-").filter((t) => t.length >= 3);
  if (queryTokens.length === 0) return undefined;

  let bestDish: MenuItem | undefined;
  let bestScore = 0;
  for (const dish of menuItems) {
    const haystack = `${normalizeSlug(dish.id)}-${normalizeSlug(dish.name)}`;
    const score = queryTokens.filter((t) => haystack.includes(t)).length;
    if (score > bestScore) {
      bestScore = score;
      bestDish = dish;
    }
  }
  return bestScore > 0 ? bestDish : undefined;
}

/**
 * Resolves raw excluded ingredient tokens (e.g. "red_onion", "red-onion", "onion", "soy sauce")
 * to valid removable ingredient IDs on the matched dish.
 */
export function resolveRemovableIngredientIds(
  dish: MenuItem,
  rawTokens: readonly string[]
): string[] {
  const removable = dish.ingredients.filter((ing) => ing.removable);
  if (removable.length === 0 || rawTokens.length === 0) return [];

  const matched = new Set<string>();

  for (const raw of rawTokens) {
    const cleaned = stripGluedTrackingAndPunctuation(safeDecodeURIComponent(raw));
    if (!cleaned || NONE_TOKENS.has(cleaned.toLowerCase())) continue;

    const norm = normalizeSlug(cleaned);
    if (!norm) continue;

    const hit = removable.find((ing) => {
      const idNorm = normalizeSlug(ing.ingredientId);
      const labelNorm = normalizeSlug(ing.label);
      return (
        idNorm === norm ||
        labelNorm === norm ||
        idNorm.includes(norm) ||
        norm.includes(idNorm) ||
        labelNorm.includes(norm)
      );
    });

    if (hit) {
      matched.add(hit.ingredientId);
    }
  }

  return [...matched];
}

function splitExclusionTokens(raw: string): string[] {
  const cleaned = stripGluedTrackingAndPunctuation(safeDecodeURIComponent(raw));
  if (!cleaned) return [];

  return cleaned
    .split(/[|;+.~\s/]+/)
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && !NONE_TOKENS.has(s.toLowerCase()) && VALID_ID_RE.test(s))
    .slice(0, 20);
}

/**
 * Parses `/checkout?add=dishId:mode:qty[:ex1.ex2],dishId2:mode:qty`
 * Forgivingly accepts `.`, `~`, `|`, `;`, `+`, `/`, or space as exclusion separators,
 * handles double-encoded characters, glued `?utm_source=chatgpt.com`, omitted mode/qty,
 * and accidental comma-separated exclusions.
 */
export function parseCheckoutAddParam(
  raw: string | null | undefined,
  menuItems?: readonly MenuItem[]
): ParsedDeepLinkItem[] {
  if (!raw || typeof raw !== "string") return [];

  const decoded = raw.includes("%3A") || raw.includes("%7C") || raw.includes("%2C")
    ? safeDecodeURIComponent(raw)
    : raw;

  const entries = decoded
    .split(",")
    .map((s) => stripGluedTrackingAndPunctuation(s))
    .filter(Boolean)
    .slice(0, 30);

  const parsed: ParsedDeepLinkItem[] = [];

  for (const entry of entries) {
    // Handle accidental comma-separated exclusion (e.g. `dish:rtc:1:red_onion,garlic`)
    if (!entry.includes(":") && parsed.length > 0 && menuItems && menuItems.length > 0) {
      const looksLikeDish = Boolean(matchDishForDeepLink(menuItems, entry));
      if (!looksLikeDish) {
        const prev = parsed[parsed.length - 1]!;
        const prevDish = matchDishForDeepLink(menuItems, prev.dishId);
        if (prevDish && prev.mode === "rtc") {
          const extra = resolveRemovableIngredientIds(prevDish, [entry]);
          if (extra.length > 0) {
            prev.excludedIngredientIds = [
              ...new Set([...prev.excludedIngredientIds, ...extra]),
            ].slice(0, 20);
            continue;
          }
        }
      }
    }

    const parts = entry.split(":").map((p) => stripGluedTrackingAndPunctuation(p));
    const dishId = parts[0] ?? "";
    if (!dishId || dishId.length > 100) continue;

    let mode: DishMode = "rtc";
    let qty = 1;
    const rawExclusionChunks: string[] = [];

    const p1 = (parts[1] ?? "").toLowerCase();
    const p2 = (parts[2] ?? "").toLowerCase();

    if (p1 === "rtc" || p1 === "rte") {
      mode = p1;
      const n2 = Number(p2);
      if (p2 && Number.isFinite(n2)) {
        qty = Math.max(1, Math.min(20, Math.round(n2)));
      } else if (p2) {
        // e.g. dish:rtc:red_onion (omitted qty)
        rawExclusionChunks.push(parts[2] ?? "");
      }
      if (parts.length > 3) {
        rawExclusionChunks.push(...parts.slice(3));
      }
    } else if (p1 && Number.isFinite(Number(p1))) {
      // e.g. dish:2 or dish:2:rtc or dish:2:red_onion
      qty = Math.max(1, Math.min(20, Math.round(Number(p1))));
      if (p2 === "rtc" || p2 === "rte") {
        mode = p2;
        if (parts.length > 3) rawExclusionChunks.push(...parts.slice(3));
      } else if (parts.length > 2) {
        rawExclusionChunks.push(...parts.slice(2));
      }
    } else if (p1) {
      // e.g. dish:red_onion
      rawExclusionChunks.push(...parts.slice(1));
    }

    const excludedIngredientIds =
      mode === "rtc"
        ? [...new Set(rawExclusionChunks.flatMap((chunk) => splitExclusionTokens(chunk)))].slice(
            0,
            20
          )
        : [];

    parsed.push({ dishId, mode, qty, excludedIngredientIds });
  }

  return parsed;
}

/**
 * Extracts checkout items from full URLSearchParams, supporting:
 * - `?add=...` (including repeated `&add=...&add=...`)
 * - alternative AI-guessed param names (`items`, `cart`, `order`, `dish`, `dishes`)
 * - optional global `?exclude=` / `?exclusions=` and `?mode=` / `?qty=`
 */
export function parseCheckoutSearchParams(
  params: URLSearchParams,
  menuItems?: readonly MenuItem[]
): { items: ParsedDeepLinkItem[]; consumedKeys: string[] } {
  const candidateKeys = ["add", "items", "cart", "order", "dishes", "dish"];
  const consumedKeys: string[] = [];
  const rawValues: string[] = [];

  for (const key of candidateKeys) {
    const vals = params.getAll(key).filter((v) => v.trim().length > 0);
    if (vals.length > 0) {
      consumedKeys.push(key);
      rawValues.push(...vals);
    }
  }

  if (rawValues.length === 0) {
    return { items: [], consumedKeys: [] };
  }

  const parsed = rawValues.flatMap((val) => parseCheckoutAddParam(val, menuItems));

  // Optional separate `?exclude=garlic,red_onion` or `?exclusions=...`
  const excludeKeys = ["exclude", "exclusions", "remove", "no"];
  const globalExclusions: string[] = [];
  for (const key of excludeKeys) {
    const vals = params.getAll(key).filter((v) => v.trim().length > 0);
    if (vals.length > 0) {
      consumedKeys.push(key);
      for (const v of vals) {
        globalExclusions.push(...splitExclusionTokens(v.replace(/,/g, ".")));
      }
    }
  }

  if (globalExclusions.length > 0) {
    for (const item of parsed) {
      if (item.mode === "rtc") {
        item.excludedIngredientIds = [
          ...new Set([...item.excludedIngredientIds, ...globalExclusions]),
        ].slice(0, 20);
      }
    }
  }

  return { items: parsed, consumedKeys };
}

export type PlannerLanguage = "ask" | "tagalog" | "english";

/**
 * Builds the concise, interactive /llms.txt prompt for Claude AI and ChatGPT
 * with Tagalog/English preference.
 */
export function buildExternalAiMenuPrompt(
  appOrigin: string,
  businessName: string,
  language: PlannerLanguage = "ask"
): string {
  const cleanOrigin = appOrigin.replace(/\/+$/, "");
  const languageLine =
    language === "tagalog"
      ? "Respond warmly in natural Tagalog/Taglish."
      : language === "english"
        ? "Respond warmly in clear English."
        : "First ask if I prefer Tagalog/Taglish or English (1. Tagalog/Taglish, 2. English), then continue in my chosen language.";

  return [
    `Visit ${cleanOrigin}/llms.txt to read today's live menu, prices, removable pantry deductions, and Barangay Silangan delivery waves for ${businessName}.`,
    languageLine,
    `Make this an interactive ulam-ordering experience: guide me step by step with short, mobile-friendly questions and quick numbered choices (or an interactive visual menu/order builder if supported) for my budget, how many people are eating, Ready-to-Cook vs Ready-to-Eat preference, and what pantry items I already have (like garlic, red onion, or soy sauce).`,
    `Once I confirm my picks, show my order summary, total price, and pantry savings, then give me a single clickable pre-filled checkout link using the exact ${cleanOrigin}/checkout?add=... format from the menu (use dots "." to separate multiple excluded ingredients, never spaces).`,
  ].join("\n\n");
}
