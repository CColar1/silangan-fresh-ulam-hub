"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import {
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Download,
  LogIn,
  MapPin,
  Minus,
  PackageSearch,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Upload,
} from "lucide-react";
import type { User } from "firebase/auth";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytesResumable } from "firebase/storage";
import { useAuth } from "@/components/auth/AuthProvider";
import { useCart } from "@/components/cart/CartProvider";
import { CheckoutAccountChoiceModal } from "@/components/checkout/CheckoutAccountChoiceModal";
import {
  inferSilanganWaveFromLocation,
  ShareLocationField,
} from "@/components/checkout/ShareLocationField";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { getFirebaseServices } from "@/lib/firebase/client";
import { COLLECTIONS, STORAGE_PATHS } from "@/lib/firebase/collections";
import { buildTrackingPath, saveGuestTrackedOrder } from "@/lib/guest-tracking";
import { formatPhp } from "@/lib/pricing";
import { getActiveCutoffSchedule } from "@/lib/time";
import type { CustomerLocationPin, DeliveryZoneId, PaymentMethod } from "@/types";

export interface InlineCheckoutCardProps {
  title?: string;
  suggestedSubdivision?: string;
  customerNote?: string;
}

interface CompletedOrderSummary {
  orderId: string;
  trackingToken?: string;
  isGuest: boolean;
  subtotal: number;
  paymentMethod: PaymentMethod;
  deliveryDate: string;
  zone: DeliveryZoneId;
  deliveryWindow: string;
  isDemo: boolean;
}

function matchSubdivision(
  query: string | undefined,
  eastSubs: string[],
  westSubs: string[]
): string {
  if (!query?.trim()) return "";
  const needle = query.trim().toLowerCase();
  const all = [...eastSubs, ...westSubs];
  const exact = all.find((s) => s.toLowerCase() === needle);
  if (exact) return exact;
  return (
    all.find(
      (s) =>
        s.toLowerCase().includes(needle) ||
        needle.includes(s.toLowerCase().split(" ")[0] ?? "")
    ) ?? ""
  );
}

