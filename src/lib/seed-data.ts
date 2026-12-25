import { computeDualModeCosting } from "./pricing";
import type {
  DaBenchmarksLatest,
  Ingredient,
  MenuCosting,
  MenuItem,
  StoreSettings,
} from "@/types";

export const SEED_STORE_SETTINGS: Omit<StoreSettings, "updatedAt"> = {
  businessName: "Silangan Fresh • Ulam Hub",
  tagline: "3:00 AM palengke cuts, washed, portioned & vacuum-sealed for Barangay Silangan.",
  barangay: "Barangay Silangan, San Mateo, Rizal",
  qrPhStorageUrl: "/images/qrph-placeholder.svg",
  qrPhAccountName: "Silangan Fresh • Ulam Hub",
  cutoffTimePht: "19:30",
  deliveryZones: {
    east: {
      id: "east",
      label: "Wave 1 — East Side",
      shortLabel: "East Wave",
      window: "7:00–8:30 AM",
      description:
        "Silangan residential grids, east of Langka St., and subdivisions near UCM Adventure Park.",
      subdivisions: [
        "Langka St. (East Side)",
        "Woodland Hills Subdivision",
        "Greenland Newtown (Silangan Gate)",
        "Silangan Proper — Purok 1–3",
        "UCM Adventure Park Vicinity",
        "Narra & Molave Streets",
      ],
    },
    west: {
      id: "west",
      label: "Wave 2 — West Side",
      shortLabel: "West Wave",
      window: "8:30–9:30 AM",
      description:
        "Mayor Jose F. Diaz Ext. and residential pockets toward Santo Niño.",
      subdivisions: [
        "Mayor Jose F. Diaz Ext.",
        "Silangan Proper — Purok 4–6",
        "Santo Niño Boundary Pocket",
        "Talisay & Kamagong Streets",
        "Sitio Maliwanag Residential",
        "Silangan West Extension",
      ],
    },
  },
};

export const SEED_DA_BENCHMARKS: Omit<DaBenchmarksLatest, "updatedAt"> = {
  sourcePdfUrl: "https://www.da.gov.ph/price-monitoring/",
  parserUsed: "deterministic",
  commodities: {
    pork_liempo: {
      commodity: "Pork Liempo",
      specification: "Fresh, NCR Prevailing",
      prevailingPricePerKg: 380,
    },
    pork_kasim: {
      commodity: "Pork Kasim",
      specification: "Fresh, NCR Prevailing",
      prevailingPricePerKg: 350,
    },
    whole_chicken: {
      commodity: "Chicken (Whole Dressed)",
      specification: "Fresh/Chilled, NCR Prevailing",
      prevailingPricePerKg: 210,
    },
    red_onion: {
      commodity: "Red Onion",
      specification: "Local, Medium, NCR Prevailing",
      prevailingPricePerKg: 140,
    },
    garlic: {
      commodity: "Garlic",
      specification: "Imported, NCR Prevailing",
      prevailingPricePerKg: 160,
    },
    tomato: {
      commodity: "Tomato",
      specification: "Fresh, NCR Prevailing",
      prevailingPricePerKg: 90,
    },
    eggplant: {
      commodity: "Eggplant",
      specification: "Fresh, NCR Prevailing",
      prevailingPricePerKg: 100,
    },
    string_beans: {
      commodity: "String Beans (Sitaw)",
      specification: "Fresh, NCR Prevailing",
      prevailingPricePerKg: 110,
    },
    squash: {
      commodity: "Squash (Kalabasa)",
      specification: "Whole/Cut, NCR Prevailing",
      prevailingPricePerKg: 55,
    },
    tilapia: {
      commodity: "Tilapia",
      specification: "Medium (3–4 pcs/kg), NCR Prevailing",
      prevailingPricePerKg: 150,
    },
    potato: {
      commodity: "White Potato",
      specification: "Medium, NCR Prevailing",
      prevailingPricePerKg: 120,
    },
    carrot: {
      commodity: "Carrots",
      specification: "Medium, NCR Prevailing",
      prevailingPricePerKg: 130,
    },
    bell_pepper: {
      commodity: "Red Bell Pepper",
      specification: "Fresh, NCR Prevailing",
      prevailingPricePerKg: 240,
    },
  },
};

