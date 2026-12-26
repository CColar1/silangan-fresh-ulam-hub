"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { formatPhp } from "@/lib/pricing";

export interface CleanSlateProposal {
  /** True when popped up automatically by the quarterly rollover check */
  isAutomaticPrompt: boolean;
  /** "YYYY-Q1".."YYYY-Q4" for quarterly rollover, or "MANUAL_CLEAN_SLATE" */
  quarterKey: string;
  title: string;
  subtitle: string;
  orderCount: number;
  stopCount: number;
  grossRevenue: number;
  orderIds: string[];
  stopIds: string[];
}

interface QuarterlyCleanSlateModalProps {
  proposal: CleanSlateProposal;
  processing: boolean;
  error: string | null;
  onApproveExportAndDelete: (options: { resetMenuSlots: boolean }) => Promise<void>;
  onExportOnly: () => void;
  onDismiss: (skipQuarter: boolean) => void;
}

export function QuarterlyCleanSlateModal({
  proposal,
  processing,
  error,
  onApproveExportAndDelete,
  onExportOnly,
  onDismiss,
}: QuarterlyCleanSlateModalProps) {
  const [approvedChecked, setApprovedChecked] = useState(false);
  const [resetMenuSlots, setResetMenuSlots] = useState(true);

  const totalDocs = proposal.orderCount + proposal.stopCount;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quarterly-clean-slate-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border-2 border-[#C24914]/40 bg-white p-5 shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FCEEE8] text-[#C24914]">
              <CalendarClock className="h-6 w-6" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FCEEE8] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#C24914]">
                {proposal.isAutomaticPrompt
                  ? "Quarterly Rollover Approval Required"
                  : "Clean Slate Approval Required"}
              </span>
              <h2
                id="quarterly-clean-slate-title"
                className="mt-1 text-lg font-extrabold leading-tight text-[#1F2421]"
              >
                {proposal.title}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-[#525B56]">{proposal.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={() => onDismiss(false)}
            aria-label="Close approval dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E7E2D9] text-[#525B56] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope Summary */}
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-[#E7E2D9] bg-[#FAF8F5] p-3 text-center tabular-nums">
          <div>
            <p className="text-lg font-extrabold text-[#1F2421]">{proposal.orderCount}</p>
            <p className="text-[11px] font-bold text-[#525B56]">Orders</p>
          </div>
          <div>
            <p className="text-lg font-extrabold text-[#1F2421]">{proposal.stopCount}</p>
            <p className="text-[11px] font-bold text-[#525B56]">Delivery Stops</p>
          </div>
          <div>
            <p className="text-lg font-extrabold text-[#0F8A5F]">
              {formatPhp(proposal.grossRevenue)}
            </p>
            <p className="text-[11px] font-bold text-[#525B56]">Recorded Sales</p>
          </div>
        </div>

        {/* 2-Step Sequence Explanation */}
        <div className="mt-4 space-y-2.5 rounded-2xl border border-[#0F8A5F]/25 bg-[#E8F6F0]/60 p-3.5 text-xs">
          <p className="font-extrabold text-[#0F8A5F]">What happens when you approve:</p>
          <div className="flex items-start gap-2 text-[#1F2421]">
            <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
            <p>
              <strong>1. Auto-Export First:</strong> Automatically downloads your{" "}
              <strong>Orders Ledger (CSV)</strong> and <strong>Full Archive Backup (JSON)</strong>{" "}
              to this device before anything is deleted.
            </p>
          </div>
          <div className="flex items-start gap-2 text-[#1F2421]">
            <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-[#C24914]" />
            <p>
              <strong>2. Clean Slate Reset:</strong> Permanently clears only the{" "}
              <strong>{totalDocs} exported records</strong> above so you start the quarter fresh.
            </p>
          </div>
          <div className="flex items-start gap-2 text-[#525B56]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
            <p>
              <strong>Kept Safe (Never Deleted):</strong> Your Menu &amp; Recipes, Ingredients &amp;
              Costing, Store Settings, QR Ph setup, and Staff/Customer accounts stay untouched.
            </p>
          </div>
        </div>

        {/* Options */}
        <div className="mt-4 space-y-2.5">
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2.5 text-xs font-semibold text-[#1F2421]">
            <input
              type="checkbox"
              checked={resetMenuSlots}
              disabled={processing}
              onChange={(e) => setResetMenuSlots(e.target.checked)}
              className="h-4 w-4 accent-[#0F8A5F]"
            />
            Reset daily menu pouch slots back to full capacity
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border-2 border-[#C24914]/35 bg-[#FCEEE8]/50 px-3 py-3 text-xs font-bold text-[#1F2421]">
            <input
              type="checkbox"
              checked={approvedChecked}
              disabled={processing}
              onChange={(e) => setApprovedChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#C24914]"
            />
            <span>
              I approve auto-exporting these reports and permanently deleting{" "}
              {proposal.orderCount} {proposal.orderCount === 1 ? "order" : "orders"} and{" "}
              {proposal.stopCount} delivery {proposal.stopCount === 1 ? "stop" : "stops"} for a
              clean slate.
            </span>
          </label>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-[#991B1B]/30 bg-[#FEE2E2] px-3 py-2.5 text-xs font-bold text-[#991B1B]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-4 space-y-2">
          <button
            type="button"
            disabled={!approvedChecked || processing || totalDocs === 0}
            onClick={() => void onApproveExportAndDelete({ resetMenuSlots })}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C24914] px-4 text-sm font-extrabold text-white transition disabled:opacity-45"
          >
            <CheckCircle2 className="h-4 w-4" />
            {processing
              ? "Exporting & Clearing Records…"
              : "Approve: Auto-Export & Clean Slate"}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={onExportOnly}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#0F8A5F]/40 bg-[#E8F6F0] px-3 text-xs font-extrabold text-[#0F8A5F] disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              Export Only (Keep Data)
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => onDismiss(false)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#E7E2D9] bg-white px-3 text-xs font-bold text-[#525B56] disabled:opacity-45"
            >
              Not Now
            </button>
          </div>

          {proposal.isAutomaticPrompt && (
            <button
              type="button"
              disabled={processing}
              onClick={() => onDismiss(true)}
              className="w-full py-1.5 text-center text-[11px] font-semibold text-[#525B56] underline underline-offset-2 disabled:opacity-40"
            >
              Keep records &amp; skip prompt for {proposal.quarterKey}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
