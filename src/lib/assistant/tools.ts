import type OpenAI from "openai";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { computeRtcUnitPricing, formatPhp } from "@/lib/pricing";
import { buildSeedCatalogWithCosting, SEED_STORE_SETTINGS } from "@/lib/seed-data";
import type { MenuItem, StoreSettings } from "@/types";

interface PublicDishSummary {
  id: string;
  name: string;
  description: string;
  baseUnit: string;
  rtc: {
    status: string;
    pricePerUnit: number;
    priceFormatted: string;
    remainingPieceSlots: number;
    dailyPieceCap: number;
    allowIngredientRemoval: boolean;
    removablePantryItems: Array<{
      ingredientId: string;
      label: string;
      deductionPrice: number;
      deductionFormatted: string;
    }>;
    maxPantrySavings: number;
    lowestPossibleRtcPrice: number;
  };
  rte: {
    status: string;
    pricePerPack: number;
    priceFormatted: string;
    remainingPackSlots: number;
    dailyPackCap: number;
    reheatMethods: string[];
    addOns: Array<{ id: string; name: string; price: number; unitLabel: string }>;
  };
}

interface CatalogSnapshot {
  source: "firestore" | "seed";
  settings: Omit<StoreSettings, "updatedAt">;
  menuItems: Array<Omit<MenuItem, "updatedAt">>;
}

let cachedCatalog: { data: CatalogSnapshot; expiresAt: number } | null = null;
const CACHE_TTL_MS = 60_000;

async function loadCatalogSnapshot(): Promise<CatalogSnapshot> {
  if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.data;
  }

  const fallback = (): CatalogSnapshot => ({
    source: "seed",
    settings: SEED_STORE_SETTINGS,
    menuItems: buildSeedCatalogWithCosting().menuItems,
  });

  const hasAdminCreds = Boolean(
    process.env.K_SERVICE ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)
  );

  if (!hasAdminCreds) {
    const snapshot = fallback();
    cachedCatalog = { data: snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
    return snapshot;
  }

  try {
    const { getFirebaseAdmin } = await import("@/lib/firebase/admin");
    const { db } = getFirebaseAdmin();
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Firestore catalog lookup timeout")), 3000)
    );

    const [settingsSnap, menuSnap] = await Promise.race([
      Promise.all([
        db.collection(COLLECTIONS.SETTINGS).doc(DOC_IDS.STORE_SETTINGS).get(),
        db.collection(COLLECTIONS.MENU_ITEMS).orderBy("sortOrder", "asc").get(),
      ]),
      timeoutPromise,
    ]);

    const settings = settingsSnap.exists
      ? ({ ...SEED_STORE_SETTINGS, ...(settingsSnap.data() as Partial<StoreSettings>) } as Omit<
          StoreSettings,
          "updatedAt"
        >)
      : SEED_STORE_SETTINGS;

    const menuItems =
      menuSnap.docs.length > 0
        ? menuSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<MenuItem, "id" | "updatedAt">) }))
        : buildSeedCatalogWithCosting().menuItems;

    const snapshot: CatalogSnapshot = {
      source: menuSnap.docs.length > 0 ? "firestore" : "seed",
      settings,
      menuItems,
    };
    cachedCatalog = { data: snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
    return snapshot;
  } catch {
    const snapshot = fallback();
    cachedCatalog = { data: snapshot, expiresAt: Date.now() + 15_000 };
    return snapshot;
  }
}

function toPublicDishSummary(dish: Omit<MenuItem, "updatedAt">): PublicDishSummary {
  const removablePantryItems = dish.ingredients
    .filter((ing) => ing.removable)
    .map((ing) => ({
      ingredientId: ing.ingredientId,
      label: ing.label,
      deductionPrice: ing.deductionPrice,
      deductionFormatted: `-${formatPhp(ing.deductionPrice)}`,
    }));

  const maxPantrySavings = removablePantryItems.reduce((sum, ing) => sum + ing.deductionPrice, 0);

  return {
    id: dish.id,
    name: dish.name,
    description: dish.description,
    baseUnit: dish.baseUnit,
    rtc: {
      status: dish.modes.rtc.status,
      pricePerUnit: dish.modes.rtc.pricePerUnit,
      priceFormatted: formatPhp(dish.modes.rtc.pricePerUnit),
      remainingPieceSlots: dish.modes.rtc.remainingPieceSlots,
      dailyPieceCap: dish.modes.rtc.dailyPieceCap,
      allowIngredientRemoval: dish.modes.rtc.allowIngredientRemoval,
      removablePantryItems,
      maxPantrySavings,
      lowestPossibleRtcPrice: Math.max(0, dish.modes.rtc.pricePerUnit - maxPantrySavings),
    },
    rte: {
      status: dish.modes.rte.status,
      pricePerPack: dish.modes.rte.pricePerPack,
      priceFormatted: formatPhp(dish.modes.rte.pricePerPack),
      remainingPackSlots: dish.modes.rte.remainingPackSlots,
      dailyPackCap: dish.modes.rte.dailyPackCap,
      reheatMethods: dish.modes.rte.reheatMethods,
      addOns: dish.modes.rte.addOns ?? [],
    },
  };
}