export const SEED_INGREDIENTS: Array<Omit<Ingredient, "updatedAt">> = [
  // Packaging & Labels
  {
    id: "pouch_rtc_medium",
    name: "Vacuum Pouch — RTC Medium (20x30cm)",
    category: "packaging",
    unit: "pcs",
    merchantCostPerUnit: 5.5,
  },
  {
    id: "pouch_rte_boilable",
    name: "Vacuum Pouch — RTE Boil-in-Bag (Sous Vide Safe)",
    category: "packaging",
    unit: "pcs",
    merchantCostPerUnit: 8.5,
  },
  {
    id: "thermal_label",
    name: "Waterproof Thermal Label Sticker",
    category: "packaging",
    unit: "pcs",
    merchantCostPerUnit: 1.0,
  },
  // Proteins
  {
    id: "pork_liempo",
    name: "Pork Liempo (Belly Cut)",
    category: "protein",
    unit: "kg",
    merchantCostPerUnit: 370,
    daBenchmarkSlug: "pork_liempo",
  },
  {
    id: "pork_kasim",
    name: "Pork Kasim (Shoulder Cubes)",
    category: "protein",
    unit: "kg",
    merchantCostPerUnit: 340,
    daBenchmarkSlug: "pork_kasim",
  },
  {
    id: "chicken_cutup",
    name: "Chicken Thigh & Drumstick Cut",
    category: "protein",
    unit: "kg",
    merchantCostPerUnit: 205,
    daBenchmarkSlug: "whole_chicken",
  },
  {
    id: "tilapia_fresh",
    name: "Fresh Tilapia (Cleaned & Scored)",
    category: "protein",
    unit: "kg",
    merchantCostPerUnit: 145,
    daBenchmarkSlug: "tilapia",
  },
  // Produce
  {
    id: "red_onion",
    name: "Red Onion",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 135,
    daBenchmarkSlug: "red_onion",
  },
  {
    id: "garlic",
    name: "Garlic",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 150,
    daBenchmarkSlug: "garlic",
  },
  {
    id: "tomato",
    name: "Fresh Tomato",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 85,
    daBenchmarkSlug: "tomato",
  },
  {
    id: "kangkong",
    name: "Kangkong (Fresh Bundle)",
    category: "produce",
    unit: "bundle",
    merchantCostPerUnit: 18,
  },
  {
    id: "sitaw",
    name: "Sitaw (String Beans)",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 105,
    daBenchmarkSlug: "string_beans",
  },
  {
    id: "talong",
    name: "Talong (Eggplant)",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 95,
    daBenchmarkSlug: "eggplant",
  },
  {
    id: "kalabasa",
    name: "Kalabasa (Squash, Cubed)",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 50,
    daBenchmarkSlug: "squash",
  },
  {
    id: "potato",
    name: "White Potato",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 115,
    daBenchmarkSlug: "potato",
  },
  {
    id: "carrot",
    name: "Carrots",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 125,
    daBenchmarkSlug: "carrot",
  },
  {
    id: "bell_pepper",
    name: "Red Bell Pepper",
    category: "produce",
    unit: "kg",
    merchantCostPerUnit: 230,
    daBenchmarkSlug: "bell_pepper",
  },
  // Pantry & Seasoning Mixes
  {
    id: "sinigang_mix",
    name: "Sinigang sa Sampalok Mix (Sachet)",
    category: "pantry",
    unit: "pack",
    merchantCostPerUnit: 15,
  },
  {
    id: "soy_vinegar_pack",
    name: "Adobo Soy-Vinegar-Bayleaf Pack",
    category: "pantry",
    unit: "pack",
    merchantCostPerUnit: 12,
  },
  {
    id: "caldereta_sauce_pack",
    name: "Tomato Sauce & Liver Spread Pack",
    category: "pantry",
    unit: "pack",
    merchantCostPerUnit: 26,
  },
  {
    id: "bagoong_alamang",
    name: "Gisadong Bagoong Alamang Cup",
    category: "pantry",
    unit: "pack",
    merchantCostPerUnit: 14,
  },
  {
    id: "gata_pack",
    name: "Pure Coconut Cream (Kakang Gata) Pack",
    category: "pantry",
    unit: "pack",
    merchantCostPerUnit: 28,
  },
];

