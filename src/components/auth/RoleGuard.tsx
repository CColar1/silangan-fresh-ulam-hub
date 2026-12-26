"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, LogIn, Mail, ShieldAlert } from "lucide-react";
import { useAuth } from "./AuthProvider";
import { isHubRole } from "@/lib/rbac";
import type { UserRole } from "@/types";

interface RoleGuardProps {
  allowedRoles: UserRole[];
  portalName: string;
  children: ReactNode;
}

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password. Please try again or use Forgot Password.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many login attempts. Please wait a few minutes or reset your password.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Use Sign in with Google or enable Email/Password there.";
    case "auth/popup-closed-by-user":
      return "Google sign-in popup was closed before finishing. Please try again.";
    case "auth/network-request-failed":
      return "Network error. Please check your connection and try again.";
    default:
      return err instanceof Error ? err.message : "Unable to sign in right now. Please try again.";
  }
}

export function RoleGuard({ allowedRoles, portalName, children }: RoleGuardProps) {
  const {
    user,
    role,
    active,
    loading,
    configured,
    signInWithGoogle,
    signInWithEmail,
    sendPasswordReset,
    signOut,
  } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState<string | null>(null);

  async function handleGoogleLogin() {
    setAuthError(null);
    setResetSent(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setResetSent(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setAuthError("Please enter your merchant/staff email address.");
      return;
    }

    setBusy(true);
    try {
      if (forgotMode) {
        await sendPasswordReset(trimmedEmail);
        setResetSent(
          `Password reset link sent to ${trimmedEmail}. Check your inbox (and spam folder), then return here to sign in.`
        );
      } else {
        if (!password) {
          setAuthError("Please enter your password.");
          setBusy(false);
          return;
        }
        await signInWithEmail(trimmedEmail, password);
      }
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="rounded-2xl border border-[#E7E2D9] bg-white px-6 py-5 text-sm font-medium text-[#525B56] shadow-xs">
          Verifying {portalName} access…
        </div>
      </div>
    );
  }

  if (!configured) {
    return (
      <>
        <div
          role="status"
          className="border-b border-[#C24914]/25 bg-[#FCEEE8] px-3 py-2 text-center text-xs font-semibold text-[#1F2421]"
        >
          <strong>Preview Mode:</strong> Displaying seeded demo data for{" "}
          <strong>{portalName}</strong>. Strict Firebase Auth RBAC activates once{" "}
          <code className="rounded bg-white px-1 py-0.5">.env.local</code> is configured.
        </div>
        {children}
      </>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto my-8 max-w-md px-4">
        <div className="space-y-4 rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[#0F8A5F]">
              <Lock className="h-5 w-5" />
              <h2 className="text-base font-extrabold text-[#1F2421]">{portalName} Sign-In</h2>
            </div>
            <p className="text-xs leading-relaxed text-[#525B56]">
              Sign in with your authorized staff Google account or Firebase email &amp; password to
              access <strong>{portalName}</strong>.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogleLogin()}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#0B6F4C] disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            Sign in with Google
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#E7E2D9]" />
            <span className="mx-3 shrink-0 text-[11px] font-bold uppercase tracking-wide text-[#525B56]">
              Or Email &amp; Password
            </span>
            <div className="flex-grow border-t border-[#E7E2D9]" />
          </div>

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
            <div>
              <label
                htmlFor="staff-email"
                className="mb-1 block text-xs font-bold text-[#1F2421]"
              >
                Staff Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525B56]" />
                <input
                  id="staff-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colarchrslie@gmail.com"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#0F8A5F]"
                />
              </div>
            </div>

            {!forgotMode && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="staff-password"
                    className="block text-xs font-bold text-[#1F2421]"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(true);
                      setAuthError(null);
                      setResetSent(null);
                    }}
                    className="text-xs font-bold text-[#0F8A5F] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525B56]" />
                  <input
                    id="staff-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] py-2.5 pl-9 pr-10 text-sm outline-none focus:border-[#0F8A5F]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#525B56] hover:text-[#1F2421]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="rounded-xl border border-[#991B1B]/30 bg-[#FEF2F2] px-3 py-2.5 text-xs font-semibold text-[#991B1B]"
              >
                {authError}
              </div>
            )}

            {resetSent && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-3 py-2.5 text-xs font-semibold text-[#0F8A5F]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{resetSent}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#1F2421] bg-[#1F2421] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#323A35] disabled:opacity-50"
            >
              {busy
                ? forgotMode
                  ? "Sending reset link…"
                  : "Signing in…"
                : forgotMode
                  ? "Send Password Reset Email"
                  : "Sign in with Email"}
            </button>

            {forgotMode && (
              <button
                type="button"
                onClick={() => {
                  setForgotMode(false);
                  setAuthError(null);
                  setResetSent(null);
                }}
                className="w-full py-1 text-center text-xs font-bold text-[#525B56] hover:text-[#1F2421]"
              >
                Back to Email &amp; Password Sign-In
              </button>
            )}
          </form>

          <Link
            href="/"
            className="inline-flex w-full items-center justify-center pt-1 text-xs font-medium text-[#525B56] hover:text-[#1F2421]"
          >
            Return to Customer Storefront
          </Link>
        </div>
      </div>
    );
  }

  if (!active || !allowedRoles.includes(role)) {
    return (
      <div className="mx-auto my-12 max-w-md px-4">
        <div className="rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
          <div className="mb-3 flex items-center gap-2 text-[#C24914]">
            <ShieldAlert className="h-5 w-5" />
            <h2 className="text-base font-bold">Access Restricted</h2>
          </div>
          <p className="text-sm leading-relaxed text-[#525B56]">
            Your account ({user.email ?? user.uid}) does not have active permission for{" "}
            <strong>{portalName}</strong>.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <Link
              href={role === "rider" ? "/delivery" : isHubRole(role) ? "/admin" : "/"}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-semibold text-white"
            >
              {role === "rider"
                ? "Go to Delivery Rider Portal"
                : isHubRole(role)
                  ? "Go to Merchant Hub"
                  : "Go to Storefront"}
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[#E7E2D9] px-4 py-2.5 text-sm font-semibold text-[#1F2421]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
