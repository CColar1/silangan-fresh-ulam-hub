import { NextResponse } from "next/server";
import { loadPublicCatalogSnapshot, resolveRequestOrigin } from "@/lib/public-menu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const snapshot = await loadPublicCatalogSnapshot();
  const origin = resolveRequestOrigin(request);

  return NextResponse.json(
    {
      businessName: snapshot.settings.businessName,
      tagline: snapshot.settings.tagline,
      barangay: snapshot.settings.barangay,
      currency: "PHP",
      cutoffTimePht: snapshot.settings.cutoffTimePht,
      paymentMethod: "QR Ph (GCash / Maya / InstaPay) or Cash on Delivery (COD)",
      deliveryZones: snapshot.settings.deliveryZones,
      links: {
        storefront: `${origin}/`,
        menuPage: `${origin}/menu`,
        llmsMenu: `${origin}/llms.txt`,
        checkoutBase: `${origin}/checkout`,
        preFilledCheckoutFormat: `${origin}/checkout?add=<dishId>:<rtc|rte>:<qty>[:<excludedId1>.<excludedId2>],...`,
        preFilledCheckoutExample: `${origin}/checkout?add=pinakbet-ilocano-pork:rtc:1:red_onion.garlic,chicken-adobo-classic:rtc:1:garlic`,
      },
      dishes: snapshot.publicDishes,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=120",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "all",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept",
      },
    }
  );
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept",
      "X-Robots-Tag": "all",
    },
  });
}
