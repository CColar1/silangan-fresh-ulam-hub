export interface DaCommodityRow {
  commodity: string;
  specification: string;
  prevailingPricePerKg: number;
}

export function slugifyCommodity(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

/**
 * Extracts the latest Daily Price Index PDF URL from the DA price monitoring page HTML.
 */
export function extractLatestDaPdfUrl(html: string): string | null {
  const regex = /href=["'](https?:\/\/[^"']*Daily-Price-Index[^"']*\.pdf)["']/i;
  const match = regex.exec(html);
  if (match?.[1]) return match[1];

  const fallback = /href=["'](https?:\/\/www\.da\.gov\.ph\/wp-content\/uploads\/[^"']+\.pdf)["']/i;
  const fallbackMatch = fallback.exec(html);
  return fallbackMatch?.[1] ?? null;
}

/**
 * Deterministically parses extracted PDF text lines from the DA Daily Price Index.
 * Looks for lines containing a commodity name, optional specification, and a prevailing PHP/kg price.
 */
export function parseDaSheetInCode(pdfText: string): Record<string, DaCommodityRow> {
  const commodities: Record<string, DaCommodityRow> = {};
  const lines = pdfText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 6);

  const rowRegex = /^([A-Za-z][A-Za-z0-9(),/&\-\s]{2,60}?)\s+(\d{2,4}(?:\.\d{1,2})?)(?:\s|$)/;

  for (const line of lines) {
    // Skip obvious headers/footers
    if (/^(commodity|source|prepared by|department of agriculture|price monitoring)/i.test(line)) {
      continue;
    }

    const match = rowRegex.exec(line);
    if (!match) continue;

    const rawName = match[1].trim();
    const price = Number(match[2]);
    if (!Number.isFinite(price) || price <= 5 || price > 5000) continue;

    const parts = rawName.split(",").map((p) => p.trim());
    const commodity = parts[0] || rawName;
    const specification = parts.slice(1).join(", ") || "NCR Prevailing";
    const slug = slugifyCommodity(commodity);
    if (!slug) continue;

    commodities[slug] = {
      commodity,
      specification,
      prevailingPricePerKg: Math.round(price * 100) / 100,
    };
  }

  return commodities;
}
