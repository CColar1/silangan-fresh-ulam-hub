"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  Download,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatPhp } from "@/lib/pricing";
import {
  buildPeriodReportSummary,
  formatQuarterKeyLabel,
  generateArchiveJson,
  generateDishSummaryCsv,
  generateOrdersLedgerCsv,
  getPhtQuarterContext,
  getQuarterKeyFromYmd,
  triggerFileDownload,
} from "@/lib/reports";
import type {
  DeliveryStop,
  MenuCosting,
  MenuItem,
  Order,
  QuarterlyRolloverMeta,
} from "@/types";
import type { CleanSlateProposal } from "./QuarterlyCleanSlateModal";

interface AdminReportsPanelProps {
  businessName: string;
  orders: Order[];
  stops: DeliveryStop[];
  menuItems: MenuItem[];
  costings: MenuCosting[];
  quarterlyMeta: QuarterlyRolloverMeta;
  canRunCleanSlate?: boolean;
  onToggleAutoPrompt: (nextEnabled: boolean) => Promise<void>;
  onRequestCleanSlate: (proposal: CleanSlateProposal) => void;
  onNotify: (msg: string) => void;
}

function formatMetaTimestamp(val: QuarterlyRolloverMeta["lastExportedAt"]): string {
  if (!val) return "Never";
  if (typeof val === "string") {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? val : d.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
  }
  if (val instanceof Date) {
    return val.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
  }
  if (typeof val === "object" && "toDate" in val && typeof val.toDate === "function") {
    return val.toDate().toLocaleString("en-PH", { timeZone: "Asia/Manila" });
  }
  if (typeof val === "object" && "seconds" in val && typeof val.seconds === "number") {
    return new Date(val.seconds * 1000).toLocaleString("en-PH", { timeZone: "Asia/Manila" });
  }
  return "Recently";
}

