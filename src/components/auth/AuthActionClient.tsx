"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  Store,
} from "lucide-react";
import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from "firebase/auth";
import { getFirebaseServices, isFirebaseConfigured } from "@/lib/firebase/client";

type ActionPhase = "verifying" | "ready_reset" | "success" | "error";

function resolveSafeContinueHref(raw: string | null): string {
  if (!raw) return "/admin";
  try {
    const parsed = new URL(raw, typeof window !== "undefined" ? window.location.origin : "https://silangan-fresh.cloud.run");
    if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/admin";
    }
    if (
      parsed.hostname === "silangan-fresh.cloud.run" ||
      parsed.hostname === "silangan-fresh-ulam-hub.vercel.app"
    ) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/admin";
    }
  } catch {
    // Fallback to /admin
  }
  return "/admin";
}

function mapActionError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/expired-action-code":
      return "This password reset link has expired. Please request a fresh reset link from the Sign-In page.";
    case "auth/invalid-action-code":
      return "This link is invalid or has already been used. Please request a new link if you still need to reset your password.";
    case "auth/user-disabled":
      return "This account has been disabled. Please contact the Silangan Fresh store owner.";
    case "auth/weak-password":
      return "Please choose a stronger password (at least 8 characters with letters and numbers).";
    default:
      return err instanceof Error
        ? err.message
        : "We could not verify this link. Please request a new one.";
  }
}

export function AuthActionClient() {
  const searchParams = useSearchParams();
  const mode = (searchParams.get("mode") ?? "").trim();
  const oobCode = (searchParams.get("oobCode") ?? "").trim();
  const continueHref = useMemo(
    () => resolveSafeContinueHref(searchParams.get("continueUrl")),
    [searchParams]
  );

  const [phase, setPhase] = useState<ActionPhase>("verifying");
  const [accountEmail, setAccountEmail] = useState<string>("");
  const [successMessage, setSuccessMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;

    async function runVerification() {
      if (!isFirebaseConfigured()) {
        setErrorMessage("Firebase authentication is not configured in this environment.");
        setPhase("error");
        return;
      }

      if (!mode || !oobCode) {
        setErrorMessage(
          "Missing or incomplete recovery link. Please open the full link from your Silangan Fresh email or request a new password reset."
        );
        setPhase("error");
        return;
      }

      const { auth } = getFirebaseServices();

      try {
        if (mode === "resetPassword") {
          const email = await verifyPasswordResetCode(auth, oobCode);
          if (cancelled) return;
          setAccountEmail(email);
          setPhase("ready_reset");
        } else if (mode === "verifyEmail") {
          await applyActionCode(auth, oobCode);
          if (cancelled) return;
          setSuccessMessage("Your email address has been verified. You can now sign in.");
          setPhase("success");
        } else if (mode === "recoverEmail") {
          const info = await checkActionCode(auth, oobCode);
          await applyActionCode(auth, oobCode);
          if (cancelled) return;
          setAccountEmail(info.data.email ?? "");
          setSuccessMessage(
            "Your account email has been restored. We recommend updating your password right away."
          );
          setPhase("success");
        } else {
          setErrorMessage("Unsupported account action link.");
          setPhase("error");
        }
      } catch (err) {
        if (cancelled) return;
        setErrorMessage(mapActionError(err));
        setPhase("error");
      }
    }

    void runVerification();
    return () => {
      cancelled = true;
    };
  }, [mode, oobCode]);

  async function handleSubmitNewPassword(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (newPassword.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match. Please re-enter both fields.");
      return;
    }

    setSubmitting(true);
    try {
      const { auth } = getFirebaseServices();
      await confirmPasswordReset(auth, oobCode, newPassword);
      setSuccessMessage(
        `Your password for ${accountEmail || "your account"} has been updated. You can now sign in with your new password.`
      );
      setPhase("success");
    } catch (err) {
      setErrorMessage(mapActionError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="space-y-5 rounded-3xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
        {/* Branded Header */}
        <div className="flex items-center gap-3 border-b border-[#E7E2D9] pb-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E8F6F0] text-[#0F8A5F]">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F8A5F]">
              Silangan Fresh • Ulam Hub
            </p>
            <h1 className="text-lg font-extrabold text-[#1F2421]">
              {mode === "verifyEmail"
                ? "Email Verification"
                : mode === "recoverEmail"
                  ? "Email Recovery"
                  : "Reset Your Password"}
            </h1>
          </div>
        </div>

        {/* State 1: Verifying code */}
        {phase === "verifying" && (
          <div className="space-y-2 py-6 text-center">
            <Lock className="mx-auto h-7 w-7 animate-pulse text-[#0F8A5F]" />
            <p className="text-sm font-bold text-[#1F2421]">Verifying your secure link…</p>
            <p className="text-xs text-[#525B56]">
              Checking your Silangan Fresh account recovery request.
            </p>
          </div>
        )}

        {/* State 2: Ready to set new password */}
        {phase === "ready_reset" && (
          <form onSubmit={(e) => void handleSubmitNewPassword(e)} className="space-y-4">
            <div className="rounded-xl bg-[#FAF8F5] px-3.5 py-2.5 text-xs">
              <p className="font-semibold text-[#525B56]">Resetting password for</p>
              <p className="mt-0.5 font-extrabold text-[#1F2421]">{accountEmail}</p>
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="mb-1 block text-xs font-bold text-[#1F2421]"
              >
                New Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525B56]" />
                <input
                  id="new-password"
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
                htmlFor="confirm-password"
                className="mb-1 block text-xs font-bold text-[#1F2421]"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525B56]" />
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#0F8A5F]"
                />
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#991B1B]/30 bg-[#FEF2F2] px-3 py-2.5 text-xs font-semibold text-[#991B1B]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white transition hover:bg-[#0B6F4C] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Updating Password…" : "Save New Password"}
            </button>
          </form>
        )}

        {/* State 3: Success */}
        {phase === "success" && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#0F8A5F]/30 bg-[#E8F6F0] p-4 text-center">
              {mode === "verifyEmail" ? (
                <MailCheck className="mx-auto h-8 w-8 text-[#0F8A5F]" />
              ) : (
                <CheckCircle2 className="mx-auto h-8 w-8 text-[#0F8A5F]" />
              )}
              <p className="mt-2 text-sm font-extrabold text-[#0F8A5F]">All Set!</p>
              <p className="mt-1 text-xs font-medium text-[#1F2421]">{successMessage}</p>
            </div>
            <Link
              href={continueHref}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white transition hover:bg-[#0B6F4C]"
            >
              Continue to Sign In
            </Link>
          </div>
        )}

        {/* State 4: Invalid / expired link */}
        {phase === "error" && (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#991B1B]/30 bg-[#FEF2F2] p-4 text-xs font-semibold text-[#991B1B]"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <Link
              href="/admin"
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C24914] px-4 text-sm font-extrabold text-white"
            >
              Request a New Reset Link
            </Link>
          </div>
        )}

        {/* Footer */}
        <div className="border-t border-[#E7E2D9] pt-3 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-bold text-[#525B56] hover:text-[#1F2421]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Silangan Fresh Storefront
          </Link>
        </div>
      </div>
    </main>
  );
}
