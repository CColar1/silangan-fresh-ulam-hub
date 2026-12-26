import type { DeliveryStop, MenuCosting, MenuItem, Order } from "@/types";

export interface QuarterInfo {
  /** Format: "YYYY-Q1" .. "YYYY-Q4" */
  key: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  label: string;
  /** Inclusive YYYY-MM-DD start date in Asia/Manila (PHT) */
  startDate: string;
  /** Inclusive YYYY-MM-DD end date in Asia/Manila (PHT) */
  endDate: string;
  /** First day of the next quarter in YYYY-MM-DD */
  nextQuarterStartDate: string;
}

export interface DishReportRow {
  dishId: string;
  dishName: string;
  mode: "rtc" | "rte";
  pouchesSold: number;
  grossRevenue: number;
  estimatedCost: number;
  estimatedProfit: number;
  marginPct: number;
}

export interface PeriodReportSummary {
  periodLabel: string;
  totalOrders: number;
  deliveredOrders: number;
  activeOrders: number;
  cancelledOrders: number;
  issueOrders: number;
  grossRevenue: number;
  qrPhRevenue: number;
  qrPhOrders: number;
  codRevenue: number;
  codOrders: number;
  totalPouches: number;
  rtcPouches: number;
  rtePouches: number;
  eastOrders: number;
  westOrders: number;
  guestOrders: number;
  accountOrders: number;
  dishBreakdown: DishReportRow[];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getQuarterBounds(year: number, quarter: 1 | 2 | 3 | 4): QuarterInfo {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const endDay = endMonth === 3 ? 31 : endMonth === 6 ? 30 : endMonth === 9 ? 30 : 31;
  const nextYear = quarter === 4 ? year + 1 : year;
  const nextMonth = quarter === 4 ? 1 : endMonth + 1;

  return {
    key: `${year}-Q${quarter}`,
    year,
    quarter,
    label: `Q${quarter} ${year}`,
    startDate: `${year}-${pad2(startMonth)}-01`,
    endDate: `${year}-${pad2(endMonth)}-${pad2(endDay)}`,
    nextQuarterStartDate: `${nextYear}-${pad2(nextMonth)}-01`,
  };
}

/**
 * Returns current & previous calendar quarter metadata in Asia/Manila (PHT).
 */
export function getPhtQuarterContext(now: Date = new Date()): {
  todayYmd: string;
  current: QuarterInfo;
  previous: QuarterInfo;
} {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const todayYmd = fmt.format(now); // YYYY-MM-DD
  const [yStr, mStr] = todayYmd.split("-");
  const year = Number(yStr) || now.getUTCFullYear();
  const month = Number(mStr) || now.getUTCMonth() + 1;
  const q = (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;

  const current = getQuarterBounds(year, q);
  const prevYear = q === 1 ? year - 1 : year;
  const prevQ = (q === 1 ? 4 : q - 1) as 1 | 2 | 3 | 4;
  const previous = getQuarterBounds(prevYear, prevQ);

  return { todayYmd, current, previous };
}

/**
 * Parses a YYYY-MM-DD delivery date into its quarter key (e.g. "2026-Q4").
 */
export function getQuarterKeyFromYmd(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec((ymd ?? "").trim());
  if (!match) return "Unknown";
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return "Unknown";
  const q = Math.floor((month - 1) / 3) + 1;
  return `${year}-Q${q}`;
}

export function formatQuarterKeyLabel(key: string): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(key);
  if (!match) return key;
  return `Q${match[2]} ${match[1]}`;
}

function toIsoStringSafe(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (val instanceof Date) return val.toISOString();
  if (
    typeof val === "object" &&
    "toDate" in val &&
    typeof (val as { toDate?: unknown }).toDate === "function"
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return "";
    }
  }
  if (
    typeof val === "object" &&
    "seconds" in val &&
    typeof (val as { seconds?: unknown }).seconds === "number"
  ) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return "";
}

/**
 * CSV cell escaping with formula-injection protection (prefixes =, +, -, @, \t, \r).
 */
