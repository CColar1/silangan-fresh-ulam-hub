"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bike, PackageSearch, ShoppingBag, Sparkles, Store, UserRound } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useCart } from "@/components/cart/CartProvider";
import { InstallPromptCard } from "@/components/pwa/InstallPromptCard";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { loadSavedGuestOrders } from "@/lib/guest-tracking";
import { formatPhp } from "@/lib/pricing";
import { canAccessRiderPortal, isHubRole } from "@/lib/rbac";
import type { DishMode, MenuItem, StoreSettings } from "@/types";
import { CutoffCountdownBanner } from "./CutoffCountdownBanner";
import { DualModeDishCard } from "./DualModeDishCard";
import { ExternalAiPlannerButton } from "./ExternalAiPlannerButton";

type CatalogFilter = "all" | DishMode;

export interface StorefrontClientProps {
  initialSettings?: StoreSettings;
  initialMenuItems?: MenuItem[];
}

export function StorefrontClient({
  initialSettings,
  initialMenuItems,
}: StorefrontClientProps = {}) {
  const { settings, menuItems, loading, isDemoMode } = useStorefrontData({
    initialSettings,
    initialMenuItems,
  });
  const { user, profile, role } = useAuth();
  const { totalItemsCount, totalRtcPouches, totalRtePouches, subtotal } = useCart();
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [trackedCount, setTrackedCount] = useState(0);

  useEffect(() => {
    setTrackedCount(user ? 0 : loadSavedGuestOrders().length);
  }, [user]);

  const forcedMode: DishMode | null = filter === "all" ? null : filter;
  const userInitial = (profile?.name || user?.displayName || user?.email || "")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#FAF8F5] pb-28">
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-4">
        {/* Editable Brand Header + Silangan Schedule Pill */}
        <header className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold uppercase tracking-wide text-[#0F8A5F]">
                {settings.barangay}
              </p>
              <h1 className="truncate text-xl font-extrabold tracking-tight text-[#1F2421] sm:text-2xl">
                {settings.businessName}
              </h1>
              <p className="mt-0.5 line-clamp-1 text-xs text-[#525B56]">{settings.tagline}</p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <Link
                href="/account"
                aria-label={user ? "My account and profile" : "Sign in"}
                className={`inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition ${
                  user
                    ? "border-[#0F8A5F]/35 bg-[#E8F6F0] text-[#0F8A5F]"
                    : "border-[#E7E2D9] bg-[#FAF8F5] text-[#1F2421] hover:border-[#0F8A5F] hover:text-[#0F8A5F]"
                }`}
              >
                {user && userInitial ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0F8A5F] text-[11px] font-extrabold text-white">
                    {userInitial}
                  </span>
                ) : (
                  <UserRound className="h-4 w-4 text-[#0F8A5F]" />
                )}
                <span className="hidden sm:inline">{user ? "Profile" : "Sign In"}</span>
              </Link>

              <Link
                href="/track"
                aria-label="Track your orders"
                className="relative inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 text-xs font-extrabold text-[#1F2421] transition hover:border-[#0F8A5F] hover:text-[#0F8A5F]"
              >
                <PackageSearch className="h-4 w-4 text-[#0F8A5F]" />
                <span className="hidden sm:inline">Track</span>
                {trackedCount > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0F8A5F] px-1 text-[10px] font-extrabold text-white tabular-nums">
                    {trackedCount}
                  </span>
                )}
              </Link>

              <Link
                href="/checkout"
                aria-label={`Open basket with ${totalItemsCount} items`}
                className="relative inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FCEEE8] text-[#C24914] transition hover:bg-[#C24914] hover:text-white"
              >
                <ShoppingBag className="h-5 w-5" />
                {totalItemsCount > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#C24914] px-1 text-[11px] font-extrabold text-white ring-2 ring-white tabular-nums">
                    {totalItemsCount}
                  </span>
                )}
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#0F8A5F] px-3.5 py-2 text-xs font-bold text-white tabular-nums">
            <span>Brgy. Silangan</span>
            <span aria-hidden="true">•</span>
            <span>East {settings.deliveryZones.east.window}</span>
            <span aria-hidden="true">|</span>
            <span>West {settings.deliveryZones.west.window}</span>
          </div>

          <CutoffCountdownBanner cutoffTimePht={settings.cutoffTimePht} />

          {isDemoMode && (
            <p className="rounded-lg bg-[#FAF8F5] px-2.5 py-1.5 text-[11px] font-medium text-[#525B56]">
              Preview Mode — showing seeded Barangay Silangan catalog until Firebase env vars are
              connected.
            </p>
          )}
        </header>

        <InstallPromptCard />

        {/* 1-Tap Customer Ulam & Meal Planner AI Entry Card */}
        <Link
          href="/assistant"
          className="group flex items-center justify-between gap-3 rounded-2xl border border-[#0F8A5F]/25 bg-gradient-to-r from-[#E8F6F0] via-white to-[#FCEEE8]/70 px-4 py-3 shadow-xs transition hover:border-[#0F8A5F]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F8A5F] text-white shadow-xs">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-[#1F2421] group-hover:text-[#0F8A5F]">
                Ask Silangan Ulam Planner
              </p>
              <p className="truncate text-xs font-medium text-[#525B56]">
                Budget meal plans, pantry-exclusion savings &amp; RTC/RTE picks
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-xl bg-[#0F8A5F] px-3 py-1.5 text-xs font-bold text-white transition group-hover:bg-[#0B704D]">
            Plan Ulam
          </span>
        </Link>

        <ExternalAiPlannerButton businessName={settings.businessName} variant="storefront" />

        {/* Sticky Filter Tabs */}
        <nav
          aria-label="Catalog fulfillment filter"
          className="sticky top-2 z-20 grid grid-cols-3 gap-1 rounded-2xl border border-[#E7E2D9] bg-white/95 p-1.5 shadow-xs backdrop-blur"
        >
          {(
            [
              { id: "all", label: "All Dishes" },
              { id: "rtc", label: "Ready-to-Cook" },
              { id: "rte", label: "Ready-to-Eat" },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            const activeStyle =
              tab.id === "rte"
                ? "bg-[#C24914] text-white"
                : "bg-[#0F8A5F] text-white";
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-10 rounded-xl px-2 py-2 text-xs font-bold transition ${
                  active ? activeStyle : "text-[#525B56] hover:bg-[#FAF8F5] hover:text-[#1F2421]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Dish Cards */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-80 animate-pulse rounded-2xl border border-[#E7E2D9] bg-white"
              />
            ))}
          </div>
        ) : (
          <section className="space-y-4">
            {menuItems.map((dish) => (
              <DualModeDishCard
                key={dish.id}
                dish={dish}
                forcedMode={forcedMode}
                isDemoMode={isDemoMode}
              />
            ))}
          </section>
        )}

        {/* Staff Portal Footer (hidden from guests & regular customers) */}
        {user && (isHubRole(role) || canAccessRiderPortal(role)) && (
          <footer className="mt-4 flex flex-wrap items-center justify-center gap-4 border-t border-[#E7E2D9] pt-5 text-xs font-semibold text-[#525B56]">
            {canAccessRiderPortal(role) && (
              <Link
                href="/delivery"
                className="inline-flex items-center gap-1.5 hover:text-[#0F8A5F]"
              >
                <Bike className="h-4 w-4 text-[#0F8A5F]" />
                Rider Portal
              </Link>
            )}
            {canAccessRiderPortal(role) && isHubRole(role) && <span aria-hidden="true">•</span>}
            {isHubRole(role) && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 hover:text-[#C24914]"
              >
                <Store className="h-4 w-4 text-[#C24914]" />
                {role === "admin" ? "Owner Merchant Hub" : "Merchant Hub"}
              </Link>
            )}
          </footer>
        )}
      </main>

      {/* Sticky Bottom Basket Summary Bar */}
      {totalItemsCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E7E2D9] bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1F2421] tabular-nums">
                {totalItemsCount} {totalItemsCount === 1 ? "pouch" : "pouches"} in basket
              </p>
              <p className="truncate text-[11px] font-medium text-[#525B56] tabular-nums">
                {totalRtcPouches > 0 ? `${totalRtcPouches} RTC` : ""}
                {totalRtcPouches > 0 && totalRtePouches > 0 ? " • " : ""}
                {totalRtePouches > 0 ? `${totalRtePouches} RTE` : ""}
              </p>
            </div>
            <Link
              href="/checkout"
              className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#C24914] px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#A63D10] tabular-nums"
            >
              <ShoppingBag className="h-4 w-4" />
              Checkout • {formatPhp(subtotal)}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
