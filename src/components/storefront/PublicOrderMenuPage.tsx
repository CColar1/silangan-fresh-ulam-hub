import { headers } from "next/headers";
import { StorefrontClient } from "@/components/storefront/StorefrontClient";
import { buildMenuJsonLd, loadPublicCatalogSnapshot, resolveAppOrigin } from "@/lib/public-menu";
import type { MenuItem, StoreSettings } from "@/types";

async function resolveServerOrigin(): Promise<string> {
  try {
    const hdrs = await headers();
    const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
    const proto = hdrs.get("x-forwarded-proto") || "https";
    if (host) {
      const scheme =
        host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : proto;
      return `${scheme}://${host}`;
    }
  } catch {
    // Fall back to configured app origin
  }
  return resolveAppOrigin();
}

export async function PublicOrderMenuPage() {
  const [snapshot, origin] = await Promise.all([
    loadPublicCatalogSnapshot(),
    resolveServerOrigin(),
  ]);

  const nowIso = new Date().toISOString();
  const initialSettings: StoreSettings = {
    ...snapshot.settings,
    updatedAt: nowIso,
  };
  const initialMenuItems: MenuItem[] = snapshot.menuItems.map((item) => ({
    ...item,
    updatedAt: nowIso,
  }));

  const jsonLd = buildMenuJsonLd(snapshot, origin);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <StorefrontClient
        initialSettings={initialSettings}
        initialMenuItems={initialMenuItems}
      />
    </>
  );
}