export function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? "" : String(raw);
  str = str.replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPeriodReportSummary(
  orders: Order[],
  stops: DeliveryStop[],
  costings: MenuCosting[],
  periodLabel: string
): PeriodReportSummary {
  const stopByOrderId = new Map<string, DeliveryStop>();
  for (const s of stops) stopByOrderId.set(s.orderId, s);

  const costingByDishId = new Map<string, MenuCosting>();
  for (const c of costings) costingByDishId.set(c.dishId, c);

  let deliveredOrders = 0;
  let activeOrders = 0;
  let cancelledOrders = 0;
  let issueOrders = 0;
  let grossRevenue = 0;
  let qrPhRevenue = 0;
  let qrPhOrders = 0;
  let codRevenue = 0;
  let codOrders = 0;
  let totalPouches = 0;
  let rtcPouches = 0;
  let rtePouches = 0;
  let eastOrders = 0;
  let westOrders = 0;
  let guestOrders = 0;
  let accountOrders = 0;

  const dishAgg = new Map<string, DishReportRow>();

  for (const order of orders) {
    const stop = stopByOrderId.get(order.id);
    const effectiveStatus =
      order.fulfillmentStatus === "cancelled"
        ? "cancelled"
        : stop?.fulfillmentStatus ?? order.fulfillmentStatus;

    if (effectiveStatus === "cancelled") {
      cancelledOrders += 1;
      continue;
    }

    if (effectiveStatus === "delivered") deliveredOrders += 1;
    else if (effectiveStatus === "issue") issueOrders += 1;
    else activeOrders += 1;

    const sub = Number(order.subtotal ?? 0);
    grossRevenue += sub;

    if (order.payment.method === "cod") {
      codOrders += 1;
      codRevenue += sub;
    } else {
      qrPhOrders += 1;
      qrPhRevenue += sub;
    }

    if (order.zone === "west") westOrders += 1;
    else eastOrders += 1;

    if (order.isGuest) guestOrders += 1;
    else accountOrders += 1;

    for (const item of order.items) {
      const qty = Number(item.qty ?? 0);
      totalPouches += qty;
      if (item.mode === "rte") rtePouches += qty;
      else rtcPouches += qty;

      const key = `${item.dishId}::${item.mode}`;
      const costing = costingByDishId.get(item.dishId);
      const unitCost =
        item.mode === "rte"
          ? costing?.rte.computedCost ?? 0
          : costing?.rtc.computedCost ?? 0;
      const lineRev = Number(item.lineTotal ?? 0);
      const lineCost = Math.round(unitCost * qty * 100) / 100;

      const existing = dishAgg.get(key);
      if (existing) {
        existing.pouchesSold += qty;
        existing.grossRevenue = Math.round((existing.grossRevenue + lineRev) * 100) / 100;
        existing.estimatedCost = Math.round((existing.estimatedCost + lineCost) * 100) / 100;
        existing.estimatedProfit =
          Math.round((existing.grossRevenue - existing.estimatedCost) * 100) / 100;
        existing.marginPct =
          existing.grossRevenue > 0
            ? Math.round((existing.estimatedProfit / existing.grossRevenue) * 1000) / 10
            : 0;
      } else {
        const profit = Math.round((lineRev - lineCost) * 100) / 100;
        dishAgg.set(key, {
          dishId: item.dishId,
          dishName: item.dishName,
          mode: item.mode,
          pouchesSold: qty,
          grossRevenue: Math.round(lineRev * 100) / 100,
          estimatedCost: lineCost,
          estimatedProfit: profit,
          marginPct: lineRev > 0 ? Math.round((profit / lineRev) * 1000) / 10 : 0,
        });
      }
    }
  }

  const dishBreakdown = [...dishAgg.values()].sort((a, b) => b.grossRevenue - a.grossRevenue);

  return {
    periodLabel,
    totalOrders: orders.length,
    deliveredOrders,
    activeOrders,
    cancelledOrders,
    issueOrders,
    grossRevenue: Math.round(grossRevenue * 100) / 100,
    qrPhRevenue: Math.round(qrPhRevenue * 100) / 100,
    qrPhOrders,
    codRevenue: Math.round(codRevenue * 100) / 100,
    codOrders,
    totalPouches,
    rtcPouches,
    rtePouches,
    eastOrders,
    westOrders,
    guestOrders,
    accountOrders,
    dishBreakdown,
  };
}

