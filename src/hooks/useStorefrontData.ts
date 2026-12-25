"use client";

import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import { getFirebaseServices, isFirebaseConfigured } from "@/lib/firebase/client";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { buildSeedCatalogWithCosting, SEED_STORE_SETTINGS } from "@/lib/seed-data";
import type { MenuItem, StoreSettings } from "@/types";

const FALLBACK_SETTINGS: StoreSettings = {
  ...SEED_STORE_SETTINGS,
  updatedAt: new Date().toISOString(),
};

const FALLBACK_MENU: MenuItem[] = buildSeedCatalogWithCosting().menuItems.map((item) => ({
  ...item,
  updatedAt: new Date().toISOString(),
}));

export interface UseStorefrontDataOptions {
  initialSettings?: StoreSettings;
  initialMenuItems?: MenuItem[];
}

export function useStorefrontData(options?: UseStorefrontDataOptions): {
  settings: StoreSettings;
  menuItems: MenuItem[];
  loading: boolean;
  isDemoMode: boolean;
} {
  const configured = isFirebaseConfigured();
  const hasInitialMenu = Boolean(options?.initialMenuItems && options.initialMenuItems.length > 0);
  const [settings, setSettings] = useState<StoreSettings>(
    options?.initialSettings ?? FALLBACK_SETTINGS
  );
  const [menuItems, setMenuItems] = useState<MenuItem[]>(
    hasInitialMenu ? options!.initialMenuItems! : FALLBACK_MENU
  );
  const [loading, setLoading] = useState<boolean>(configured && !hasInitialMenu);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(!configured);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      setIsDemoMode(true);
      return;
    }

    const { db } = getFirebaseServices();
    let settingsLoaded = false;
    let menuLoaded = false;

    const markReady = () => {
      if (settingsLoaded && menuLoaded) {
        setLoading(false);
      }
    };

    const unsubSettings = onSnapshot(
      doc(db, COLLECTIONS.SETTINGS, DOC_IDS.STORE_SETTINGS),
      (snap) => {
        if (snap.exists()) {
          setSettings(snap.data() as StoreSettings);
          setIsDemoMode(false);
        }
        settingsLoaded = true;
        markReady();
      },
      () => {
        settingsLoaded = true;
        setIsDemoMode(true);
        markReady();
      }
    );

    const menuQuery = query(
      collection(db, COLLECTIONS.MENU_ITEMS),
      orderBy("sortOrder", "asc")
    );
    const unsubMenu = onSnapshot(
      menuQuery,
      (snap) => {
        if (!snap.empty) {
          setMenuItems(snap.docs.map((d) => d.data() as MenuItem));
          setIsDemoMode(false);
        }
        menuLoaded = true;
        markReady();
      },
      () => {
        menuLoaded = true;
        setIsDemoMode(true);
        markReady();
      }
    );

    return () => {
      unsubSettings();
      unsubMenu();
    };
  }, [configured]);

  return { settings, menuItems, loading, isDemoMode };
}
