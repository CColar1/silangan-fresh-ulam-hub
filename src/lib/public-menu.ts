import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { formatPhp } from "@/lib/pricing";
import { buildSeedCatalogWithCosting, SEED_STORE_SETTINGS } from "@/lib/seed-data";
import type { MenuItem, StoreSettings } from "@/types";

export interface PublicMenuDish {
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

export interface PublicCatalogSnapshot {
  source: "firestore" | "seed";
  settings: Omit<StoreSettings, "updatedAt">;
  menuItems: Array<Omit<MenuItem, "updatedAt">>;
  publicDishes: PublicMenuDish[];
}

let cachedSnapshot: { data: PublicCatalogSnapshot; expiresAt: number } | null = null;
const CACHE_TTL_MS = 60_000;

export function toPublicMenuDish(dish: Omit<MenuItem, "updatedAt">): PublicMenuDish {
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

/**
 * Loads customer-safe menu items and store settings (never exposes merchant costs or margins).
 * Lazy-loads firebase-admin only when server credentials exist, with instant seed fallback.
 */
export async function loadPublicCatalogSnapshot(): Promise<PublicCatalogSnapshot> {
  if (cachedSnapshot && cachedSnapshot.expiresAt > Date.now()) {
    return cachedSnapshot.data;
  }

  const buildFallback = (): PublicCatalogSnapshot => {
    const menuItems = buildSeedCatalogWithCosting().menuItems;
    return {
      source: "seed",
      settings: SEED_STORE_SETTINGS,
      menuItems,
      publicDishes: menuItems.map(toPublicMenuDish),
    };
  };

  const hasAdminCreds = Boolean(
    process.env.K_SERVICE ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)
  );

  if (!hasAdminCreds) {
    const snapshot = buildFallback();
    cachedSnapshot = { data: snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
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

    const rawSettings = settingsSnap.exists
      ? (settingsSnap.data() as Record<string, unknown>)
      : null;
    const settings: Omit<StoreSettings, "updatedAt"> = rawSettings
      ? {
          businessName:
            typeof rawSettings.businessName === "string"
              ? rawSettings.businessName
              : SEED_STORE_SETTINGS.businessName,
          tagline:
            typeof rawSettings.tagline === "string"
              ? rawSettings.tagline
              : SEED_STORE_SETTINGS.tagline,
          barangay:
            typeof rawSettings.barangay === "string"
              ? rawSettings.barangay
              : SEED_STORE_SETTINGS.barangay,
          qrPhStorageUrl:
            typeof rawSettings.qrPhStorageUrl === "string"
              ? rawSettings.qrPhStorageUrl
              : SEED_STORE_SETTINGS.qrPhStorageUrl,
          qrPhAccountName:
            typeof rawSettings.qrPhAccountName === "string"
              ? rawSettings.qrPhAccountName
              : SEED_STORE_SETTINGS.qrPhAccountName,
          cutoffTimePht:
            typeof rawSettings.cutoffTimePht === "string"
              ? rawSettings.cutoffTimePht
              : SEED_STORE_SETTINGS.cutoffTimePht,
          deliveryZones:
            rawSettings.deliveryZones && typeof rawSettings.deliveryZones === "object"
              ? (rawSettings.deliveryZones as StoreSettings["deliveryZones"])
              : SEED_STORE_SETTINGS.deliveryZones,
        }
      : SEED_STORE_SETTINGS;

    const menuItems: Array<Omit<MenuItem, "updatedAt">> =
      menuSnap.docs.length > 0
        ? menuSnap.docs.map((doc) => {
            const raw = doc.data() as Record<string, unknown>;
            const { updatedAt: _ignored, ...rest } = raw;
            void _ignored;
            return {
              id: doc.id,
              ...(rest as Omit<MenuItem, "id" | "updatedAt">),
            };
          })
        : buildSeedCatalogWithCosting().menuItems;

    const snapshot: PublicCatalogSnapshot = {
      source: menuSnap.docs.length > 0 ? "firestore" : "seed",
      settings,
      menuItems,
      publicDishes: menuItems.map(toPublicMenuDish),
    };
    cachedSnapshot = { data: snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
    return snapshot;
  } catch {
    const snapshot = buildFallback();
    cachedSnapshot = { data: snapshot, expiresAt: Date.now() + 15_000 };
    return snapshot;
  }
}

export function resolveRequestOrigin(request: Request): string {
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host) {
    const scheme = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : proto;
    return `${scheme}://${host}`;
  }
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

export function resolveAppOrigin(): string {
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (process.env.NEXT_PUBLIC_APP_URL?.trim()) {
    return process.env.NEXT_PUBLIC_APP_URL.trim().replace(/\/+$/, "");
  }
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  }
  return "https://silangan-fresh-ulam-hub.vercel.app";
}

export function buildMenuJsonLd(snapshot: PublicCatalogSnapshot, origin: string) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "FoodEstablishment",
    name: snapshot.settings.businessName,
    description: snapshot.settings.tagline,
    url: `${cleanOrigin}/menu`,
    areaServed: snapshot.settings.barangay,
    servesCuisine: "Filipino",
    hasMenu: {
      "@type": "Menu",
      name: `${snapshot.settings.businessName} — Daily Order Menu`,
      url: `${cleanOrigin}/menu`,
      hasMenuSection: [
        {
          "@type": "MenuSection",
          name: "Ready-to-Cook & Ready-to-Eat Vacuum-Sealed Ulam",
          hasMenuItem: snapshot.publicDishes.map((dish) => ({
            "@type": "MenuItem",
            identifier: dish.id,
            name: dish.name,
            description: `${dish.description} (${dish.baseUnit})`,
            offers: {
              "@type": "Offer",
              priceCurrency: "PHP",
              price: dish.rtc.pricePerUnit,
              availability:
                dish.rtc.status === "active" && dish.rtc.remainingPieceSlots > 0
                  ? "https://schema.org/InStock"
                  : "https://schema.org/OutOfStock",
              url: `${cleanOrigin}/checkout?add=${dish.id}:rtc:1`,
            },
          })),
        },
      ],
    },
  };
}
