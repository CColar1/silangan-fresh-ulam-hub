"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  LogIn,
  LogOut,
  PackageCheck,
  PackageSearch,
  RefreshCw,
  ShoppingBag,
  Trash2,
  UserRound,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import type { TrackedOrderView } from "@/app/api/orders/track/route";
import { formatAuthError } from "@/lib/auth-errors";
import {
  buildTrackingPath,
  clearSavedGuestOrders,
  loadSavedGuestOrders,
  saveGuestTrackedOrder,
  type SavedTrackedOrder,
} from "@/lib/guest-tracking";
import { formatPhp } from "@/lib/pricing";
import type { FulfillmentStatus } from "@/types";

interface DisplayOrder extends TrackedOrderView {
  trackingToken?: string;
  isDemo?: boolean;
  openedViaLink?: boolean;
}

const PROGRESS_STEPS: Array<{
  key: FulfillmentStatus;
  label: string;
  sublabel: string;
  icon: typeof Clock;
}> = [
  {
    key: "pending_payment",
    label: "Order Received",
    sublabel: "Awaiting hub confirmation",
    icon: Clock,
  },
  {
    key: "paid_verified",
    label: "Confirmed for Prep",
    sublabel: "Queued for 3:00 AM palengke run",
    icon: ChefHat,
  },
  {
    key: "packed",
    label: "Packed & Ready",
    sublabel: "Vacuum-sealed for morning wave",
    icon: PackageCheck,
  },
  {
    key: "out_for_delivery",
    label: "Out for Delivery",
    sublabel: "Rider is on the way in Brgy. Silangan",
    icon: Bike,
  },
  {
    key: "delivered",
    label: "Delivered",
    sublabel: "Enjoy your fresh ulam!",
    icon: CheckCircle2,
  },
];

function getStepIndex(status: FulfillmentStatus): number {
  const idx = PROGRESS_STEPS.findIndex((s) => s.key === status);
  return idx === -1 ? 0 : idx;
}

function statusBadgeMeta(status: FulfillmentStatus, paymentMethod: "qrph" | "cod"): {
  label: string;
  cls: string;
} {
  switch (status) {
    case "pending_payment":
      return {
        label: paymentMethod === "cod" ? "COD • Awaiting Hub Confirmation" : "Verifying QR Ph Receipt",
        cls: "bg-[#FCEEE8] text-[#C24914]",
      };
    case "paid_verified":
      return { label: "Confirmed • 3AM Prep Queue", cls: "bg-[#E8F6F0] text-[#0F8A5F]" };
    case "packed":
      return { label: "Packed & Ready for Rider", cls: "bg-[#E8F6F0] text-[#0F8A5F]" };
    case "out_for_delivery":
      return { label: "Out for Delivery", cls: "bg-[#0F8A5F] text-white" };
    case "delivered":
      return { label: "Delivered", cls: "bg-[#0F8A5F] text-white" };
    case "issue":
      return { label: "Delivery Issue — Rider Will Contact You", cls: "bg-[#FEF2F2] text-[#991B1B]" };
    case "cancelled":
      return { label: "Cancelled", cls: "bg-[#FAF8F5] text-[#525B56]" };
    default:
      return { label: status, cls: "bg-[#FAF8F5] text-[#525B56]" };
  }
}

function demoToDisplayOrder(saved: SavedTrackedOrder): DisplayOrder {
  return {
    orderId: saved.orderId,
    trackingToken: saved.trackingToken,
    isGuest: true,
    isDemo: true,
    deliveryDate: saved.deliveryDate,
    zone: saved.zone,
    deliveryWindow: saved.deliveryWindow,
    customerFirstName: "Guest",
    subdivision: "Barangay Silangan",
    items: (saved.itemsSummary ?? []).map((label) => ({
      dishName: label,
      mode: label.includes("RTE") ? "rte" : "rtc",
      qty: 1,
      lineTotal: 0,
      excludedLabels: [],
      addOnLabels: [],
    })),
    subtotal: saved.subtotal,
    paymentMethod: saved.paymentMethod,
    ocrStatus: "pending",
    fulfillmentStatus: "pending_payment",
    dispatchedAt: null,
    deliveredAt: null,
    issueReason: null,
    createdAt: saved.createdAt,
    updatedAt: saved.createdAt,
  };
}

