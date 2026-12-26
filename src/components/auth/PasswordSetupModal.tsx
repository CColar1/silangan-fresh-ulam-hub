"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AlertTriangle, CheckCircle2, KeyRound, Mail, ShieldCheck, X } from "lucide-react";
import { formatAuthError } from "@/lib/auth-errors";
import { useAuth } from "./AuthProvider";

function getDismissStorageKey(uid: string): string {
  return `silangan_pw_setup_prompted_v1_${uid}`;
}

/**
 * Prompts users who signed in with Google (and haven't linked a password yet)
 * to confirm their Google email as their username and receive a password setup email.
 * Never interrupts in-progress checkouts, auth action links, or staff portals.
 */
export function PasswordSetupModal() {
  const pathname = usePathname() || "/";
  const { user, hasPasswordProvider, loading, configured, sendPasswordReset } = useAuth();

  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isExcludedRoute =
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/delivery");

  useEffect(() => {
    if (!configured || loading || !user || !user.email) {
      setOpen(false);
      return;
    }
    if (hasPasswordProvider || isExcludedRoute) {
      setOpen(false);
      return;
    }

    const signedInWithGoogle = user.providerData.some((p) => p.providerId === "google.com");
    if (!signedInWithGoogle) {
      setOpen(false);
      return;
    }

    if (typeof window !== "undefined") {
      const alreadyHandled = window.sessionStorage.getItem(getDismissStorageKey(user.uid));
      if (alreadyHandled) {
        return;
      }
    }

    setSent(false);
    setError(null);
    setOpen(true);
  }, [configured, loading, user, hasPasswordProvider, isExcludedRoute]);

  function dismissModal() {
    if (user && typeof window !== "undefined") {
      window.sessionStorage.setItem(getDismissStorageKey(user.uid), "1");
    }
    setOpen(false);
  }

  async function handleSendSetupEmail() {
    if (!user?.email) return;
    setError(null);
    setSending(true);
    try {
      await sendPasswordReset(user.email, "/account");
      setSent(true);
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(getDismissStorageKey(user.uid), "sent");
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setSending(false);
    }
  }

  if (!open || !user?.email) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-setup-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center"
      onClick={() => {
        if (!sending) dismissModal();
      }}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-3xl border border-[#E7E2D9] bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E8F6F0] text-[#0F8A5F]">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0F8A5F]">
                Silangan Fresh Account Setup
              </p>
              <h2
                id="password-setup-modal-title"
                className="mt-0.5 text-lg font-extrabold leading-tight text-[#1F2421]"
              >
                Set Up Your Password
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={dismissModal}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E7E2D9] text-[#525B56]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Locked Google Email as Username */}
        <div className="rounded-2xl border border-[#0F8A5F]/20 bg-[#FAF8F5] px-3.5 py-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#525B56]">
            Your Username (Google Email)
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 break-all text-sm font-extrabold text-[#1F2421]">
            <Mail className="h-4 w-4 shrink-0 text-[#0F8A5F]" />
            {user.email}
          </p>
        </div>

        {sent ? (
          <div className="space-y-4">
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-[#0F8A5F]/30 bg-[#E8F6F0] p-3.5 text-xs font-semibold text-[#1F2421]"
            >
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0F8A5F]" />
              <div>
                <p className="font-extrabold text-[#0F8A5F]">Password setup email sent!</p>
                <p className="mt-1 leading-relaxed text-[#525B56]">
                  Check your inbox (and Spam/Promotions folder) for <strong>{user.email}</strong>,
                  tap the link to choose your password, and you can sign in anytime with your
                  username &amp; password or Google.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissModal}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-[#525B56]">
              We&apos;ve set your Google email as your Silangan Fresh username. Would you like us to
              send a secure email link to <strong>{user.email}</strong> so you can set up a password
              for username &amp; password sign-in?
            </p>

            <div className="flex items-start gap-2 rounded-xl bg-[#E8F6F0]/60 px-3 py-2 text-[11px] font-medium text-[#1F2421]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
              <span>
                You can keep using 1-tap Google Sign-In too — setting a password simply gives you a
                second way to log in anytime.
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C24914]/30 bg-[#FCEEE8] px-3 py-2.5 text-xs font-bold text-[#C24914]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSendSetupEmail()}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#0B6F4C] disabled:opacity-55"
            >
              <Mail className="h-4 w-4" />
              {sending ? "Sending Setup Email…" : "Send Password Setup Email"}
            </button>

            <button
              type="button"
              disabled={sending}
              onClick={dismissModal}
              className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-[#E7E2D9] bg-white px-4 text-xs font-bold text-[#525B56] hover:text-[#1F2421]"
            >
              Skip for Now (Set up later in Profile)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