export function generateOrdersLedgerCsv(
  orders: Order[],
  stops: DeliveryStop[]
): string {
  const stopByOrderId = new Map<string, DeliveryStop>();
  for (const s of stops) stopByOrderId.set(s.orderId, s);

  const headers = [
    "Order ID",
    "Delivery Date",
    "Quarter",
    "Created At",
    "Customer Name",
    "Account Type",
    "Phone",
    "House Address",
    "Subdivision",
    "Zone",
    "Delivery Window",
    "Payment Method",
    "OCR Status",
    "Payment Ref",
    "Fulfillment Status",
    "Items",
    "Pantry Exclusions",
    "Add-Ons",
    "Total Pouches",
    "Subtotal (PHP)",
    "Dispatched At",
    "Delivered At",
    "Issue Reason",
  ];

  const sorted = [...orders].sort((a, b) =>
    (a.deliveryDate || "").localeCompare(b.deliveryDate || "")
  );

  const rows = sorted.map((order) => {
    const stop = stopByOrderId.get(order.id);
    const effectiveStatus =
      order.fulfillmentStatus === "cancelled"
        ? "cancelled"
        : stop?.fulfillmentStatus ?? order.fulfillmentStatus;
    const itemsText = order.items
      .map((i) => `${i.qty}x ${i.mode.toUpperCase()} ${i.dishName}`)
      .join(" | ");
    const exclusionsText = order.items
      .flatMap((i) => i.excludedLabels)
      .filter(Boolean)
      .join(", ");
    const addOnsText = order.items
      .flatMap((i) => i.addOnLabels)
      .filter(Boolean)
      .join(", ");
    const pouches = order.items.reduce((sum, i) => sum + Number(i.qty ?? 0), 0);

    return [
      order.id,
      order.deliveryDate,
      getQuarterKeyFromYmd(order.deliveryDate),
      toIsoStringSafe(order.createdAt),
      order.customer.name,
      order.isGuest ? "Guest" : "Account",
      order.customer.phone,
      order.customer.houseAddress,
      order.customer.subdivision,
      order.zone.toUpperCase(),
      order.deliveryWindow,
      order.payment.method === "cod" ? "COD" : "QR Ph",
      order.payment.ocrStatus,
      order.payment.refNumber ?? "",
      effectiveStatus,
      itemsText,
      exclusionsText,
      addOnsText,
      pouches,
      Number(order.subtotal ?? 0).toFixed(2),
      toIsoStringSafe(stop?.dispatchedAt ?? order.delivery?.dispatchedAt),
      toIsoStringSafe(stop?.deliveredAt ?? order.delivery?.deliveredAt),
      stop?.issueReason ?? order.delivery?.issueReason ?? "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  // Prefix UTF-8 BOM so Microsoft Excel renders Peso signs and Filipino names cleanly
  return `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}\r\n`;
}

export function generateDishSummaryCsv(summary: PeriodReportSummary): string {
  const headers = [
    "Period",
    "Dish Name",
    "Mode",
    "Pouches Sold",
    "Gross Revenue (PHP)",
    "Est. Cost (PHP)",
    "Est. Profit (PHP)",
    "Margin (%)",
  ];

  const rows = summary.dishBreakdown.map((row) =>
    [
      summary.periodLabel,
      row.dishName,
      row.mode.toUpperCase(),
      row.pouchesSold,
      row.grossRevenue.toFixed(2),
      row.estimatedCost.toFixed(2),
      row.estimatedProfit.toFixed(2),
      row.marginPct.toFixed(1),
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  const totalsRow = [
    summary.periodLabel,
    "TOTAL (NON-CANCELLED)",
    "ALL",
    summary.totalPouches,
    summary.grossRevenue.toFixed(2),
    summary.dishBreakdown.reduce((s, r) => s + r.estimatedCost, 0).toFixed(2),
    summary.dishBreakdown.reduce((s, r) => s + r.estimatedProfit, 0).toFixed(2),
    summary.grossRevenue > 0
      ? (
          (summary.dishBreakdown.reduce((s, r) => s + r.estimatedProfit, 0) /
            summary.grossRevenue) *
          100
        ).toFixed(1)
      : "0.0",
  ]
    .map(escapeCsvCell)
    .join(",");

  return `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}${rows.length ? "\r\n" : ""}${totalsRow}\r\n`;
}

export function generateArchiveJson(params: {
  businessName: string;
  periodKey: string;
  periodLabel: string;
  summary: PeriodReportSummary;
  orders: Order[];
  stops: DeliveryStop[];
  menuItems: MenuItem[];
}): string {
  const sanitizedOrders = params.orders.map((o) => {
    const copy = { ...o } as Record<string, unknown>;
    delete copy.trackingTokenHash;
    return {
      ...copy,
      createdAt: toIsoStringSafe(o.createdAt),
      updatedAt: toIsoStringSafe(o.updatedAt),
      editableUntil: toIsoStringSafe(o.editableUntil),
    };
  });

  const sanitizedStops = params.stops.map((s) => ({
    ...s,
    // Keep lightweight summary without huge inline base64 blobs bloating JSON if needed,
    // or retain podPhotoUrl flag for auditability
    hasPodPhoto: Boolean(s.podPhotoUrl),
    podPhotoUrl: s.podPhotoUrl?.startsWith("https://") ? s.podPhotoUrl : undefined,
    dispatchedAt: toIsoStringSafe(s.dispatchedAt),
    deliveredAt: toIsoStringSafe(s.deliveredAt),
    updatedAt: toIsoStringSafe(s.updatedAt),
  }));

  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      businessName: params.businessName,
      periodKey: params.periodKey,
      periodLabel: params.periodLabel,
      summary: params.summary,
      menuSnapshot: params.menuItems.map((m) => ({
        id: m.id,
        name: m.name,
        rtcPrice: m.modes.rtc.pricePerUnit,
        rtePrice: m.modes.rte.pricePerPack,
      })),
      orders: sanitizedOrders,
      deliveryStops: sanitizedStops,
    },
    null,
    2
  );
}

/**
 * Triggers a browser file download immediately (safe on mobile Safari & desktop).
 */
export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