export function OrderTrackerClient() {
  const { user, loading: authLoading, configured, signInWithGoogle, signOut } = useAuth();
  const [orders, setOrders] = useState<DisplayOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const loadOrders = useCallback(
    async (isManual = false) => {
      if (authLoading) return;
      if (isManual) setRefreshing(true);
      setError(null);

      try {
        const merged = new Map<string, DisplayOrder>();

        let urlOrderId = "";
        let urlToken = "";
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          urlOrderId = (params.get("orderId") ?? "").trim();
          urlToken = (params.get("token") ?? "").trim();
        }

        // Strict isolation:
        // - Signed-in users ONLY see orders belonging to their Firebase UID (never localStorage guest orders).
        // - Guest users ONLY see guest orders saved on this device (or opened via an explicit tracking link).
        if (configured && user) {
          const idToken = await user.getIdToken();
          const res = await fetch("/api/orders/track", {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: "no-store",
          });
          if (res.ok) {
            const data = (await res.json()) as { orders?: TrackedOrderView[] };
            for (const item of data.orders ?? []) {
              merged.set(item.orderId, item);
            }
          }

          // Only if the user explicitly opened a direct guest tracking link in the URL bar,
          // display that specific linked order clearly tagged as "Opened via Tracking Link".
          if (urlOrderId && urlToken && !merged.has(urlOrderId)) {
            const linkRes = await fetch(
              `/api/orders/track?orderId=${encodeURIComponent(urlOrderId)}&token=${encodeURIComponent(urlToken)}`,
              { cache: "no-store" }
            );
            if (linkRes.ok) {
              const linkData = (await linkRes.json()) as { order?: TrackedOrderView };
              if (linkData.order) {
                merged.set(linkData.order.orderId, {
                  ...linkData.order,
                  trackingToken: urlToken,
                  openedViaLink: true,
                });
              }
            }
          }
        } else {
          // Guest mode: load guest-only orders saved in this browser + optional URL tracking link
          const savedList = loadSavedGuestOrders();
          const tokenTargets = new Map<string, string>();
          if (urlOrderId && urlToken) {
            tokenTargets.set(urlOrderId, urlToken);
          }
          for (const s of savedList) {
            if (s.isDemo) {
              merged.set(s.orderId, demoToDisplayOrder(s));
            } else if (s.trackingToken) {
              tokenTargets.set(s.orderId, s.trackingToken);
            }
          }

          const guestFetches = [...tokenTargets.entries()].map(async ([oid, tok]) => {
            try {
              const res = await fetch(
                `/api/orders/track?orderId=${encodeURIComponent(oid)}&token=${encodeURIComponent(tok)}`,
                { cache: "no-store" }
              );
              if (!res.ok) return null;
              const data = (await res.json()) as { order?: TrackedOrderView };
              if (!data.order || !data.order.isGuest) return null;

              saveGuestTrackedOrder({
                orderId: data.order.orderId,
                trackingToken: tok,
                subtotal: data.order.subtotal,
                paymentMethod: data.order.paymentMethod,
                deliveryDate: data.order.deliveryDate,
                zone: data.order.zone,
                deliveryWindow: data.order.deliveryWindow,
                itemsSummary: data.order.items.map(
                  (i) => `${i.qty}× ${i.mode.toUpperCase()} ${i.dishName}`
                ),
                isGuest: true,
                createdAt: data.order.createdAt ?? new Date().toISOString(),
              });

              return { ...data.order, trackingToken: tok } satisfies DisplayOrder;
            } catch {
              return null;
            }
          });

          const guestResults = await Promise.all(guestFetches);
          for (const item of guestResults) {
            if (item) merged.set(item.orderId, item);
          }
        }

        if (urlOrderId && !merged.has(urlOrderId)) {
          setError(
            "We couldn't open that tracking link. Make sure you copied the complete link or sign in with the account used to place the order."
          );
        }

        const sorted = [...merged.values()].sort((a, b) => {
          if (urlOrderId && a.orderId === urlOrderId) return -1;
          if (urlOrderId && b.orderId === urlOrderId) return 1;
          return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
        });

        setOrders(sorted);
        setLastRefreshed(
          new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        );
      } catch {
        setError("Unable to refresh order status right now. Please tap Refresh.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [authLoading, configured, user]
  );

  useEffect(() => {
    if (authLoading) return;
    void loadOrders(false);
    const interval = window.setInterval(() => {
      void loadOrders(false);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [authLoading, loadOrders]);

  async function handleCopyLink(orderId: string, trackingToken?: string) {
    try {
      const path = buildTrackingPath(orderId, trackingToken);
      const url = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
      await navigator.clipboard.writeText(url);
      setCopiedOrderId(orderId);
      window.setTimeout(() => setCopiedOrderId(null), 2400);
    } catch {
      // Ignore clipboard failure
    }
  }

  function handleClearGuestOrders() {
    clearSavedGuestOrders();
    setOrders([]);
  }

  async function handleGoogleSignIn() {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-5 pb-16">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-[#1F2421] hover:text-[#0F8A5F]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Menu
        </Link>
        <button
          type="button"
          onClick={() => void loadOrders(true)}
          disabled={refreshing}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#0F8A5F] ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? "Refreshing…" : "Refresh Status"}
        </button>
      </div>

      <header className="rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6F0] text-[#0F8A5F]">
            <PackageSearch className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold text-[#1F2421]">Track Your Order</h1>
            <p className="text-xs text-[#525B56]">
              Live status updates every 15 seconds
              {lastRefreshed ? ` • Updated ${lastRefreshed}` : ""}
            </p>
          </div>
        </div>

        {configured && user ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F8A5F]/20 bg-[#E8F6F0]/50 px-3 py-2">
            <p className="truncate text-xs font-semibold text-[#1F2421]">
              Account: <strong>{user.email ?? user.displayName ?? "Signed-in Customer"}</strong>
            </p>
            <div className="flex items-center gap-1.5">
              <Link
                href="/account"
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#0F8A5F]/30 bg-white px-2.5 text-[11px] font-bold text-[#0F8A5F] hover:bg-[#E8F6F0]"
              >
                <UserRound className="h-3 w-3" />
                Profile
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E7E2D9] bg-white px-2.5 text-[11px] font-bold text-[#525B56] hover:text-[#1F2421]"
              >
                <LogOut className="h-3 w-3" />
                Sign Out
              </button>
            </div>
          </div>
        ) : configured && !authLoading ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F8A5F]/20 bg-[#FAF8F5] px-3 py-2.5">
            <p className="text-xs text-[#525B56]">
              Viewing guest orders saved on this device. Ordered with a Google account?
            </p>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0F8A5F] px-3 text-xs font-bold text-white disabled:opacity-55"
            >
              <LogIn className="h-3.5 w-3.5" />
              {signingIn ? "Signing In…" : "Sign in with Google"}
            </button>
          </div>
        ) : null}
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-[#C24914]/30 bg-[#FCEEE8] px-4 py-3 text-xs font-bold text-[#C24914]"
        >
          {error}
        </div>
      )}

      {loading || authLoading ? (
        <div className="space-y-3">
          <div className="h-48 animate-pulse rounded-2xl border border-[#E7E2D9] bg-white" />
        </div>
      ) : orders.length === 0 ? (
        <section className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-8 text-center shadow-xs">
          <ShoppingBag className="mx-auto h-10 w-10 text-[#0F8A5F]/60" />
          <p className="text-base font-extrabold text-[#1F2421]">
            {user ? "No orders on this account yet" : "No guest orders tracked on this device yet"}
          </p>
          <p className="text-xs leading-relaxed text-[#525B56]">
            {user
              ? "Orders placed while signed into this Google account will appear here automatically."
              : "Place an order as a guest or with your Google account and its live status will appear right here."}
          </p>
          <Link
            href="/"
            className="mt-2 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0F8A5F] px-5 text-sm font-bold text-white"
          >
            Browse Today&apos;s Ulam Menu
          </Link>
        </section>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const badge = statusBadgeMeta(order.fulfillmentStatus, order.paymentMethod);
            const activeStep = getStepIndex(order.fulfillmentStatus);
            const isCancelled = order.fulfillmentStatus === "cancelled";
            const isIssue = order.fulfillmentStatus === "issue";

            return (
              <article
                key={order.orderId}
                className="space-y-4 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#525B56] tabular-nums">
                      Ref: {order.orderId}
                      {order.openedViaLink
                        ? " • Opened via Tracking Link"
                        : order.isGuest
                          ? " • Guest"
                          : ""}
                      {order.isDemo ? " • Preview" : ""}
                    </p>
                    <h2 className="mt-0.5 text-base font-extrabold text-[#1F2421] tabular-nums">
                      {order.paymentMethod === "cod"
                        ? `COD • ${formatPhp(order.subtotal)}`
                        : `QR Ph • ${formatPhp(order.subtotal)}`}
                    </h2>
                    <p className="text-xs font-medium text-[#525B56] tabular-nums">
                      {order.deliveryDate} •{" "}
                      {order.zone === "east" ? "Wave 1 (East)" : "Wave 2 (West)"} (
                      {order.deliveryWindow})
                    </p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>

                {/* Live Progress Stepper */}
                {isCancelled ? (
                  <div className="flex items-center gap-2 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-3 text-xs font-bold text-[#525B56]">
                    <XCircle className="h-4 w-4 shrink-0 text-[#991B1B]" />
                    This order was cancelled. Reserved slots were released.
                  </div>
                ) : (
                  <ol className="space-y-2.5 rounded-xl bg-[#FAF8F5] p-3.5">
                    {PROGRESS_STEPS.map((step, idx) => {
                      const Icon = step.icon;
                      const reached = !isIssue ? idx <= activeStep : idx <= 3;
                      const current = !isIssue && idx === activeStep;
                      return (
                        <li key={step.key} className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                              reached
                                ? "bg-[#0F8A5F] text-white"
                                : "border border-[#E7E2D9] bg-white text-[#525B56]"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-extrabold ${
                                current
                                  ? "text-[#0F8A5F]"
                                  : reached
                                    ? "text-[#1F2421]"
                                    : "text-[#525B56]"
                              }`}
                            >
                              {step.label}
                            </p>
                            <p className="text-[11px] text-[#525B56]">{step.sublabel}</p>
                          </div>
                        </li>
                      );
                    })}
                    {isIssue && (
                      <li className="flex items-start gap-2 rounded-lg border border-[#991B1B]/30 bg-[#FEF2F2] p-2.5 text-xs font-bold text-[#991B1B]">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          Delivery rider reported an issue ({order.issueReason ?? "contacting you"}
                          ). Please keep your phone nearby.
                        </span>
                      </li>
                    )}
                  </ol>
                )}

                {/* Order Items */}
                {order.items.length > 0 && (
                  <div className="space-y-1 border-t border-[#E7E2D9] pt-3 text-xs">
                    <p className="font-bold text-[#525B56]">Items</p>
                    <ul className="space-y-1">
                      {order.items.map((item, idx) => (
                        <li key={idx} className="flex justify-between gap-2">
                          <span className="font-semibold text-[#1F2421]">
                            {item.qty}× [{item.mode.toUpperCase()}] {item.dishName}
                            {item.excludedLabels.length > 0 && (
                              <span className="ml-1 text-[11px] text-[#C24914]">
                                (No: {item.excludedLabels.join(", ")})
                              </span>
                            )}
                          </span>
                          {item.lineTotal > 0 && (
                            <span className="shrink-0 font-bold text-[#1F2421] tabular-nums">
                              {formatPhp(item.lineTotal)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Shareable / Bookmarkable Guest Tracking Link */}
                {order.trackingToken && (
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(order.orderId, order.trackingToken)}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
                  >
                    {copiedOrderId === order.orderId ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#0F8A5F]" />
                        Tracking Link Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#525B56]" />
                        Copy Guest Tracking Link
                      </>
                    )}
                  </button>
                )}
              </article>
            );
          })}

          {!user && orders.length > 0 && (
            <button
              type="button"
              onClick={handleClearGuestOrders}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 text-xs font-semibold text-[#525B56] hover:text-[#991B1B]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Guest Tracking History on This Device
            </button>
          )}
        </div>
      )}
    </main>
  );
}
