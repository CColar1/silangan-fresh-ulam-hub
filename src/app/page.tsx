import Link from "next/link";
import { ArrowRight, Bike, Clock, ShieldCheck, ShoppingBag, Store } from "lucide-react";
import { InstallPromptCard } from "@/components/pwa/InstallPromptCard";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-5 px-4 py-6">
      <header className="rounded-2xl border border-[#E7E2D9] bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#0F8A5F]">
              Barangay Silangan, San Mateo, Rizal
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#1F2421]">
              Silangan Fresh • Ulam Hub
            </h1>
          </div>
          <Link
            href="/checkout"
            aria-label="Go to checkout basket"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#FCEEE8] text-[#C24914]"
          >
            <ShoppingBag className="h-5 w-5" />
          </Link>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-[#0F8A5F] px-3.5 py-2.5 text-xs font-semibold text-white tabular-nums">
          <span>Brgy. Silangan</span>
          <span aria-hidden="true">•</span>
          <span>East 7:00–8:30 AM</span>
          <span aria-hidden="true">|</span>
          <span>West 8:30–9:30 AM</span>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#FAF8F5] px-3.5 py-2 text-xs text-[#525B56] tabular-nums">
          <Clock className="h-4 w-4 shrink-0 text-[#C24914]" />
          <span>
            Nightly preorder cutoff: <strong className="text-[#1F2421]">7:30 PM PHT</strong> for
            next-morning 3:00 AM palengke prep.
          </span>
        </div>
      </header>

      <InstallPromptCard />

      <section className="rounded-2xl border border-[#E7E2D9] bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#E8F6F0] px-2.5 py-1 text-xs font-bold text-[#0F8A5F]">
            Milestone 1 Ready
          </span>
          <span className="rounded-full bg-[#FCEEE8] px-2.5 py-1 text-xs font-bold text-[#C24914]">
            Dual-Mode RTC + RTE Schema
          </span>
        </div>
        <h2 className="mt-3 text-lg font-bold text-[#1F2421]">
          Foundation, RBAC Security Rules &amp; Seed Script Initialized
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[#525B56]">
          Storefront Dual-Mode cards, pantry deduction math, mixed cart, and QR Ph checkout are
          scheduled for Milestone 2. Staff portals are already role-guarded below.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link
            href="/delivery"
            className="flex items-center justify-between rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3.5 text-sm font-semibold text-[#1F2421] transition hover:border-[#0F8A5F]"
          >
            <span className="flex items-center gap-2.5">
              <Bike className="h-5 w-5 text-[#0F8A5F]" />
              Delivery Rider Portal
            </span>
            <ArrowRight className="h-4 w-4 text-[#525B56]" />
          </Link>

          <Link
            href="/admin"
            className="flex items-center justify-between rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3.5 text-sm font-semibold text-[#1F2421] transition hover:border-[#C24914]"
          >
            <span className="flex items-center gap-2.5">
              <Store className="h-5 w-5 text-[#C24914]" />
              Owner Merchant Hub
            </span>
            <ArrowRight className="h-4 w-4 text-[#525B56]" />
          </Link>
        </div>

        <div className="mt-4 flex items-center gap-2 text-xs text-[#525B56]">
          <ShieldCheck className="h-4 w-4 text-[#0F8A5F]" />
          <span>Strict single-business RBAC enforced via Firestore &amp; Storage Security Rules.</span>
        </div>
      </section>
    </main>
  );
}
