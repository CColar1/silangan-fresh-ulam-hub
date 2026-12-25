import { CheckoutClient } from "@/components/checkout/CheckoutClient";
import { loadPublicCatalogSnapshot } from "@/lib/public-menu";
import type { MenuItem, StoreSettings } from "@/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Checkout",
};

export default async function CheckoutPage() {
  const snapshot = await loadPublicCatalogSnapshot();
  const nowIso = new Date().toISOString();
  const initialSettings: StoreSettings = {
    ...snapshot.settings,
    updatedAt: nowIso,
  };
  const initialMenuItems: MenuItem[] = snapshot.menuItems.map((item) => ({
    ...item,
    updatedAt: nowIso,
  }));

  return (
    <CheckoutClient
      initialSettings={initialSettings}
      initialMenuItems={initialMenuItems}
    />
  );
}
