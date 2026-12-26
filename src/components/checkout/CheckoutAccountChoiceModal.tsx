"use client";

import { LogIn, PackageSearch, UserRoundCheck, X } from "lucide-react";

interface CheckoutAccountChoiceModalProps {
  open: boolean;
  busy: boolean;
  error?: string | null;
  onClose: () => void;
  onSignInAndComplete: () => void;
  onContinueAsGuest: () => void;
}

export function CheckoutAccountChoiceModal({
  open,
  busy,
  error,
  onClose,
  onSignInAndComplete,
  onContinueAsGuest,
}: CheckoutAccountChoiceModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-choice-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:items-center"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-2xl border border-[#E7E2D9] bg-[#FAF8F5] p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F8A5F]">
              Almost Done — Track Your Order
            </p>
            <h2 id="checkout-choice-title" className="mt-0.5 text-lg font-extrabold text-[#1F2421]">
              How would you like to complete this order?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#525B56]">
              Create or sign in to an account to keep all your orders synced across devices, or
              checkout as a guest with live order tracking on this device.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E7E2D9] bg-white text-[#525B56]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onSignInAndComplete}
            className="flex w-full items-start gap-3 rounded-2xl border-2 border-[#0F8A5F] bg-[#0F8A5F] p-4 text-left text-white shadow-xs transition hover:bg-[#0B6F4C] disabled:opacity-60"
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <UserRoundCheck className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-sm font-extrabold">
                <LogIn className="h-4 w-4" />
                Create / Sign In with Google &amp; Complete Order
              </span>
              <span className="mt-0.5 block text-xs text-white/90">
                Save your order history across devices, track status anytime, and pre-fill future
                checkouts.
              </span>
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onContinueAsGuest}
            className="flex w-full items-start gap-3 rounded-2xl border-2 border-[#E7E2D9] bg-white p-4 text-left text-[#1F2421] shadow-xs transition hover:border-[#C24914] disabled:opacity-60"
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FCEEE8] text-[#C24914]">
              <PackageSearch className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold">
                Complete as Guest &amp; Keep Tracking
              </span>
              <span className="mt-0.5 block text-xs text-[#525B56]">
                No account needed — get a live order status tracker saved on this device plus a
                copyable tracking link.
              </span>
            </span>
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-[#C24914]/30 bg-[#FCEEE8] px-3 py-2 text-xs font-bold text-[#C24914]"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