function matchPantryExclusions(
  dish: Omit<MenuItem, "updatedAt">,
  pantryHave: string[]
): { excludedIngredientIds: string[]; excludedLabels: string[] } {
  const normalizedNeedles = pantryHave
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  if (normalizedNeedles.length === 0 || !dish.modes.rtc.allowIngredientRemoval) {
    return { excludedIngredientIds: [], excludedLabels: [] };
  }

  const excludedIngredientIds: string[] = [];
  const excludedLabels: string[] = [];

  for (const ing of dish.ingredients) {
    if (!ing.removable) continue;
    const idNorm = ing.ingredientId.toLowerCase().replace(/_/g, " ");
    const labelNorm = ing.label.toLowerCase();
    const matched = normalizedNeedles.some(
      (needle) =>
        idNorm.includes(needle) ||
        labelNorm.includes(needle) ||
        needle.includes(idNorm) ||
        (needle.includes("onion") && (idNorm.includes("onion") || labelNorm.includes("sibuyas"))) ||
        (needle.includes("sibuyas") && idNorm.includes("onion")) ||
        (needle.includes("bawang") && idNorm.includes("garlic")) ||
        (needle.includes("toyo") && idNorm.includes("soy")) ||
        (needle.includes("suka") && idNorm.includes("vinegar")) ||
        (needle.includes("kamatis") && idNorm.includes("tomato"))
    );
    if (matched) {
      excludedIngredientIds.push(ing.ingredientId);
      excludedLabels.push(ing.label);
    }
  }

  return { excludedIngredientIds, excludedLabels };
}

export const ASSISTANT_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "get_silangan_menu",
      description:
        "Retrieve Silangan Fresh • Ulam Hub's current ulam catalog, including Ready-to-Cook (RTC) per-piece pricing, removable pantry ingredient deductions, Ready-to-Eat (RTE) pack pricing & status, and remaining daily slots.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["all", "rtc", "rte"],
            description: "Filter dishes by fulfillment mode availability. Defaults to 'all'.",
          },
          maxPricePhp: {
            type: "number",
            description: "Optional maximum price per unit/pack in PHP.",
          },
          search: {
            type: "string",
            description: "Optional dish name or protein keyword (e.g. 'sinigang', 'pork', 'chicken', 'adobo').",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculate_meal_plan",
      description:
        "Compute an exact Filipino ulam meal plan within a PHP budget and household size, automatically applying real Ready-to-Cook pantry ingredient deductions for items the customer already has at home.",
      parameters: {
        type: "object",
        properties: {
          budgetPhp: {
            type: "number",
            description: "Target total budget in Philippine Pesos (PHP), e.g. 500.",
          },
          peopleCount: {
            type: "number",
            description: "Number of people eating (typically 1-10). Defaults to 4.",
          },
          modePreference: {
            type: "string",
            enum: ["rtc", "rte", "mixed"],
            description: "Preferred vacuum-sealed mode: 'rtc' (Ready-to-Cook), 'rte' (Ready-to-Eat), or 'mixed'. Defaults to 'rtc'.",
          },
          pantryHave: {
            type: "array",
            items: { type: "string" },
            description:
              "List of pantry ingredients the customer already has at home (e.g. ['garlic', 'red onion', 'sinigang mix', 'soy sauce', 'vinegar']).",
          },
        },
        required: ["budgetPhp"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_delivery_wave",
      description:
        "Look up which Barangay Silangan morning delivery wave (Wave 1 East 7:00-8:30 AM or Wave 2 West 8:30-9:30 AM) serves a subdivision or street, plus the nightly 7:30 PM PHT preorder cutoff and QR Ph payment info.",
      parameters: {
        type: "object",
        properties: {
          subdivisionOrStreet: {
            type: "string",
            description: "Subdivision, purok, or street name in Barangay Silangan (e.g. 'Woodland Hills', 'Langka St', 'Mayor Jose F. Diaz').",
          },
        },
        required: ["subdivisionOrStreet"],
        additionalProperties: false,
      },
    },
  },
];