export function InlineCheckoutCard({
  title,
  suggestedSubdivision,
  customerNote,
}: InlineCheckoutCardProps) {
  const { settings, isDemoMode } = useStorefrontData();
  const { user, profile, configured, signInWithGoogle } = useAuth();
  const {
    items,
    subtotal,
    totalPantrySavings,
    totalRtcPouches,
    totalRtePouches,
    updateQty,
    removeItem,
    clearCart,
    hydrated,
  } = useCart();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState<CustomerLocationPin | null>(null);
  const [houseAddress, setHouseAddress] = useState("");
  const [subdivision, setSubdivision] = useState(() =>
    matchSubdivision(
      suggestedSubdivision,
      settings.deliveryZones.east.subdivisions,
      settings.deliveryZones.west.subdivisions
    )
  );
  const [showManualAddress, setShowManualAddress] = useState(() => Boolean(suggestedSubdivision));
  const [landmarkNotes, setLandmarkNotes] = useState(customerNote ?? "");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("qrph");
  const [refNumberHint, setRefNumberHint] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [showAccountChoice, setShowAccountChoice] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrderSummary | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Prefill name/phone from profile when auth hydrates
  useEffect(() => {
    if (!name && (profile?.name || user?.displayName)) {
      setName(profile?.name ?? user?.displayName ?? "");
    }
    if (!phone && profile?.phone) {
      setPhone(profile.phone);
    }
  }, [name, phone, profile, user]);

  // Sync suggested subdivision if provided after mount
  useEffect(() => {
    if (!subdivision && suggestedSubdivision) {
      const matched = matchSubdivision(
        suggestedSubdivision,
        settings.deliveryZones.east.subdivisions,
        settings.deliveryZones.west.subdivisions
      );
      if (matched) {
        setSubdivision(matched);
        setShowManualAddress(true);
      }
    }
  }, [subdivision, suggestedSubdivision, settings.deliveryZones]);

  const assignedZone = useMemo<{
    id: DeliveryZoneId;
    label: string;
    window: string;
  } | null>(() => {
    if (subdivision) {
      if (settings.deliveryZones.east.subdivisions.includes(subdivision)) {
        return {
          id: "east",
          label: settings.deliveryZones.east.label,
          window: settings.deliveryZones.east.window,
        };
      }
      if (settings.deliveryZones.west.subdivisions.includes(subdivision)) {
        return {
          id: "west",
          label: settings.deliveryZones.west.label,
          window: settings.deliveryZones.west.window,
        };
      }
    }
    if (location) {
      return inferSilanganWaveFromLocation(settings, location);
    }
    return null;
  }, [settings, subdivision, location]);

  async function handleCopyAmount() {
    try {
      await navigator.clipboard.writeText(subtotal.toFixed(2));
      setCopiedAmount(true);
      window.setTimeout(() => setCopiedAmount(false), 1800);
    } catch {
      // Ignore clipboard errors on restricted WebViews
    }
  }

  function handleSaveQr() {
    const link = document.createElement("a");
    link.href = settings.qrPhStorageUrl;
    link.download = "silangan-fresh-qrph.png";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setError(null);
    if (file && !file.type.startsWith("image/")) {
      setError("Please attach a JPG, PNG, or WebP screenshot of your QR Ph receipt.");
      return;
    }
    if (file && file.size > 8 * 1024 * 1024) {
      setError("Receipt screenshot must be smaller than 8 MB.");
      return;
    }
    setReceiptFile(file);
  }

  function validateInlineForm(): boolean {
    setError(null);
    if (items.length === 0) {
      setError("Your basket is empty—tap Add to Basket on any dish first.");
      return false;
    }
    const hasLocationOrAddress =
      Boolean(location) || (Boolean(houseAddress.trim()) && Boolean(subdivision));
    if (!name.trim() || !phone.trim() || !hasLocationOrAddress || !assignedZone) {
      setError(
        "Please enter your name, mobile number, and tap Share My Current Location (or enter your Barangay Silangan address)."
      );
      return false;
    }
    if (paymentMethod === "qrph" && !receiptFile) {
      setError("Please upload your QR Ph payment screenshot before placing your order.");
      return false;
    }
    return true;
  }

  async function executeInlineOrder(options: {
    guestCheckout: boolean;
    overrideUser?: User | null;
  }) {
    if (!assignedZone) return;
    const activeUser = options.overrideUser !== undefined ? options.overrideUser : user;
    const itemsSummary = items.map(
      (i) => `${i.qty}× ${i.mode.toUpperCase()} ${i.dishName}`
    );

    setSubmitting(true);
    setShowAccountChoice(false);
    setChoiceError(null);
    setUploadProgress(10);

    try {
      // Preview / Demo mode (e.g., Vercel preview without Firebase env vars)
      if (!configured || isDemoMode) {
        const schedule = getActiveCutoffSchedule(settings.cutoffTimePht, new Date());
        setUploadProgress(65);
        await new Promise((r) => window.setTimeout(r, 450));
        setUploadProgress(100);
        const demoId = `DEMO-${Date.now().toString(36).toUpperCase()}`;
        saveGuestTrackedOrder({
          orderId: demoId,
          subtotal,
          paymentMethod,
          deliveryDate: schedule.deliveryDate,
          zone: assignedZone.id,
          deliveryWindow: assignedZone.window,
          itemsSummary,
          isGuest: true,
          isDemo: true,
          createdAt: new Date().toISOString(),
        });
        setCompletedOrder({
          orderId: demoId,
          isGuest: true,
          subtotal,
          paymentMethod,
          deliveryDate: schedule.deliveryDate,
          zone: assignedZone.id,
          deliveryWindow: assignedZone.window,
          isDemo: true,
        });
        clearCart();
        return;
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      let idToken: string | null = null;
      if (!options.guestCheckout && activeUser) {
        idToken = await activeUser.getIdToken(true);
        headers.Authorization = `Bearer ${idToken}`;
      }

      // 1. Atomic order creation via /api/orders
      const response = await fetch("/api/orders", {
        method: "POST",
        headers,
        body: JSON.stringify({
          paymentMethod,
          guestCheckout: options.guestCheckout || !activeUser,
          customer: {
            name: name.trim(),
            phone: phone.trim(),
            houseAddress: houseAddress.trim(),
            subdivision,
            landmarkNotes: landmarkNotes.trim(),
            ...(location ? { location } : {}),
          },
          items: items.map((item) => ({
            dishId: item.dishId,
            mode: item.mode,
            qty: item.qty,
            excludedIngredientIds: item.excludedIngredientIds,
            addOnIds: item.addOnIds,
          })),
        }),
      });

      const payload = (await response.json()) as {
        orderId?: string;
        trackingToken?: string;
        isGuest?: boolean;
        subtotal?: number;
        paymentMethod?: PaymentMethod;
        deliveryDate?: string;
        zone?: DeliveryZoneId;
        deliveryWindow?: string;
        error?: string;
      };

      if (!response.ok || !payload.orderId) {
        throw new Error(payload.error || "Could not create order.");
      }

      const orderId = payload.orderId;
      const trackingToken = payload.trackingToken;
      const isGuestOrder = Boolean(payload.isGuest ?? (options.guestCheckout || !activeUser));
      const finalSubtotal = payload.subtotal ?? subtotal;
      const finalDeliveryDate = payload.deliveryDate ?? "";
      const finalZone = payload.zone ?? assignedZone.id;
      const finalWindow = payload.deliveryWindow ?? assignedZone.window;

      if (isGuestOrder) {
        saveGuestTrackedOrder({
          orderId,
          trackingToken,
          subtotal: finalSubtotal,
          paymentMethod,
          deliveryDate: finalDeliveryDate,
          zone: finalZone,
          deliveryWindow: finalWindow,
          itemsSummary,
          isGuest: true,
          createdAt: new Date().toISOString(),
        });
      }

      if (paymentMethod === "cod") {
        setUploadProgress(100);
        setCompletedOrder({
          orderId,
          trackingToken,
          isGuest: isGuestOrder,
          subtotal: finalSubtotal,
          paymentMethod: "cod",
          deliveryDate: finalDeliveryDate,
          zone: finalZone,
          deliveryWindow: finalWindow,
          isDemo: false,
        });
        clearCart();
        return;
      }

      setUploadProgress(40);

      // 2. Best-effort receipt upload to Firebase Storage (signed-in users)
      if (receiptFile && !isGuestOrder && activeUser) {
        try {
          const { db, storage } = getFirebaseServices();
          const ext = receiptFile.name.split(".").pop()?.toLowerCase() || "jpg";
          const storageRef = ref(storage, STORAGE_PATHS.orderReceipt(orderId, `receipt.${ext}`));
          const uploadTask = uploadBytesResumable(storageRef, receiptFile, {
            contentType: receiptFile.type,
          });

          const downloadUrl = await new Promise<string>((resolve, reject) => {
            uploadTask.on(
              "state_changed",
              (snap) => {
                const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
                setUploadProgress(Math.max(40, Math.min(75, pct)));
              },
              (err) => reject(err),
              async () => {
                try {
                  resolve(await getDownloadURL(uploadTask.snapshot.ref));
                } catch (err) {
                  reject(err);
                }
              }
            );
          });

          await updateDoc(doc(db, COLLECTIONS.ORDERS, orderId), {
            "payment.receiptUrl": downloadUrl,
            "payment.method": "qrph",
            "payment.ocrStatus": "pending",
            "payment.ocrConfidence": null,
            "payment.refNumber": null,
            "payment.extractedAmount": null,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Proceed straight to Hybrid OCR verification even if Storage isn't provisioned
        }
      }

      // 3. Server-side Hybrid OCR verification
      setUploadProgress(85);
      if (receiptFile) {
        const ocrForm = new FormData();
        ocrForm.append("orderId", orderId);
        if (refNumberHint.trim()) {
          ocrForm.append("refNumberHint", refNumberHint.trim());
        }
        if (trackingToken && !idToken) {
          ocrForm.append("trackingToken", trackingToken);
        }
        ocrForm.append("receipt", receiptFile);

        await fetch("/api/ocr/verify", {
          method: "POST",
          headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
          body: ocrForm,
        });
      }

      setUploadProgress(100);
      setCompletedOrder({
        orderId,
        trackingToken,
        isGuest: isGuestOrder,
        subtotal: finalSubtotal,
        paymentMethod: "qrph",
        deliveryDate: finalDeliveryDate,
        zone: finalZone,
        deliveryWindow: finalWindow,
        isDemo: false,
      });
      clearCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    if (!validateInlineForm()) return;

    if (configured && !isDemoMode && !user) {
      setChoiceError(null);
      setShowAccountChoice(true);
      return;
    }

    await executeInlineOrder({ guestCheckout: !user });
  }

  async function handleSignInAndComplete() {
    setChoiceError(null);
    setSubmitting(true);
    try {
      const signedInUser = await signInWithGoogle();
      if (!signedInUser) {
        setChoiceError("Google sign-in did not complete. Retry or continue as guest.");
        setSubmitting(false);
        return;
      }
      await executeInlineOrder({ guestCheckout: false, overrideUser: signedInUser });
    } catch {
      setChoiceError("Google sign-in was cancelled. Retry or continue as guest.");
      setSubmitting(false);
    }
  }

  if (completedOrder) {
    const isCod = completedOrder.paymentMethod === "cod";
    const trackHref = buildTrackingPath(completedOrder.orderId, completedOrder.trackingToken);
    return (
      <div className="my-2 rounded-2xl border border-[#0F8A5F]/30 bg-[#E8F6F0]/60 p-4 text-[#1F2421]">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#0F8A5F]" />
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F8A5F]">
                {completedOrder.isDemo
                  ? isCod
                    ? "Preview COD Order Confirmed"
                    : "Preview Order Confirmed"
                  : isCod
                    ? "Cash on Delivery Order Submitted"
                    : "Order Submitted & Receipt Uploaded"}
              </p>
              <h3 className="text-base font-extrabold text-[#1F2421]">Salamat! Order Received</h3>
              <p className="text-xs font-semibold text-[#525B56] tabular-nums">
                Ref: {completedOrder.orderId}
                {completedOrder.isGuest ? " • Guest" : ""}
              </p>
            </div>
            <div className="space-y-1 rounded-xl bg-white p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-[#525B56]">
                  {isCod ? "Cash Due on Delivery (COD)" : "Total Paid (QR Ph)"}
                </span>
                <strong className="tabular-nums">{formatPhp(completedOrder.subtotal)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#525B56]">Delivery Wave</span>
                <strong
                  className={completedOrder.zone === "east" ? "text-[#0F8A5F]" : "text-[#C24914]"}
                >
                  {completedOrder.zone === "east" ? "Wave 1 — East Side" : "Wave 2 — West Side"}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#525B56]">Morning Window</span>
                <strong className="tabular-nums">
                  {completedOrder.deliveryDate} • {completedOrder.deliveryWindow}
                </strong>
              </div>
            </div>
            <p className="text-[11px] text-[#525B56]">
              {isCod
                ? `Prepare exact cash of ${formatPhp(completedOrder.subtotal)} for our rider during your morning delivery wave.`
                : "Our automated verifier will confirm your QR Ph screenshot and queue your order for the 3:00 AM palengke prep run."}
            </p>
            <Link
              href={trackHref}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F8A5F] px-3 py-2 text-xs font-extrabold text-white"
            >
              <PackageSearch className="h-3.5 w-3.5" />
              Track Live Order Status
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmitOrder}
      className="my-2 space-y-4 rounded-2xl border border-[#E7E2D9] bg-[#FAF8F5] p-4 text-[#1F2421]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0F8A5F] text-white">
            <ShoppingBag className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-[#1F2421]">
              {title || "In-Thread Checkout"}
            </h3>
            <p className="text-[11px] font-medium text-[#525B56]">
              Brgy. Silangan QR Ph Preorder • Cutoff {settings.cutoffTimePht} PHT
            </p>
          </div>
        </div>
        {items.length > 0 && (
          <span className="rounded-lg bg-[#FCEEE8] px-2.5 py-1 text-xs font-extrabold text-[#C24914] tabular-nums">
            {formatPhp(subtotal)}
          </span>
        )}
      </div>

      {/* Live Basket Summary */}
      <div className="space-y-2 rounded-xl border border-[#E7E2D9] bg-white p-3">
        <div className="flex items-center justify-between text-xs font-bold text-[#1F2421]">
          <span>Your Live Basket</span>
          <span className="text-[11px] font-semibold text-[#525B56] tabular-nums">
            {totalRtcPouches > 0 ? `${totalRtcPouches} RTC` : ""}
            {totalRtcPouches > 0 && totalRtePouches > 0 ? " • " : ""}
            {totalRtePouches > 0 ? `${totalRtePouches} RTE` : ""}
          </span>
        </div>

        {!hydrated ? (
          <p className="text-xs text-[#525B56]">Loading basket…</p>
        ) : items.length === 0 ? (
          <p className="rounded-lg bg-[#FAF8F5] p-2.5 text-xs text-[#525B56]">
            Your basket is currently empty. Tap any <strong>Add to Basket</strong> button on the
            recommended dishes above to add them here!
          </p>
        ) : (
          <div className="divide-y divide-[#E7E2D9]">
            {items.map((item) => (
              <div key={item.cartKey} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-[#1F2421]">
                    {item.dishName}{" "}
                    <span
                      className={`ml-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        item.mode === "rtc"
                          ? "bg-[#E8F6F0] text-[#0F8A5F]"
                          : "bg-[#FCEEE8] text-[#C24914]"
                      }`}
                    >
                      {item.mode}
                    </span>
                  </p>
                  {item.excludedLabels.length > 0 && (
                    <p className="truncate text-[10px] font-semibold text-[#0F8A5F]">
                      No {item.excludedLabels.join(", ")} (-
                      {formatPhp(item.pantrySavingsPerUnit * item.qty)})
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateQty(item.cartKey, item.qty - 1)}
                    aria-label="Decrease quantity"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E7E2D9] bg-[#FAF8F5] text-[#1F2421]"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-bold tabular-nums">{item.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateQty(item.cartKey, item.qty + 1)}
                    aria-label="Increase quantity"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E7E2D9] bg-[#FAF8F5] text-[#1F2421]"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item.cartKey)}
                    aria-label="Remove item"
                    className="ml-1 flex h-7 w-7 items-center justify-center rounded-lg text-[#525B56] hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {items.length > 0 && (
          <div className="flex items-center justify-between border-t border-[#E7E2D9] pt-2 text-xs">
            <span className="font-semibold text-[#525B56]">
              {totalPantrySavings > 0
                ? `Saved ${formatPhp(totalPantrySavings)} on pantry exclusions`
                : "Total Due (QR Ph)"}
            </span>
            <strong className="text-sm font-extrabold text-[#1F2421] tabular-nums">
              {formatPhp(subtotal)}
            </strong>
          </div>
        )}
      </div>

      {items.length > 0 && (
        <>
          {/* Sign-In Notice (Live Firebase only) */}
          {configured && !isDemoMode && !user && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#0F8A5F]/25 bg-[#E8F6F0] p-3">
              <p className="text-xs font-semibold text-[#0F8A5F]">
                Sign in with Google to save your order &amp; receipt.
              </p>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0F8A5F] px-3 py-1.5 text-xs font-bold text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            </div>
          )}

          {/* Delivery Details & Silangan Wave Auto-Assignment */}
          <div className="space-y-2.5 rounded-xl border border-[#E7E2D9] bg-white p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#1F2421]">
              <MapPin className="h-3.5 w-3.5 text-[#0F8A5F]" />
              Barangay Silangan Delivery Details
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                required
                placeholder="Your full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2 text-xs font-medium text-[#1F2421] outline-none focus:border-[#0F8A5F]"
              />
              <input
                type="tel"
                required
                placeholder="Mobile no. (e.g. 0917...)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2 text-xs font-medium text-[#1F2421] outline-none focus:border-[#0F8A5F]"
              />
            </div>

            <div className="space-y-1.5">
              <ShareLocationField
                location={location}
                onChange={setLocation}
                onFallbackToManual={() => setShowManualAddress(true)}
                compact
              />

              <button
                type="button"
                onClick={() => setShowManualAddress((prev) => !prev)}
                className="w-full text-center text-[11px] font-bold text-[#525B56] underline underline-offset-2 hover:text-[#0F8A5F]"
              >
                {showManualAddress
                  ? "Hide manual address fields"
                  : location
                    ? "Add subdivision or house no. (optional)"
                    : "Or enter Barangay Silangan address manually"}
              </button>
            </div>

            {assignedZone && (
              <div
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold tabular-nums ${
                  assignedZone.id === "east"
                    ? "bg-[#E8F6F0] text-[#0F8A5F]"
                    : "bg-[#FCEEE8] text-[#C24914]"
                }`}
              >
                Auto-assigned: {assignedZone.label} • {assignedZone.window}
              </div>
            )}

            {showManualAddress && (
              <div className="space-y-2 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5]/80 p-2.5">
                <select
                  required={!location}
                  value={subdivision}
                  onChange={(e) => setSubdivision(e.target.value)}
                  className="w-full rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-semibold text-[#1F2421] outline-none focus:border-[#0F8A5F]"
                >
                  <option value="">
                    {location
                      ? "Override subdivision (optional)…"
                      : "Select your Barangay Silangan subdivision / street…"}
                  </option>
                  <optgroup label={`${settings.deliveryZones.east.label} (${settings.deliveryZones.east.window})`}>
                    {settings.deliveryZones.east.subdivisions.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={`${settings.deliveryZones.west.label} (${settings.deliveryZones.west.window})`}>
                    {settings.deliveryZones.west.subdivisions.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </optgroup>
                </select>

                <input
                  type="text"
                  required={!location}
                  placeholder={
                    location
                      ? "House / Block / Lot no. (optional)"
                      : "House / Block / Lot / Street no."
                  }
                  value={houseAddress}
                  onChange={(e) => setHouseAddress(e.target.value)}
                  className="w-full rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-medium text-[#1F2421] outline-none focus:border-[#0F8A5F]"
                />
              </div>
            )}

            <input
              type="text"
              placeholder="Gate color / landmark notes (optional)"
              value={landmarkNotes}
              onChange={(e) => setLandmarkNotes(e.target.value)}
              className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2 text-xs font-medium text-[#1F2421] outline-none focus:border-[#0F8A5F]"
            />
          </div>

          {/* Payment Method: QR Ph or Cash on Delivery (COD) */}
          <div className="space-y-3 rounded-xl border border-[#E7E2D9] bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#1F2421]">Payment Method</p>
              <span className="text-xs font-extrabold text-[#C24914] tabular-nums">
                {formatPhp(subtotal)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod("qrph");
                  setError(null);
                }}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] font-extrabold transition ${
                  paymentMethod === "qrph"
                    ? "border-[#0F8A5F] bg-[#E8F6F0] text-[#0F8A5F]"
                    : "border-[#E7E2D9] bg-[#FAF8F5] text-[#525B56]"
                }`}
              >
                <QrCode className="h-3.5 w-3.5 shrink-0" />
                QR Ph
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod("cod");
                  setError(null);
                }}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] font-extrabold transition ${
                  paymentMethod === "cod"
                    ? "border-[#C24914] bg-[#FCEEE8] text-[#C24914]"
                    : "border-[#E7E2D9] bg-[#FAF8F5] text-[#525B56]"
                }`}
              >
                <Banknote className="h-3.5 w-3.5 shrink-0" />
                Cash on Delivery
              </button>
            </div>

            {paymentMethod === "cod" ? (
              <div className="rounded-xl border border-[#C24914]/25 bg-[#FCEEE8]/50 p-3 text-xs">
                <p className="font-extrabold text-[#1F2421]">
                  Pay Cash at Your Gate —{" "}
                  <span className="text-[#C24914] tabular-nums">{formatPhp(subtotal)}</span>
                </p>
                <p className="mt-1 text-[11px] leading-snug text-[#525B56]">
                  No receipt upload needed. Prepare exact cash for our Barangay Silangan rider on
                  morning delivery.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col items-center gap-2.5 rounded-xl bg-[#FAF8F5] p-3 sm:flex-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={settings.qrPhStorageUrl}
                    alt="Silangan Fresh QR Ph payment code"
                    className="h-28 w-28 rounded-xl border border-[#E7E2D9] bg-white object-contain p-1.5"
                  />
                  <div className="flex w-full flex-1 flex-col gap-2">
                    <button
                      type="button"
                      onClick={handleCopyAmount}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 py-1.5 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
                    >
                      {copiedAmount ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#0F8A5F]" />
                          Copied {subtotal.toFixed(2)}
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Exact Amount ({formatPhp(subtotal)})
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveQr}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 py-1.5 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Save QR Image
                    </button>
                  </div>
                </div>

                {/* Receipt Screenshot Input */}
                <div className="space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed px-3 py-2 text-xs font-bold transition ${
                      receiptFile
                        ? "border-[#0F8A5F] bg-[#E8F6F0]/60 text-[#0F8A5F]"
                        : "border-[#D8D0C3] bg-[#FAF8F5] text-[#1F2421] hover:border-[#C24914]"
                    }`}
                  >
                    <Upload className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {receiptFile
                        ? `Receipt attached: ${receiptFile.name}`
                        : "Upload QR Ph Payment Screenshot"}
                    </span>
                  </button>

                  <input
                    type="text"
                    placeholder="Reference No. (optional — speeds up auto-verification)"
                    value={refNumberHint}
                    onChange={(e) => setRefNumberHint(e.target.value)}
                    className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2 text-xs font-medium text-[#1F2421] outline-none focus:border-[#0F8A5F]"
                  />

                  <p className="flex items-start gap-1.5 text-[10px] leading-snug text-[#525B56]">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                    Screenshots are checked automatically to verify your exact amount and reference
                    number before locking your 3:00 AM palengke slots.
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Progress Bar */}
          {submitting && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E7E2D9]">
                <div
                  className="h-full rounded-full bg-[#0F8A5F] transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              <p className="text-center text-[11px] font-semibold text-[#0F8A5F] tabular-nums">
                {paymentMethod === "cod"
                  ? `Submitting COD order… ${uploadProgress}%`
                  : `Submitting order & verifying receipt… ${uploadProgress}%`}
              </p>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
            >
              {error}
            </div>
          )}

          {/* Primary Submit CTA */}
          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C24914] px-4 py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#A63D10] disabled:opacity-60 tabular-nums"
          >
            {submitting
              ? "Placing Order…"
              : paymentMethod === "cod"
                ? `Place COD Order • ${formatPhp(subtotal)}`
                : `Place Order • ${formatPhp(subtotal)}`}
          </button>
        </>
      )}
      <CheckoutAccountChoiceModal
        open={showAccountChoice}
        busy={submitting}
        error={choiceError}
        onClose={() => setShowAccountChoice(false)}
        onSignInAndComplete={() => void handleSignInAndComplete()}
        onContinueAsGuest={() => void executeInlineOrder({ guestCheckout: true })}
      />
    </form>
  );
}
