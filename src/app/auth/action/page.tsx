import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthActionClient } from "@/components/auth/AuthActionClient";

export const metadata: Metadata = {
  title: "Account Recovery • Silangan Fresh • Ulam Hub",
  description: "Reset your password or verify your email for Silangan Fresh • Ulam Hub.",
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = "force-dynamic";

export default function AuthActionPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen max-w-md items-center justify-center px-4 py-10">
          <div className="w-full rounded-2xl border border-[#E7E2D9] bg-white p-6 text-center text-sm font-semibold text-[#525B56] shadow-xs">
            Loading secure verification link…
          </div>
        </main>
      }
    >
      <AuthActionClient />
    </Suspense>
  );
}