export function AdminReportsPanel({
  businessName,
  orders,
  stops,
  menuItems,
  costings,
  quarterlyMeta,
  canRunCleanSlate = true,
  onToggleAutoPrompt,
  onRequestCleanSlate,
  onNotify,
}: AdminReportsPanelProps) {
  const quarterCtx = useMemo(() => getPhtQuarterContext(new Date()), []);
  const [selectedPeriod, setSelectedPeriod] = useState<string>("all");
  const [togglingAuto, setTogglingAuto] = useState(false);

  // Discover all quarters present in orders + always include current & previous quarter
  const availableQuarters = useMemo(() => {
    const set = new Set<string>([quarterCtx.current.key, quarterCtx.previous.key]);
    for (const o of orders) {
      const q = getQuarterKeyFromYmd(o.deliveryDate);
      if (q !== "Unknown") set.add(q);
    }
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [orders, quarterCtx]);

  const filteredOrders = useMemo(() => {
    if (selectedPeriod === "all") return orders;
    return orders.filter((o) => getQuarterKeyFromYmd(o.deliveryDate) === selectedPeriod);
  }, [orders, selectedPeriod]);

  const filteredStops = useMemo(() => {
    if (selectedPeriod === "all") return stops;
    return stops.filter((s) => getQuarterKeyFromYmd(s.deliveryDate) === selectedPeriod);
  }, [stops, selectedPeriod]);

  const periodLabel =
    selectedPeriod === "all" ? "All Records" : formatQuarterKeyLabel(selectedPeriod);
  const periodSlug = selectedPeriod === "all" ? "all-records" : selectedPeriod.toLowerCase();

  const summary = useMemo(
    () => buildPeriodReportSummary(filteredOrders, filteredStops, costings, periodLabel),
    [filteredOrders, filteredStops, costings, periodLabel]
  );

  // Past-quarter records eligible for automatic quarterly clean slate
  const pastQuarterOrders = useMemo(
    () => orders.filter((o) => (o.deliveryDate || "") < quarterCtx.current.startDate),
    [orders, quarterCtx.current.startDate]
  );
  const pastQuarterStops = useMemo(
    () => stops.filter((s) => (s.deliveryDate || "") < quarterCtx.current.startDate),
    [stops, quarterCtx.current.startDate]
  );

  const pastQuarterRevenue = useMemo(
    () =>
      pastQuarterOrders.reduce(
        (sum, o) => sum + (o.fulfillmentStatus === "cancelled" ? 0 : Number(o.subtotal ?? 0)),
        0
      ),
    [pastQuarterOrders]
  );

  const allActiveRevenue = useMemo(
    () =>
      orders.reduce(
        (sum, o) => sum + (o.fulfillmentStatus === "cancelled" ? 0 : Number(o.subtotal ?? 0)),
        0
      ),
    [orders]
  );

  function handleExportOrdersCsv() {
    const csv = generateOrdersLedgerCsv(filteredOrders, filteredStops);
    const filename = `silangan-fresh-orders-${periodSlug}-${quarterCtx.todayYmd}.csv`;
    triggerFileDownload(csv, filename, "text/csv;charset=utf-8;");
    onNotify(`Exported ${filteredOrders.length} orders to ${filename}`);
  }

  function handleExportSummaryCsv() {
    const csv = generateDishSummaryCsv(summary);
    const filename = `silangan-fresh-sales-summary-${periodSlug}-${quarterCtx.todayYmd}.csv`;
    triggerFileDownload(csv, filename, "text/csv;charset=utf-8;");
    onNotify(`Exported dish & margin summary to ${filename}`);
  }

  function handleExportArchiveJson() {
    const json = generateArchiveJson({
      businessName,
      periodKey: selectedPeriod === "all" ? "ALL" : selectedPeriod,
      periodLabel,
      summary,
      orders: filteredOrders,
      stops: filteredStops,
      menuItems,
    });
    const filename = `silangan-fresh-archive-${periodSlug}-${quarterCtx.todayYmd}.json`;
    triggerFileDownload(json, filename, "application/json;charset=utf-8;");
    onNotify(`Exported full backup archive to ${filename}`);
  }

  function openPastQuarterApproval() {
    onRequestCleanSlate({
      isAutomaticPrompt: false,
      quarterKey: quarterCtx.previous.key,
      title: `Close ${quarterCtx.previous.label} & Earlier`,
      subtitle: `Auto-export and clear orders before ${quarterCtx.current.startDate} (${quarterCtx.current.label} orders stay untouched).`,
      orderCount: pastQuarterOrders.length,
      stopCount: pastQuarterStops.length,
      grossRevenue: pastQuarterRevenue,
      orderIds: pastQuarterOrders.map((o) => o.id),
      stopIds: pastQuarterStops.map((s) => s.orderId),
    });
  }

  function openFullCleanSlateApproval() {
    onRequestCleanSlate({
      isAutomaticPrompt: false,
      quarterKey: "MANUAL_CLEAN_SLATE",
      title: "Start Fresh — Clean Slate All Orders",
      subtitle:
        "Auto-export all current orders & delivery stops to CSV + JSON, then reset your ledger to zero.",
      orderCount: orders.length,
      stopCount: stops.length,
      grossRevenue: allActiveRevenue,
      orderIds: orders.map((o) => o.id),
      stopIds: stops.map((s) => s.orderId),
    });
  }

  async function handleToggleSwitch() {
    setTogglingAuto(true);
    try {
      await onToggleAutoPrompt(!quarterlyMeta.enabled);
    } finally {
      setTogglingAuto(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Period Selector & Instant Exports */}
      <section className="space-y-4 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#1F2421]">
              Sales &amp; Operations Reports
            </h2>
            <p className="text-xs text-[#525B56]">
              Export Excel-ready CSVs or a full JSON backup archive anytime.
            </p>
          </div>
          <select
            aria-label="Filter report period"
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2 text-xs font-extrabold text-[#1F2421]"
          >
            <option value="all">All Records ({orders.length})</option>
            {availableQuarters.map((qKey) => (
              <option key={qKey} value={qKey}>
                {formatQuarterKeyLabel(qKey)}
                {qKey === quarterCtx.current.key ? " (Current)" : ""}
              </option>
            ))}
          </select>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
          <div className="rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3">
            <p className="text-[11px] font-bold text-[#525B56]">Gross Sales</p>
            <p className="mt-1 text-lg font-extrabold text-[#0F8A5F]">
              {formatPhp(summary.grossRevenue)}
            </p>
            <p className="mt-0.5 text-[10px] font-semibold text-[#525B56]">
              QR Ph {formatPhp(summary.qrPhRevenue)} • COD {formatPhp(summary.codRevenue)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3">
            <p className="text-[11px] font-bold text-[#525B56]">Orders</p>
            <p className="mt-1 text-lg font-extrabold text-[#1F2421]">{summary.totalOrders}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-[#525B56]">
              {summary.deliveredOrders} delivered • {summary.activeOrders} active •{" "}
              {summary.cancelledOrders} cancelled
            </p>
          </div>
          <div className="rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3">
            <p className="text-[11px] font-bold text-[#525B56]">Pouches Sold</p>
            <p className="mt-1 text-lg font-extrabold text-[#C24914]">{summary.totalPouches}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-[#525B56]">
              {summary.rtcPouches} RTC • {summary.rtePouches} RTE
            </p>
          </div>
          <div className="rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3">
            <p className="text-[11px] font-bold text-[#525B56]">Wave &amp; Checkout Mix</p>
            <p className="mt-1 text-sm font-extrabold text-[#1F2421]">
              East {summary.eastOrders} / West {summary.westOrders}
            </p>
            <p className="mt-1 text-[10px] font-semibold text-[#525B56]">
              {summary.accountOrders} account • {summary.guestOrders} guest
            </p>
          </div>
        </div>

        {/* 1-Tap Export Buttons */}
        <div className="grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={handleExportOrdersCsv}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-3.5 text-xs font-extrabold text-white transition active:scale-[0.99]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Orders Ledger (CSV)
          </button>
          <button
            type="button"
            onClick={handleExportSummaryCsv}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#0F8A5F]/35 bg-[#E8F6F0] px-3.5 text-xs font-extrabold text-[#0F8A5F] transition active:scale-[0.99]"
          >
            <Download className="h-4 w-4" />
            Export Dish &amp; Profit Summary (CSV)
          </button>
          <button
            type="button"
            onClick={handleExportArchiveJson}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 text-xs font-extrabold text-[#1F2421] transition active:scale-[0.99]"
          >
            <FileJson className="h-4 w-4 text-[#C24914]" />
            Export Full Backup (JSON)
          </button>
        </div>
      </section>

      {/* Dish Breakdown Table */}
      <section className="overflow-x-auto rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#1F2421]">
            Dish Performance — {periodLabel}
          </h3>
          <span className="text-[11px] font-semibold text-[#525B56]">
            Excludes cancelled orders
          </span>
        </div>
        {summary.dishBreakdown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#E7E2D9] p-6 text-center text-xs font-semibold text-[#525B56]">
            No active or delivered orders recorded for {periodLabel}.
          </p>
        ) : (
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#E7E2D9] text-[#525B56]">
              <tr>
                <th className="py-2 pr-3">Dish</th>
                <th className="py-2 pr-3">Mode</th>
                <th className="py-2 pr-3 text-right">Pouches</th>
                <th className="py-2 pr-3 text-right">Revenue</th>
                <th className="py-2 pr-3 text-right">Est. Profit</th>
                <th className="py-2 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E2D9]">
              {summary.dishBreakdown.map((row) => (
                <tr key={`${row.dishId}-${row.mode}`}>
                  <td className="py-2 pr-3 font-bold text-[#1F2421]">{row.dishName}</td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        row.mode === "rtc"
                          ? "bg-[#E8F6F0] text-[#0F8A5F]"
                          : "bg-[#FCEEE8] text-[#C24914]"
                      }`}
                    >
                      {row.mode}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right font-bold">{row.pouchesSold}</td>
                  <td className="py-2 pr-3 text-right font-bold text-[#1F2421]">
                    {formatPhp(row.grossRevenue)}
                  </td>
                  <td className="py-2 pr-3 text-right font-extrabold text-[#0F8A5F]">
                    {formatPhp(row.estimatedProfit)}
                  </td>
                  <td className="py-2 text-right font-bold text-[#525B56]">
                    {row.marginPct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Quarterly Auto-Export & Clean Slate Schedule (Owner / Full Admin only) */}
      {canRunCleanSlate ? (
        <section className="space-y-4 rounded-2xl border-2 border-[#C24914]/30 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCEEE8] text-[#C24914]">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-[#1F2421]">
                  Quarterly Auto-Export &amp; Clean Slate
                </h3>
                <p className="mt-0.5 text-xs text-[#525B56]">
                  At the start of every new quarter (Jan 1, Apr 1, Jul 1, Oct 1 PHT), Merchant Hub
                  shows an <strong>approval popup</strong> to auto-export your previous quarter&apos;s
                  report and start fresh. Nothing is ever deleted without your approval.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={togglingAuto}
              onClick={() => void handleToggleSwitch()}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold transition ${
                quarterlyMeta.enabled
                  ? "bg-[#0F8A5F] text-white"
                  : "border border-[#E7E2D9] bg-[#FAF8F5] text-[#525B56]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {quarterlyMeta.enabled ? "Auto-Prompt: ON" : "Auto-Prompt: PAUSED"}
            </button>
          </div>

          {/* Schedule Status Grid */}
          <div className="grid gap-2.5 sm:grid-cols-3 text-xs tabular-nums">
            <div className="rounded-xl bg-[#FAF8F5] p-3">
              <p className="font-bold text-[#525B56]">Current Quarter (PHT)</p>
              <p className="mt-1 text-sm font-extrabold text-[#1F2421]">
                {quarterCtx.current.label}
              </p>
              <p className="mt-0.5 text-[11px] text-[#525B56]">
                {quarterCtx.current.startDate} to {quarterCtx.current.endDate}
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF8F5] p-3">
              <p className="font-bold text-[#525B56]">Next Quarterly Rollover</p>
              <p className="mt-1 text-sm font-extrabold text-[#C24914]">
                {quarterCtx.current.nextQuarterStartDate}
              </p>
              <p className="mt-0.5 text-[11px] text-[#525B56]">
                Popup asks your approval first
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF8F5] p-3">
              <p className="font-bold text-[#525B56]">Last Clean Slate</p>
              <p className="mt-1 text-sm font-extrabold text-[#0F8A5F]">
                {quarterlyMeta.lastCompletedQuarter
                  ? formatQuarterKeyLabel(quarterlyMeta.lastCompletedQuarter)
                  : quarterlyMeta.lastExportedAt
                    ? "Manual Clean Slate"
                    : "Not yet run"}
              </p>
              <p className="mt-0.5 text-[11px] text-[#525B56]">
                {quarterlyMeta.lastExportedAt
                  ? `${formatMetaTimestamp(quarterlyMeta.lastExportedAt)} (${quarterlyMeta.lastDeletedOrdersCount} orders cleared)`
                  : "No records cleared yet"}
              </p>
            </div>
          </div>

          {/* Safe Protection Notice */}
          <div className="flex items-start gap-2 rounded-xl bg-[#E8F6F0]/70 px-3 py-2.5 text-xs text-[#1F2421]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
            <p>
              <strong>Clean Slate only clears Orders &amp; Delivery Stops</strong> after your CSV +
              JSON backup downloads. Menu items, palengke costs, store settings, and accounts are
              always preserved.
            </p>
          </div>

          {/* Manual Trigger Buttons (Both open Approval Popup first!) */}
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={pastQuarterOrders.length === 0 && pastQuarterStops.length === 0}
              onClick={openPastQuarterApproval}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#C24914]/40 bg-[#FCEEE8] px-4 text-xs font-extrabold text-[#C24914] disabled:opacity-45"
            >
              <RefreshCw className="h-4 w-4" />
              {pastQuarterOrders.length > 0 || pastQuarterStops.length > 0
                ? `Close ${quarterCtx.previous.label} & Earlier (${pastQuarterOrders.length} orders)…`
                : `No Past-Quarter Orders (${quarterCtx.previous.label})`}
            </button>

            <button
              type="button"
              disabled={orders.length === 0 && stops.length === 0}
              onClick={openFullCleanSlateApproval}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#C24914] px-4 text-xs font-extrabold text-white disabled:opacity-45"
            >
              <Trash2 className="h-4 w-4" />
              Start Fresh / Clean Slate All ({orders.length} orders)…
            </button>
          </div>
        </section>
      ) : (
        <section className="flex items-start gap-2.5 rounded-2xl border border-[#E7E2D9] bg-[#FAF8F5] p-4 text-xs text-[#525B56]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
          <p>
            You can view and export all sales &amp; operations reports above.{" "}
            <strong className="text-[#1F2421]">Quarterly Clean Slate</strong> record deletion is
            restricted to Full Admin / Owner accounts.
          </p>
        </section>
      )}
    </div>
  );
}