interface RawDishSeed {
  menu: Omit<MenuItem, "updatedAt">;
  cookingOverheadCost: number;
  yieldShrinkageFactor: number;
}

const RAW_DISHES: RawDishSeed[] = [
  {
    menu: {
      id: "pork-sinigang-liempo",
      name: "Pork Sinigang (Liempo)",
      description:
        "3:00 AM fresh liempo belly cubes paired with crisp kangkong, sitaw, tomatoes, red onion, and tamarind mix. Vacuum-sealed separately so veggies stay bright.",
      category: "pork",
      photoRtcUrl: "/images/dishes/pork-sinigang-liempo-rtc.svg",
      photoRteUrl: "/images/dishes/pork-sinigang-liempo-rte.svg",
      baseUnit: "1 pc kit (~420g pork + veggies)",
      servingNote: "Good for 3–4 servings",
      sortOrder: 1,
      ingredients: [
        {
          ingredientId: "pork_liempo",
          label: "Pork Liempo Cuts (280g)",
          qtyPerUnit: 0.28,
          unit: "kg",
          removable: false,
          deductionPrice: 0,
        },
        {
          ingredientId: "red_onion",
          label: "Red Onion",
          qtyPerUnit: 0.04,
          unit: "kg",
          removable: true,
          deductionPrice: 6,
        },
        {
          ingredientId: "tomato",
          label: "Fresh Tomato",
          qtyPerUnit: 0.06,
          unit: "kg",
          removable: true,
          deductionPrice: 6,
        },
        {
          ingredientId: "kangkong",
          label: "Kangkong Bundle",
          qtyPerUnit: 0.5,
          unit: "bundle",
          removable: true,
          deductionPrice: 8,
        },
        {
          ingredientId: "sitaw",
          label: "Sitaw (String Beans)",
          qtyPerUnit: 0.06,
          unit: "kg",
          removable: true,
          deductionPrice: 6,
        },
        {
          ingredientId: "sinigang_mix",
          label: "Sinigang Mix Sachet",
          qtyPerUnit: 1,
          unit: "pack",
          removable: true,
          deductionPrice: 12,
        },
      ],
      modes: {
        rtc: {
          status: "active",
          pricePerUnit: 198,
          allowIngredientRemoval: true,
          dailyPieceCap: 25,
          remainingPieceSlots: 25,
        },
        rte: {
          status: "coming_soon",
          pricePerPack: 245,
          allowIngredientRemoval: false,
          reheatMethods: ["boil_5_8m", "microwave_2m"],
          addOns: [
            { id: "steamed_rice", name: "Steamed Rice Cup", price: 25, unitLabel: "1 cup" },
            { id: "chili_oil", name: "House Chili Oil", price: 35, unitLabel: "1 pouch" },
          ],
          dailyPackCap: 15,
          remainingPackSlots: 15,
        },
      },
    },
    cookingOverheadCost: 18,
    yieldShrinkageFactor: 1.16,
  },
  {
    menu: {
      id: "chicken-adobo-classic",
      name: "Classic Chicken Adobo",
      description:
        "Tender bone-in chicken thigh & drumstick cuts with peeled garlic, soy-vinegar-bayleaf marinade pouch, and optional potato chunks.",
      category: "chicken",
      photoRtcUrl: "/images/dishes/chicken-adobo-classic-rtc.svg",
      photoRteUrl: "/images/dishes/chicken-adobo-classic-rte.svg",
      baseUnit: "1 pc kit (~450g chicken)",
      servingNote: "Good for 3–4 servings",
      sortOrder: 2,
      ingredients: [
        {
          ingredientId: "chicken_cutup",
          label: "Chicken Thigh & Drumstick (400g)",
          qtyPerUnit: 0.4,
          unit: "kg",
          removable: false,
          deductionPrice: 0,
        },
        {
          ingredientId: "garlic",
          label: "Peeled Garlic",
          qtyPerUnit: 0.03,
          unit: "kg",
          removable: true,
          deductionPrice: 5,
        },
        {
          ingredientId: "potato",
          label: "Potato Cubes",
          qtyPerUnit: 0.08,
          unit: "kg",
          removable: true,
          deductionPrice: 9,
        },
        {
          ingredientId: "soy_vinegar_pack",
          label: "Soy-Vinegar-Bayleaf Pack",
          qtyPerUnit: 1,
          unit: "pack",
          removable: true,
          deductionPrice: 10,
        },
      ],
      modes: {
        rtc: {
          status: "active",
          pricePerUnit: 158,
          allowIngredientRemoval: true,
          dailyPieceCap: 30,
          remainingPieceSlots: 30,
        },
        rte: {
          status: "coming_soon",
          pricePerPack: 199,
          allowIngredientRemoval: false,
          reheatMethods: ["boil_5_8m", "microwave_2m", "pan_reheat"],
          addOns: [
            { id: "steamed_rice", name: "Steamed Rice Cup", price: 25, unitLabel: "1 cup" },
            { id: "atsara", name: "Pickled Papaya (Atsara)", price: 40, unitLabel: "1 tub" },
            { id: "chili_oil", name: "House Chili Oil", price: 35, unitLabel: "1 pouch" },
          ],
          dailyPackCap: 20,
          remainingPackSlots: 20,
        },
      },
    },
    cookingOverheadCost: 16,
    yieldShrinkageFactor: 1.15,
  },
  {
    menu: {
      id: "pork-menudo-classic",
      name: "Pork Menudo (Kasim)",
      description:
        "Lean diced pork kasim shoulder with pre-cubed potatoes, carrots, red bell pepper, garlic, red onion, and savory tomato sauce pack.",
      category: "pork",
      photoRtcUrl: "/images/dishes/pork-menudo-classic-rtc.svg",
      photoRteUrl: "/images/dishes/pork-menudo-classic-rte.svg",
      baseUnit: "1 pc kit (~430g total)",
      servingNote: "Good for 3–4 servings",
      sortOrder: 3,
      ingredients: [
        {
          ingredientId: "pork_kasim",
          label: "Pork Kasim Diced (260g)",
          qtyPerUnit: 0.26,
          unit: "kg",
          removable: false,
          deductionPrice: 0,
        },
        {
          ingredientId: "potato",
          label: "Diced Potatoes",
          qtyPerUnit: 0.08,
          unit: "kg",
          removable: true,
          deductionPrice: 9,
        },
        {
          ingredientId: "carrot",
          label: "Diced Carrots",
          qtyPerUnit: 0.05,
          unit: "kg",
          removable: true,
          deductionPrice: 6,
        },
        {
          ingredientId: "bell_pepper",
          label: "Red Bell Pepper",
          qtyPerUnit: 0.03,
          unit: "kg",
          removable: true,
          deductionPrice: 7,
        },
        {
          ingredientId: "red_onion",
          label: "Red Onion",
          qtyPerUnit: 0.03,
          unit: "kg",
          removable: true,
          deductionPrice: 4,
        },
        {
          ingredientId: "garlic",
          label: "Garlic",
          qtyPerUnit: 0.02,
          unit: "kg",
          removable: true,
          deductionPrice: 3,
        },
        {
          ingredientId: "caldereta_sauce_pack",
          label: "Tomato Sauce & Liver Spread Pack",
          qtyPerUnit: 1,
          unit: "pack",
          removable: true,
          deductionPrice: 20,
        },
      ],
      modes: {
        rtc: {
          status: "active",
          pricePerUnit: 195,
          allowIngredientRemoval: true,
          dailyPieceCap: 20,
          remainingPieceSlots: 20,
        },
        rte: {
          status: "coming_soon",
          pricePerPack: 249,
          allowIngredientRemoval: false,
          reheatMethods: ["boil_5_8m", "microwave_2m"],
          addOns: [
            { id: "steamed_rice", name: "Steamed Rice Cup", price: 25, unitLabel: "1 cup" },
            { id: "atsara", name: "Pickled Papaya (Atsara)", price: 40, unitLabel: "1 tub" },
          ],
          dailyPackCap: 15,
          remainingPackSlots: 15,
        },
      },
    },
    cookingOverheadCost: 19,
    yieldShrinkageFactor: 1.14,
  },
  {
    menu: {
      id: "pinakbet-ilocano-pork",
      name: "Pinakbet with Pork Liempo",
      description:
        "Fresh cubed kalabasa, sitaw, and talong paired with liempo sahog, tomatoes, garlic, red onion, and gisadong bagoong alamang cup.",
      category: "vegetable",
      photoRtcUrl: "/images/dishes/pinakbet-ilocano-pork-rtc.svg",
      photoRteUrl: "/images/dishes/pinakbet-ilocano-pork-rte.svg",
      baseUnit: "1 pc kit (~480g veggies + pork)",
      servingNote: "Good for 3–4 servings",
      sortOrder: 4,
      ingredients: [
        {
          ingredientId: "pork_liempo",
          label: "Pork Liempo Sahog (120g)",
          qtyPerUnit: 0.12,
          unit: "kg",
          removable: false,
          deductionPrice: 0,
        },
        {
          ingredientId: "kalabasa",
          label: "Cubed Kalabasa",
          qtyPerUnit: 0.15,
          unit: "kg",
          removable: true,
          deductionPrice: 8,
        },
        {
          ingredientId: "sitaw",
          label: "Cut Sitaw",
          qtyPerUnit: 0.08,
          unit: "kg",
          removable: true,
          deductionPrice: 8,
        },
        {
          ingredientId: "talong",
          label: "Sliced Talong",
          qtyPerUnit: 0.08,
          unit: "kg",
          removable: true,
          deductionPrice: 8,
        },
        {
          ingredientId: "tomato",
          label: "Tomato",
          qtyPerUnit: 0.05,
          unit: "kg",
          removable: true,
          deductionPrice: 4,
        },
        {
          ingredientId: "red_onion",
          label: "Red Onion",
          qtyPerUnit: 0.03,
          unit: "kg",
          removable: true,
          deductionPrice: 4,
        },
        {
          ingredientId: "bagoong_alamang",
          label: "Bagoong Alamang Cup",
          qtyPerUnit: 1,
          unit: "pack",
          removable: true,
          deductionPrice: 12,
        },
      ],
      modes: {
        rtc: {
          status: "active",
          pricePerUnit: 138,
          allowIngredientRemoval: true,
          dailyPieceCap: 20,
          remainingPieceSlots: 20,
        },
        rte: {
          status: "coming_soon",
          pricePerPack: 175,
          allowIngredientRemoval: false,
          reheatMethods: ["microwave_2m", "pan_reheat"],
          addOns: [
            { id: "steamed_rice", name: "Steamed Rice Cup", price: 25, unitLabel: "1 cup" },
          ],
          dailyPackCap: 12,
          remainingPackSlots: 12,
        },
      },
    },
    cookingOverheadCost: 14,
    yieldShrinkageFactor: 1.12,
  },
  {
    menu: {
      id: "ginataang-tilapia",
      name: "Ginataang Tilapia",
      description:
        "Fresh cleaned and scored tilapia ready to simmer with pure kakang gata pouch, garlic, red onion, and crisp sitaw.",
      category: "seafood",
      photoRtcUrl: "/images/dishes/ginataang-tilapia-rtc.svg",
      photoRteUrl: "/images/dishes/ginataang-tilapia-rte.svg",
      baseUnit: "1 pc kit (2 medium tilapia, ~500g)",
      servingNote: "Good for 2–3 servings",
      sortOrder: 5,
      ingredients: [
        {
          ingredientId: "tilapia_fresh",
          label: "Cleaned Fresh Tilapia (400g)",
          qtyPerUnit: 0.4,
          unit: "kg",
          removable: false,
          deductionPrice: 0,
        },
        {
          ingredientId: "gata_pack",
          label: "Pure Kakang Gata Pack",
          qtyPerUnit: 1,
          unit: "pack",
          removable: true,
          deductionPrice: 24,
        },
        {
          ingredientId: "sitaw",
          label: "Sitaw (String Beans)",
          qtyPerUnit: 0.06,
          unit: "kg",
          removable: true,
          deductionPrice: 6,
        },
        {
          ingredientId: "red_onion",
          label: "Red Onion",
          qtyPerUnit: 0.03,
          unit: "kg",
          removable: true,
          deductionPrice: 4,
        },
        {
          ingredientId: "garlic",
          label: "Garlic",
          qtyPerUnit: 0.02,
          unit: "kg",
          removable: true,
          deductionPrice: 3,
        },
      ],
      modes: {
        rtc: {
          status: "active",
          pricePerUnit: 162,
          allowIngredientRemoval: true,
          dailyPieceCap: 18,
          remainingPieceSlots: 18,
        },
        rte: {
          status: "coming_soon",
          pricePerPack: 215,
          allowIngredientRemoval: false,
          reheatMethods: ["boil_5_8m", "microwave_2m"],
          addOns: [
            { id: "steamed_rice", name: "Steamed Rice Cup", price: 25, unitLabel: "1 cup" },
            { id: "chili_oil", name: "House Chili Oil", price: 35, unitLabel: "1 pouch" },
          ],
          dailyPackCap: 10,
          remainingPackSlots: 10,
        },
      },
    },
    cookingOverheadCost: 17,
    yieldShrinkageFactor: 1.13,
  },
];

