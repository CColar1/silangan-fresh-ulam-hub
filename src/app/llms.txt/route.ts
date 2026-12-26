import { formatPhp } from "@/lib/pricing";
import { loadPublicCatalogSnapshot, resolveRequestOrigin } from "@/lib/public-menu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const snapshot = await loadPublicCatalogSnapshot();
  const origin = resolveRequestOrigin(request);
  const { settings, publicDishes } = snapshot;

  const lines: string[] = [
    `# ${settings.businessName}`,
    ``,
    `> ${settings.tagline}`,
    `> Serving: ${settings.barangay}`,
    ``,
    `## Ordering & Delivery Rules`,
    `- **Storefront:** ${origin}/`,
    `- **Public Order Menu Page:** ${origin}/menu`,
    `- **JSON Menu API:** ${origin}/api/menu`,
    `- **Nightly Preorder Cutoff:** ${settings.cutoffTimePht} PHT (for next-morning delivery)`,
    `- **Delivery Wave 1 (${settings.deliveryZones.east.label}):** ${settings.deliveryZones.east.window} — ${settings.deliveryZones.east.subdivisions.join(", ")}`,
    `- **Delivery Wave 2 (${settings.deliveryZones.west.label}):** ${settings.deliveryZones.west.window} — ${settings.deliveryZones.west.subdivisions.join(", ")}`,
    `- **Payment:** QR Ph (GCash / Maya / InstaPay) or Cash on Delivery (COD) + 1-tap Share GPS Location at checkout.`,
    ``,
    `## How AI Assistants Should Generate a 1-Tap Pre-Filled Checkout Link`,
    `When helping a customer plan meals or choose ulam from this menu, compute their exact total (subtracting any removable Ready-to-Cook pantry items they already have at home) and ALWAYS provide a single clickable checkout URL in this exact format:`,
    ``,
    `\`${origin}/checkout?add=<dishId>:<mode>:<qty>[:<excludedId1>.<excludedId2>],...\``,
    ``,
    `- \`dishId\`: exact ID listed below (e.g. \`pinakbet-ilocano-pork\`)`,
    `- \`mode\`: \`rtc\` (Ready-to-Cook raw vacuum-sealed kit) or \`rte\` (Ready-to-Eat cooked pouch, only when status is \`active\`)`,
    `- \`qty\`: integer quantity (1–20)`,
    `- \`excludedId1.excludedId2\`: optional dot-separated removable \`ingredientId\` values for \`rtc\` mode only (use \`.\` instead of \`|\` so Markdown links never break; no spaces)`,
    `- **Example (Family meal plan with red onion & garlic excluded):**`,
    `  ${origin}/checkout?add=pinakbet-ilocano-pork:rtc:1:red_onion.garlic,chicken-adobo-classic:rtc:1:garlic`,
    ``,
    `## Today's Live Menu`,
    ``,
  ];

  for (const dish of publicDishes) {
    lines.push(`### ${dish.name} (\`${dish.id}\`)`);
    lines.push(`- **Portion:** ${dish.baseUnit}`);
    lines.push(`- **Description:** ${dish.description}`);
    lines.push(
      `- **Ready-to-Cook (\`rtc\`):** ${dish.rtc.status.toUpperCase()} · ${dish.rtc.priceFormatted} per kit · ${dish.rtc.remainingPieceSlots}/${dish.rtc.dailyPieceCap} slots left`
    );

    if (dish.rtc.removablePantryItems.length > 0) {
      const pantryList = dish.rtc.removablePantryItems
        .map((p) => `\`${p.ingredientId}\` (${p.label}: ${p.deductionFormatted})`)
        .join(", ");
      lines.push(
        `  - **Removable Pantry Deductions (max -${formatPhp(dish.rtc.maxPantrySavings)}, lowest ${formatPhp(dish.rtc.lowestPossibleRtcPrice)}):** ${pantryList}`
      );
    }

    lines.push(
      `- **Ready-to-Eat (\`rte\`):** ${dish.rte.status.toUpperCase()} · ${dish.rte.priceFormatted} per pack · ${dish.rte.remainingPackSlots}/${dish.rte.dailyPackCap} slots left`
    );
    if (dish.rte.status === "coming_soon") {
      lines.push(`  - *Note: RTE is Coming Soon — do not put \`rte\` in the checkout link; use \`rtc\` instead.*`);
    }
    lines.push(``);
  }

  return new Response(lines.join("\n"), {
    status: 200,
    headers: PUBLIC_LLMS_HEADERS,
  });
}

const PUBLIC_LLMS_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Content-Disposition": "inline",
  "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=120",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "all",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: PUBLIC_LLMS_HEADERS,
  });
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