export async function executeAssistantTool(name: string, rawArgs: string): Promise<string> {
  let args: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(rawArgs || "{}") as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      args = parsed as Record<string, unknown>;
    }
  } catch {
    return JSON.stringify({ error: "Invalid tool arguments JSON." });
  }

  const catalog = await loadCatalogSnapshot();

  if (name === "get_silangan_menu") {
    const mode = typeof args.mode === "string" ? args.mode : "all";
    const maxPricePhp =
      typeof args.maxPricePhp === "number" && Number.isFinite(args.maxPricePhp) && args.maxPricePhp > 0
        ? args.maxPricePhp
        : undefined;
    const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";

    let dishes = catalog.menuItems.map(toPublicDishSummary);

    if (search) {
      dishes = dishes.filter(
        (d) =>
          d.name.toLowerCase().includes(search) ||
          d.description.toLowerCase().includes(search) ||
          d.id.toLowerCase().includes(search)
      );
    }

    if (mode === "rtc") {
      dishes = dishes.filter((d) => d.rtc.status === "active");
    } else if (mode === "rte") {
      dishes = dishes.filter((d) => d.rte.status === "active" || d.rte.status === "coming_soon");
    }

    if (maxPricePhp !== undefined) {
      dishes = dishes.filter((d) =>
        mode === "rte" ? d.rte.pricePerPack <= maxPricePhp : d.rtc.pricePerUnit <= maxPricePhp
      );
    }

    return JSON.stringify({
      businessName: catalog.settings.businessName,
      barangay: catalog.settings.barangay,
      cutoffTimePht: catalog.settings.cutoffTimePht,
      deliveryWaves: {
        east: catalog.settings.deliveryZones.east.window,
        west: catalog.settings.deliveryZones.west.window,
      },
      dishCount: dishes.length,
      dishes,
    });
  }

  if (name === "calculate_meal_plan") {
    const budgetPhp =
      typeof args.budgetPhp === "number" && Number.isFinite(args.budgetPhp)
        ? Math.max(100, Math.min(20_000, args.budgetPhp))
        : 500;
    const peopleCount =
      typeof args.peopleCount === "number" && Number.isFinite(args.peopleCount)
        ? Math.max(1, Math.min(20, Math.round(args.peopleCount)))
        : 4;
    const modePreference =
      args.modePreference === "rte" || args.modePreference === "mixed" ? args.modePreference : "rtc";
    const pantryHave = Array.isArray(args.pantryHave)
      ? args.pantryHave.filter((x): x is string => typeof x === "string").slice(0, 20)
      : [];

    // Rank active dishes based on mode preference (falling back to active RTC if RTE is coming_soon)
    const activeCandidates = catalog.menuItems
      .map((dish) => {
        const useRte =
          modePreference === "rte" &&
          dish.modes.rte.status === "active" &&
          dish.modes.rte.remainingPackSlots > 0;
        const canUseRtc =
          dish.modes.rtc.status === "active" && dish.modes.rtc.remainingPieceSlots > 0;

        if (!useRte && !canUseRtc) return null;

        if (useRte) {
          return {
            dish,
            mode: "rte" as const,
            baseUnitPrice: dish.modes.rte.pricePerPack,
            unitPrice: dish.modes.rte.pricePerPack,
            pantrySavingsPerUnit: 0,
            excludedIngredientIds: [] as string[],
            excludedLabels: [] as string[],
            remainingSlots: dish.modes.rte.remainingPackSlots,
          };
        }

        const matched = matchPantryExclusions(dish, pantryHave);
        const pricing = computeRtcUnitPricing(dish, matched.excludedIngredientIds);
        return {
          dish,
          mode: "rtc" as const,
          baseUnitPrice: pricing.basePrice,
          unitPrice: pricing.unitPrice,
          pantrySavingsPerUnit: pricing.pantrySavings,
          excludedIngredientIds: matched.excludedIngredientIds,
          excludedLabels: pricing.excludedLabels,
          remainingSlots: dish.modes.rtc.remainingPieceSlots,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.unitPrice - b.unitPrice);

    // Target at least ~1 pouch per 2 people (min 1, max budget allows) with variety across dishes
    const selections: Array<{
      dishId: string;
      dishName: string;
      mode: "rtc" | "rte";
      qty: number;
      baseUnitPrice: number;
      unitPrice: number;
      pantrySavingsPerUnit: number;
      lineTotal: number;
      linePantrySavings: number;
      excludedIngredientIds: string[];
      excludedIngredientIdsCsv: string;
      excludedLabels: string[];
      remainingSlots: number;
    }> = [];

    let remainingBudget = budgetPhp;
    const minRecommendedPouches = Math.max(1, Math.ceil(peopleCount / 2));

    // Pass 1: pick distinct dishes while budget permits
    for (const candidate of activeCandidates) {
      if (candidate.unitPrice <= remainingBudget && selections.length < Math.max(3, minRecommendedPouches)) {
        selections.push({
          dishId: candidate.dish.id,
          dishName: candidate.dish.name,
          mode: candidate.mode,
          qty: 1,
          baseUnitPrice: candidate.baseUnitPrice,
          unitPrice: candidate.unitPrice,
          pantrySavingsPerUnit: candidate.pantrySavingsPerUnit,
          lineTotal: candidate.unitPrice,
          linePantrySavings: candidate.pantrySavingsPerUnit,
          excludedIngredientIds: candidate.excludedIngredientIds,
          excludedIngredientIdsCsv: candidate.excludedIngredientIds.join(","),
          excludedLabels: candidate.excludedLabels,
          remainingSlots: candidate.remainingSlots,
        });
        remainingBudget = Math.round((remainingBudget - candidate.unitPrice) * 100) / 100;
      }
    }

    // Pass 2: if household needs more pouches and budget still allows, increment quantities
    let totalPouches = selections.reduce((s, x) => s + x.qty, 0);
    for (const item of selections) {
      while (
        totalPouches < minRecommendedPouches &&
        item.unitPrice <= remainingBudget &&
        item.qty < item.remainingSlots
      ) {
        item.qty += 1;
        item.lineTotal = Math.round(item.unitPrice * item.qty * 100) / 100;
        item.linePantrySavings = Math.round(item.pantrySavingsPerUnit * item.qty * 100) / 100;
        remainingBudget = Math.round((remainingBudget - item.unitPrice) * 100) / 100;
        totalPouches += 1;
      }
    }

    const totalBasePrice = selections.reduce((s, x) => s + x.baseUnitPrice * x.qty, 0);
    const totalFinalPrice = selections.reduce((s, x) => s + x.lineTotal, 0);
    const totalPantrySavings = selections.reduce((s, x) => s + x.linePantrySavings, 0);

    const comingSoonRteNotes = catalog.menuItems
      .filter((d) => d.modes.rte.status === "coming_soon")
      .map((d) => `${d.name} RTE (${formatPhp(d.modes.rte.pricePerPack)} — Coming Soon)`);

    return JSON.stringify({
      budgetPhp,
      peopleCount,
      modePreference,
      pantryHaveRequested: pantryHave,
      selections,
      summary: {
        totalPouches,
        totalBasePrice,
        totalPantrySavings,
        totalFinalPrice,
        remainingBudgetPhp: remainingBudget,
        perPersonCostPhp: Math.round((totalFinalPrice / peopleCount) * 100) / 100,
      },
      rteNote:
        modePreference !== "rtc" && comingSoonRteNotes.length > 0
          ? `Phase 2 Ready-to-Eat pouches currently marked Coming Soon (Notify Me waitlist on storefront): ${comingSoonRteNotes.join(", ")}. Active Ready-to-Cook kits were selected for immediate next-morning delivery.`
          : undefined,
    });
  }

  if (name === "check_delivery_wave") {
    const query =
      typeof args.subdivisionOrStreet === "string" ? args.subdivisionOrStreet.trim().toLowerCase() : "";
    const { east, west } = catalog.settings.deliveryZones;

    const matchEast = east.subdivisions.find(
      (sub) => sub.toLowerCase().includes(query) || query.includes(sub.toLowerCase().split(" ")[0] ?? "")
    );
    const matchWest = west.subdivisions.find(
      (sub) => sub.toLowerCase().includes(query) || query.includes(sub.toLowerCase().split(" ")[0] ?? "")
    );

    const matchedZone = matchEast ? east : matchWest ? west : null;
    const matchedSubdivision = matchEast || matchWest || null;

    return JSON.stringify({
      query,
      matched: Boolean(matchedZone),
      matchedSubdivision,
      assignedWave: matchedZone
        ? {
            id: matchedZone.id,
            label: matchedZone.label,
            window: matchedZone.window,
            description: matchedZone.description,
          }
        : null,
      cutoffTimePht: catalog.settings.cutoffTimePht,
      paymentMethod: "QR Ph (GCash / Maya / InstaPay) — paid online before dispatch for zero-friction gate drop-off",
      allSubdivisions: {
        east: { label: east.label, window: east.window, subdivisions: east.subdivisions },
        west: { label: west.label, window: west.window, subdivisions: west.subdivisions },
      },
    });
  }

  return JSON.stringify({ error: `Unknown tool: ${name}` });
}