export function buildSeedCatalogWithCosting(): {
  menuItems: Array<Omit<MenuItem, "updatedAt">>;
  menuCostings: Array<Omit<MenuCosting, "updatedAt">>;
} {
  const ingredientMap: Record<string, Ingredient> = {};
  for (const ing of SEED_INGREDIENTS) {
    ingredientMap[ing.id] = { ...ing, updatedAt: new Date() };
  }

  const menuItems: Array<Omit<MenuItem, "updatedAt">> = [];
  const menuCostings: Array<Omit<MenuCosting, "updatedAt">> = [];

  for (const seed of RAW_DISHES) {
    menuItems.push(seed.menu);
    const costing = computeDualModeCosting({
      dishIngredients: seed.menu.ingredients,
      ingredientMap,
      rtcPricePerUnit: seed.menu.modes.rtc.pricePerUnit,
      rtePricePerPack: seed.menu.modes.rte.pricePerPack,
      rtcPackagingId: "pouch_rtc_medium",
      rtePackagingId: "pouch_rte_boilable",
      labelIngredientId: "thermal_label",
      cookingOverheadCost: seed.cookingOverheadCost,
      yieldShrinkageFactor: seed.yieldShrinkageFactor,
    });
    menuCostings.push({
      dishId: seed.menu.id,
      rtc: costing.rtc,
      rte: costing.rte,
    });
  }

  return { menuItems, menuCostings };
}
