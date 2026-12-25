"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Lock, LogIn, ShieldAlert } from "lucide-react";
import { useAuth } from "./AuthProvider";
import type { UserRole } from "@/types";

interface RoleGuardProps {
  allowedRoles: UserRole[];
  portalName: string;
  children: ReactNode;
}

export function RoleGuard({ allowedRoles, portalName, children }: RoleGuardProps) {
  const { user, role, active, loading, configured, signInWithGoogle, signOut } = useAuth();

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
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
        <div className="mb-3 flex items-center gap-2 text-[#C24914]">
          <ShieldAlert className="h-5 w-5" />
          <h2 className="text-base font-bold">Firebase Not Configured</h2>
        </div>
        <p className="text-sm leading-relaxed text-[#525B56]">
          Add your Firebase Web SDK credentials to <code className="rounded bg-[#FAF8F5] px-1.5 py-0.5">.env.local</code>{" "}
          (see <code className="rounded bg-[#FAF8F5] px-1.5 py-0.5">.env.example</code>) to enable role-based sign-in for{" "}
          <strong>{portalName}</strong>.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-semibold text-white"
        >
          Back to Storefront
        </Link>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
        <div className="mb-3 flex items-center gap-2 text-[#0F8A5F]">
          <Lock className="h-5 w-5" />
          <h2 className="text-base font-bold">{portalName} Sign-In Required</h2>
        </div>
        <p className="text-sm leading-relaxed text-[#525B56]">
          Sign in with your authorized staff Google account to access <strong>{portalName}</strong>.
        </p>
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#0B6F4C]"
        >
          <LogIn className="h-4 w-4" />
          Sign in with Google
        </button>
        <Link
          href="/"
          className="mt-3 inline-flex w-full items-center justify-center py-2 text-xs font-medium text-[#525B56] hover:text-[#1F2421]"
        >
          Return to Customer Storefront
        </Link>
      </div>
    );
  }

  if (!active || !allowedRoles.includes(role)) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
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
            href={role === "rider" ? "/delivery" : "/"}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-semibold text-white"
          >
            {role === "rider" ? "Go to Delivery Rider Portal" : "Go to Storefront"}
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
    );
  }

  return <>{children}</>;
}
