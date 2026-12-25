import { FieldValue } from "firebase-admin/firestore";
import { getFirebaseAdmin } from "../src/lib/firebase/admin";
import { COLLECTIONS, DOC_IDS } from "../src/lib/firebase/collections";
import {
  buildSeedCatalogWithCosting,
  SEED_DA_BENCHMARKS,
  SEED_INGREDIENTS,
  SEED_STORE_SETTINGS,
} from "../src/lib/seed-data";
import type { DeliveryZoneId, UserRole } from "../src/types";

interface SeedStaffAccount {
  email: string;
  name: string;
  phone: string;
  role: UserRole;
  assignedZones?: DeliveryZoneId[];
}

const isDryRun = process.argv.includes("--dry-run");

const STAFF_ACCOUNTS: SeedStaffAccount[] = [
  {
    email: process.env.SEED_ADMIN_EMAIL?.trim() || "colarchrslie@gmail.com",
    name: process.env.SEED_ADMIN_NAME?.trim() || "Silangan Hub Owner",
    phone: process.env.SEED_ADMIN_PHONE?.trim() || "+639171000001",
    role: "admin",
  },
  {
    email: process.env.SEED_RIDER_EMAIL?.trim() || "rider1@silanganfresh.local",
    name: process.env.SEED_RIDER_NAME?.trim() || "Kuya Marco (Silangan Rider)",
    phone: process.env.SEED_RIDER_PHONE?.trim() || "+639171000002",
    role: "rider",
    assignedZones: ["east", "west"],
  },
];

async function run() {
  const { menuItems, menuCostings } = buildSeedCatalogWithCosting();

  if (isDryRun) {
    console.log("=== Silangan Fresh • Ulam Hub Seed (DRY RUN) ===");
    console.log(
      `Store: ${SEED_STORE_SETTINGS.businessName} (${SEED_STORE_SETTINGS.barangay})`
    );
    console.log(
      `Zones: East (${SEED_STORE_SETTINGS.deliveryZones.east.subdivisions.length} subdivisions), West (${SEED_STORE_SETTINGS.deliveryZones.west.subdivisions.length} subdivisions)`
    );
    console.log(`Ingredients & packaging: ${SEED_INGREDIENTS.length}`);
    console.log(
      `DA NCR benchmark commodities: ${Object.keys(SEED_DA_BENCHMARKS.commodities).length}`
    );
    console.log(`Staff accounts: ${STAFF_ACCOUNTS.map((s) => `${s.role}:${s.email}`).join(", ")}`);
    console.log("\nDual-Margin Dish Catalog Preview:");
    for (const item of menuItems) {
      const cost = menuCostings.find((c) => c.dishId === item.id)!;
      console.log(
        `  - ${item.name} | RTC ₱${item.modes.rtc.pricePerUnit} (COGS ₱${cost.rtc.computedCost}, ${cost.rtc.computedMarginPct}%) | RTE ₱${item.modes.rte.pricePerPack} [${item.modes.rte.status}] (COGS ₱${cost.rte.computedCost}, ${cost.rte.computedMarginPct}%)`
      );
    }
    return;
  }

  const { auth, db } = getFirebaseAdmin();
  const now = FieldValue.serverTimestamp();
  const batch = db.batch();

  // 1. settings/store
  batch.set(
    db.collection(COLLECTIONS.SETTINGS).doc(DOC_IDS.STORE_SETTINGS),
    {
      ...SEED_STORE_SETTINGS,
      updatedAt: now,
    },
    { merge: true }
  );

  // 2. da_benchmarks/latest & system_meta/da_scraper_state
  batch.set(
    db.collection(COLLECTIONS.DA_BENCHMARKS).doc(DOC_IDS.DA_BENCHMARKS_LATEST),
    {
      ...SEED_DA_BENCHMARKS,
      updatedAt: now,
    }
  );
  batch.set(
    db.collection(COLLECTIONS.SYSTEM_META).doc(DOC_IDS.DA_SCRAPER_STATE),
    {
      lastProcessedUrl: SEED_DA_BENCHMARKS.sourcePdfUrl,
      rowCount: Object.keys(SEED_DA_BENCHMARKS.commodities).length,
      parserUsed: SEED_DA_BENCHMARKS.parserUsed,
      lastSyncedAt: now,
    }
  );

  // 3. ingredients/{ingredientId} (includes packaging pouches & labels)
  for (const ingredient of SEED_INGREDIENTS) {
    batch.set(db.collection(COLLECTIONS.INGREDIENTS).doc(ingredient.id), {
      ...ingredient,
      updatedAt: now,
    });
  }

  // 4. menu_items/{dishId} (public storefront-safe) & menu_costing/{dishId} (admin-only)
  for (const dish of menuItems) {
    batch.set(db.collection(COLLECTIONS.MENU_ITEMS).doc(dish.id), {
      ...dish,
      updatedAt: now,
    });
  }
  for (const costing of menuCostings) {
    batch.set(db.collection(COLLECTIONS.MENU_COSTING).doc(costing.dishId), {
      ...costing,
      updatedAt: now,
    });
  }

  await batch.commit();
  console.log("Seeded settings, DA benchmarks, ingredients, menu_items, and menu_costing.");

  // 5. Provision sample admin & rider Auth users + Custom Claims + users/{uid}
  for (const staff of STAFF_ACCOUNTS) {
    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(staff.email);
    } catch {
      userRecord = await auth.createUser({
        email: staff.email,
        displayName: staff.name,
        emailVerified: true,
      });
    }

    await auth.setCustomUserClaims(userRecord.uid, {
      role: staff.role,
      active: true,
    });

    await db
      .collection(COLLECTIONS.USERS)
      .doc(userRecord.uid)
      .set(
        {
          uid: userRecord.uid,
          name: staff.name,
          phone: staff.phone,
          email: staff.email,
          role: staff.role,
          active: true,
          ...(staff.assignedZones ? { assignedZones: staff.assignedZones } : {}),
          createdAt: now,
          updatedAt: now,
        },
        { merge: true }
      );

    console.log(`Provisioned ${staff.role}: ${staff.email} (uid=${userRecord.uid})`);
  }

  console.log("Milestone 1 seed completed successfully.");
}

run().catch((err) => {
  console.error("Seed failed:", err);
  process.exitCode = 1;
});
