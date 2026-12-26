"use client";

import { useEffect, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldCheck,
  X,
} from "lucide-react";
import { formatAuthError } from "@/lib/auth-errors";
import { useAuth } from "./AuthProvider";

function getDismissStorageKey(uid: string): string {
  return `silangan_pw_setup_prompted_v2_${uid}`;
}

/**
 * Prompts users who signed in with Google (and haven't linked a password yet)
 * to confirm their Google email as their username and set their password right
 * inside Silangan Fresh (no email or Spam folder needed).
 * Never interrupts in-progress checkouts, auth action links, or staff portals.
 */
export function PasswordSetupModal() {
  const pathname = usePathname() || "/";
  const { user, hasPasswordProvider, loading, configured, linkPasswordToAccount } = useAuth();

  const [open, setOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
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
    if (isExcludedRoute) {
      setOpen(false);
      return;
    }
    // Keep the confirmation state visible until the user taps Done
    if (hasPasswordProvider && !saved) {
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

    setSaved(false);
    setError(null);
    setNewPassword("");
    setConfirmPassword("");
    setOpen(true);
  }, [configured, loading, user, hasPasswordProvider, isExcludedRoute, saved]);

  function dismissModal() {
    if (user && typeof window !== "undefined") {
      window.sessionStorage.setItem(getDismissStorageKey(user.uid), "1");
    }
    setOpen(false);
  }

  async function handleSavePassword(e: FormEvent) {
    e.preventDefault();
    if (!user?.email) return;
    setError(null);

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match. Please re-enter both fields.");
      return;
    }

    setSaving(true);
    try {
      await linkPasswordToAccount(newPassword);
      setSaved(true);
      setNewPassword("");
      setConfirmPassword("");
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(getDismissStorageKey(user.uid), "saved");
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setSaving(false);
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
        if (!saving) dismissModal();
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
                Create Your Password
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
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

        {saved ? (
          <div className="space-y-4">
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-[#0F8A5F]/30 bg-[#E8F6F0] p-3.5 text-xs font-semibold text-[#1F2421]"
            >
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0F8A5F]" />
              <div>
                <p className="font-extrabold text-[#0F8A5F]">Password saved!</p>
                <p className="mt-1 leading-relaxed text-[#525B56]">
                  You can now sign in anytime using <strong>{user.email}</strong> + your new
                  password, or with 1-tap Google Sign-In.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissModal}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white"
            >
              Continue to Silangan Fresh
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSavePassword(e)} className="space-y-3">
            <p className="text-xs leading-relaxed text-[#525B56]">
              Your Google email is set as your username. Create a password right here so you can
              also sign in with username &amp; password — no email needed.
            </p>

            <div>
              <label
                htmlFor="modal-new-password"
                className="mb-1 block text-xs font-bold text-[#1F2421]"
              >
                New Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525B56]" />
                <input
                  id="modal-new-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] py-2.5 pl-9 pr-10 text-sm outline-none focus:border-[#0F8A5F]"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#525B56]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="modal-confirm-password"
                className="mb-1 block text-xs font-bold text-[#1F2421]"
              >
                Confirm Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525B56]" />
                <input
                  id="modal-confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#0F8A5F]"
                />
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#E8F6F0]/60 px-3 py-2 text-[11px] font-medium text-[#1F2421]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
              <span>Secured by Firebase Authentication. Google Sign-In continues working too.</span>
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
              type="submit"
              disabled={saving}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#0B6F4C] disabled:opacity-55"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? "Saving Password…" : "Save Password"}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={dismissModal}
              className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-[#E7E2D9] bg-white px-4 text-xs font-bold text-[#525B56] hover:text-[#1F2421]"
            >
              Skip for Now (Set up later in Profile)
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
