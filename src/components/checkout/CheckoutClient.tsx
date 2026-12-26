"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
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
  Sparkles,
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
import { CutoffCountdownBanner } from "@/components/storefront/CutoffCountdownBanner";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { formatAuthError } from "@/lib/auth-errors";
import {
  matchDishForDeepLink,
  parseCheckoutSearchParams,
  resolveRemovableIngredientIds,
} from "@/lib/checkout-deeplink";
import { getFirebaseServices } from "@/lib/firebase/client";
import { COLLECTIONS, STORAGE_PATHS } from "@/lib/firebase/collections";
import { buildTrackingPath, saveGuestTrackedOrder } from "@/lib/guest-tracking";
import { computeRtcUnitPricing, formatPhp } from "@/lib/pricing";
import { getActiveCutoffSchedule } from "@/lib/time";
import type {
  CustomerLocationPin,
  DeliveryZoneId,
  MenuItem,
  PaymentMethod,
  StoreSettings,
} from "@/types";

interface CreatedOrderReceipt {
  orderId: string;
  trackingToken?: string;
  isGuest: boolean;
  subtotal: number;
  paymentMethod: PaymentMethod;
  deliveryDate: string;
  zone: DeliveryZoneId;
  deliveryWindow: string;
  receiptUploaded: boolean;
}

export interface CheckoutClientProps {
  initialSettings?: StoreSettings;
  initialMenuItems?: MenuItem[];
}

export function CheckoutClient({
  initialSettings,
  initialMenuItems,
}: CheckoutClientProps = {}) {
  const { settings, menuItems, loading: catalogLoading, isDemoMode } = useStorefrontData({
    initialSettings,
    initialMenuItems,
  });
  const {
    user,
    profile,
    hasPasswordProvider,
    configured,
    signInWithGoogle,
    linkPasswordToAccount,
    saveCustomerProfile,
  } = useAuth();
  const {
    items,
    subtotal,
    totalPantrySavings,
    totalRtcPouches,
    totalRtePouches,
    addItem,
    updateQty,
    removeItem,
    clearCart,
    hydrated,
  } = useCart();

  const [name, setName] = useState(profile?.name ?? user?.displayName ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [location, setLocation] = useState<CustomerLocationPin | null>(
    profile?.savedAddress?.location ?? null
  );
  const [houseAddress, setHouseAddress] = useState(profile?.savedAddress?.houseAddress ?? "");
  const [subdivision, setSubdivision] = useState(profile?.savedAddress?.subdivision ?? "");
  const [showManualAddress, setShowManualAddress] = useState(false);
  const [landmarkNotes, setLandmarkNotes] = useState(profile?.savedAddress?.landmarkNotes ?? "");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("qrph");

  const [copiedAmount, setCopiedAmount] = useState(false);
  const [copiedTrackLink, setCopiedTrackLink] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [refNumberHint, setRefNumberHint] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [showAccountChoice, setShowAccountChoice] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<CreatedOrderReceipt | null>(null);
  const [pwSetupPassword, setPwSetupPassword] = useState("");
  const [pwSetupConfirm, setPwSetupConfirm] = useState("");
  const [pwSetupBusy, setPwSetupBusy] = useState(false);
  const [pwSetupSent, setPwSetupSent] = useState(false);
  const [pwSetupError, setPwSetupError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const deepLinkAppliedRef = useRef(false);
  const prefilledKeyRef = useRef<string | null>(null);

  // Auto-populate customer delivery fields once Firebase Auth / profile loads asynchronously
  useEffect(() => {
    if (!user) {
      prefilledKeyRef.current = null;
      return;
    }
    const nextKey = `${user.uid}:${profile ? "profile" : "auth"}`;
    if (prefilledKeyRef.current === nextKey) return;
    prefilledKeyRef.current = nextKey;

    const savedName = profile?.name?.trim() || user.displayName?.trim() || "";
    const savedPhone = profile?.phone?.trim() || "";
    const savedAddr = profile?.savedAddress;

    if (savedName) setName((prev) => (prev.trim() ? prev : savedName));
    if (savedPhone) setPhone((prev) => (prev.trim() ? prev : savedPhone));
    if (savedAddr?.houseAddress) {
      setHouseAddress((prev) => (prev.trim() ? prev : savedAddr.houseAddress));
    }
    if (savedAddr?.subdivision) {
      setSubdivision((prev) => (prev ? prev : savedAddr.subdivision));
    }
    if (savedAddr?.landmarkNotes) {
      setLandmarkNotes((prev) => (prev.trim() ? prev : savedAddr.landmarkNotes));
    }
    if (savedAddr?.location) {
      setLocation((prev) => prev ?? savedAddr.location ?? null);
    } else if (savedAddr?.houseAddress || savedAddr?.subdivision) {
      setShowManualAddress(true);
    }
  }, [user, profile]);

  // Pre-fill basket when opened via an AI-generated `/checkout?add=...` link (Claude / ChatGPT)
  useEffect(() => {
    if (deepLinkAppliedRef.current || !hydrated || catalogLoading || menuItems.length === 0) {
      return;
    }
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const { items: requested, consumedKeys } = parseCheckoutSearchParams(params, menuItems);
    if (consumedKeys.length === 0) return;

    deepLinkAppliedRef.current = true;
    let addedCount = 0;
    let fellBackFromRte = false;

    for (const req of requested) {
      const dish = matchDishForDeepLink(menuItems, req.dishId);
      if (!dish) continue;

      const useRte =
        req.mode === "rte" &&
        dish.modes.rte.status === "active" &&
        dish.modes.rte.remainingPackSlots > 0;

      if (useRte) {
        addItem({
          dishId: dish.id,
          dishName: dish.name,
          mode: "rte",
          qty: Math.min(req.qty, dish.modes.rte.remainingPackSlots),
          baseUnitPrice: dish.modes.rte.pricePerPack,
          pantrySavingsPerUnit: 0,
          unitPrice: dish.modes.rte.pricePerPack,
          excludedIngredientIds: [],
          excludedLabels: [],
          addOnIds: [],
          addOnLabels: [],
          addOnsTotalPerUnit: 0,
          maxSlots: dish.modes.rte.remainingPackSlots,
          photoUrl: dish.photoRteUrl,
        });
        addedCount += 1;
        continue;
      }

      if (req.mode === "rte") {
        fellBackFromRte = true;
      }

      if (dish.modes.rtc.status !== "active" || dish.modes.rtc.remainingPieceSlots <= 0) {
        continue;
      }

      const validExcludedIds = resolveRemovableIngredientIds(dish, req.excludedIngredientIds);
      const pricing = computeRtcUnitPricing(dish, validExcludedIds);
      addItem({
        dishId: dish.id,
        dishName: dish.name,
        mode: "rtc",
        qty: Math.min(req.qty, dish.modes.rtc.remainingPieceSlots),
        baseUnitPrice: pricing.basePrice,
        pantrySavingsPerUnit: pricing.pantrySavings,
        unitPrice: pricing.unitPrice,
        excludedIngredientIds: validExcludedIds,
        excludedLabels: pricing.excludedLabels,
        addOnIds: [],
        addOnLabels: [],
        addOnsTotalPerUnit: 0,
        maxSlots: dish.modes.rtc.remainingPieceSlots,
        photoUrl: dish.photoRtcUrl,
      });
      addedCount += 1;
    }

    if (addedCount > 0) {
      const fallbackNote = fellBackFromRte
        ? " Ready-to-Eat is coming soon, so Ready-to-Cook kits were loaded instead."
        : "";
      setDeepLinkNotice(
        `Loaded ${addedCount} ${addedCount === 1 ? "dish" : "dishes"} from your AI meal plan with live store pricing & pantry savings.${fallbackNote}`
      );
    }

    // Strip consumed deep-link params from the URL so refreshing does not duplicate items
    for (const key of consumedKeys) {
      params.delete(key);
    }
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
    window.history.replaceState({}, "", nextUrl);
  }, [hydrated, catalogLoading, menuItems, addItem]);

  // Automatic Barangay Silangan wave assignment (subdivision or shared GPS pin)
  const assignedZone = useMemo<{
    id: DeliveryZoneId;
    label: string;
    window: string;
    description: string;
  } | null>(() => {
    if (subdivision) {
      if (settings.deliveryZones.east.subdivisions.includes(subdivision)) {
        return {
          id: "east",
          label: settings.deliveryZones.east.label,
          window: settings.deliveryZones.east.window,
          description: settings.deliveryZones.east.description,
        };
      }
      if (settings.deliveryZones.west.subdivisions.includes(subdivision)) {
        return {
          id: "west",
          label: settings.deliveryZones.west.label,
          window: settings.deliveryZones.west.window,
          description: settings.deliveryZones.west.description,
        };
      }
    }
    if (location) {
      return inferSilanganWaveFromLocation(settings, location);
    }
    return null;
  }, [settings, subdivision, location]);

  async function handleCopyAmount(amountToCopy: number) {
    try {
      await navigator.clipboard.writeText(amountToCopy.toFixed(2));
      setCopiedAmount(true);
      window.setTimeout(() => setCopiedAmount(false), 1800);
    } catch {
      // Fallback ignored on restricted WebViews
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
      setError("Please upload an image screenshot (JPG, PNG, or WebP) of your QR Ph receipt.");
      return;
    }
    if (file && file.size > 8 * 1024 * 1024) {
      setError("Receipt image must be smaller than 8 MB.");
      return;
    }
    setReceiptFile(file);
  }

  function validateCheckoutForm(): boolean {
    setError(null);

    if (items.length === 0) {
      setError("Your basket is empty.");
      return false;
    }
    const hasLocationOrAddress =
      Boolean(location) || (Boolean(houseAddress.trim()) && Boolean(subdivision));
    if (!name.trim() || !phone.trim() || !hasLocationOrAddress || !assignedZone) {
      setError(
        "Please enter your name, mobile number, and share your GPS location (or enter your Barangay Silangan address)."
      );
      return false;
    }
    if (paymentMethod === "qrph" && !receiptFile) {
      setError("Please attach your QR Ph payment screenshot before placing your order.");
      return false;
    }
    return true;
  }

  async function executeOrderSubmission(options: {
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
    setUploadProgress(5);

    try {
      // Preview / Demo mode when Firebase env vars are not attached yet
      if (!configured || isDemoMode) {
        const schedule = getActiveCutoffSchedule(settings.cutoffTimePht, new Date());
        setUploadProgress(65);
        await new Promise((r) => window.setTimeout(r, 400));
        setUploadProgress(100);
        const demoOrderId = `DEMO-${Date.now().toString(36).toUpperCase()}`;
        saveGuestTrackedOrder({
          orderId: demoOrderId,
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
        setCreatedOrder({
          orderId: demoOrderId,
          isGuest: true,
          subtotal,
          paymentMethod,
          deliveryDate: schedule.deliveryDate,
          zone: assignedZone.id,
          deliveryWindow: assignedZone.window,
          receiptUploaded: paymentMethod === "qrph",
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

      // 1. Create order atomically via trusted server API route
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
      } else if (activeUser) {
        // Best-effort save customer delivery details so future checkouts pre-fill automatically
        void saveCustomerProfile(
          {
            name: name.trim(),
            phone: phone.trim(),
            savedAddress: {
              houseAddress: houseAddress.trim(),
              subdivision,
              landmarkNotes: landmarkNotes.trim(),
              ...(location ? { location } : {}),
            },
          },
          activeUser
        ).catch(() => {
          // Non-blocking: order is already created
        });
      }

      // Cash on Delivery (COD): skip receipt upload & OCR
      if (paymentMethod === "cod") {
        setUploadProgress(100);
        setCreatedOrder({
          orderId,
          trackingToken,
          isGuest: isGuestOrder,
          subtotal: finalSubtotal,
          paymentMethod: "cod",
          deliveryDate: finalDeliveryDate,
          zone: finalZone,
          deliveryWindow: finalWindow,
          receiptUploaded: false,
        });
        clearCart();
        return;
      }

      setUploadProgress(35);

      // 2. Best-effort upload to Firebase Storage (fast 4s timeout so Starter Tier falls through immediately)
      let downloadUrl = "";
      if (receiptFile && !isGuestOrder && activeUser) {
        try {
          const { db, storage } = getFirebaseServices();
          const ext = receiptFile.name.split(".").pop()?.toLowerCase() || "jpg";
          const storageRef = ref(storage, STORAGE_PATHS.orderReceipt(orderId, `receipt.${ext}`));
          const uploadTask = uploadBytesResumable(storageRef, receiptFile, {
            contentType: receiptFile.type,
          });

          downloadUrl = await Promise.race<string>([
            new Promise<string>((resolve, reject) => {
              uploadTask.on(
                "state_changed",
                (snap) => {
                  const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
                  setUploadProgress(Math.max(35, Math.min(75, pct)));
                },
                (err) => reject(err),
                async () => {
                  try {
                    const url = await getDownloadURL(uploadTask.snapshot.ref);
                    resolve(url);
                  } catch (err) {
                    reject(err);
                  }
                }
              );
            }),
            new Promise<never>((_, reject) => {
              window.setTimeout(() => {
                uploadTask.cancel();
                reject(new Error("Storage upload timed out"));
              }, 4000);
            }),
          ]);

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
          // Proceed straight to server-side Hybrid OCR even if Storage upload is unavailable
        }
      }

      // 3. Call secured server-side Hybrid OCR (accepts Bearer ID token OR guest trackingToken)
      setUploadProgress(85);
      let ocrOk = false;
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

        const ocrResponse = await fetch("/api/ocr/verify", {
          method: "POST",
          headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
          body: ocrForm,
        });
        ocrOk = ocrResponse.ok;
      }
      setUploadProgress(100);

      setCreatedOrder({
        orderId,
        trackingToken,
        isGuest: isGuestOrder,
        subtotal: finalSubtotal,
        paymentMethod: "qrph",
        deliveryDate: finalDeliveryDate,
        zone: finalZone,
        deliveryWindow: finalWindow,
        receiptUploaded: ocrOk || Boolean(downloadUrl),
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
    if (!validateCheckoutForm()) return;

    // Ask unsigned-in customers whether to sign in to track across devices or continue as guest
    if (configured && !isDemoMode && !user) {
      setChoiceError(null);
      setShowAccountChoice(true);
      return;
    }

    await executeOrderSubmission({ guestCheckout: !user });
  }

  async function handleSignInAndComplete() {
    setChoiceError(null);
    setSubmitting(true);
    try {
      const signedInUser = await signInWithGoogle();
      if (!signedInUser) {
        setChoiceError("Google sign-in did not complete. You can try again or continue as guest.");
        setSubmitting(false);
        return;
      }
      await executeOrderSubmission({ guestCheckout: false, overrideUser: signedInUser });
    } catch (err) {
      setChoiceError(formatAuthError(err));
      setSubmitting(false);
    }
  }

  async function handleCopyTrackLink(orderId: string, trackingToken?: string) {
    try {
      const path = buildTrackingPath(orderId, trackingToken);
      const fullUrl =
        typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedTrackLink(true);
      window.setTimeout(() => setCopiedTrackLink(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  }

  if (createdOrder) {
    const isCod = createdOrder.paymentMethod === "cod";
    const trackHref = buildTrackingPath(createdOrder.orderId, createdOrder.trackingToken);
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <section className="space-y-4 rounded-2xl border border-[#0F8A5F]/30 bg-white p-6 text-center shadow-xs">
          <CheckCircle2 className="mx-auto h-12 w-12 text-[#0F8A5F]" />
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[#0F8A5F]">
              {isCod ? "Cash on Delivery Order Submitted" : "Order Submitted & Receipt Uploaded"}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold text-[#1F2421]">
              Salamat! Order Received
            </h1>
            <p className="mt-1 text-xs font-semibold text-[#525B56] tabular-nums">
              Ref: {createdOrder.orderId}
              {createdOrder.isGuest ? " • Guest Order" : ""}
            </p>
          </div>

          <div className="rounded-xl bg-[#FAF8F5] p-4 text-left text-sm">
            <div className="flex justify-between py-1">
              <span className="text-[#525B56]">
                {isCod ? "Cash Due on Delivery (COD)" : "Total Paid (QR Ph)"}
              </span>
              <strong className="text-[#1F2421] tabular-nums">
                {formatPhp(createdOrder.subtotal)}
              </strong>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-[#525B56]">Delivery Wave</span>
              <strong
                className={
                  createdOrder.zone === "east" ? "text-[#0F8A5F]" : "text-[#C24914]"
                }
              >
                {createdOrder.zone === "east" ? "Wave 1 — East Side" : "Wave 2 — West Side"}
              </strong>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-[#525B56]">Morning Window</span>
              <strong className="text-[#1F2421] tabular-nums">
                {createdOrder.deliveryDate} • {createdOrder.deliveryWindow}
              </strong>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#525B56]">
            {isCod ? (
              <>
                Please prepare exact cash of{" "}
                <strong className="tabular-nums">{formatPhp(createdOrder.subtotal)}</strong> for our
                rider during your morning delivery wave. Once confirmed by our hub, your order
                enters the <strong>3:00 AM palengke prep queue</strong>.
              </>
            ) : (
              <>
                Our automated receipt verifier will confirm your QR Ph screenshot shortly and move
                your order into our <strong>3:00 AM palengke prep queue</strong>.
              </>
            )}
          </p>

          {!createdOrder.isGuest && user?.email && (!hasPasswordProvider || pwSetupSent) && (
            <div className="space-y-2.5 rounded-2xl border border-[#0F8A5F]/25 bg-[#E8F6F0]/60 p-4 text-left">
              <p className="text-xs font-extrabold text-[#1F2421]">
                Create a password for <span className="text-[#0F8A5F]">{user.email}</span>
              </p>
              <p className="text-[11px] leading-relaxed text-[#525B56]">
                Your Google email is your username. Save a password right here (no email needed) so
                you can sign in anytime with username &amp; password or Google.
              </p>
              {pwSetupSent ? (
                <p
                  role="status"
                  className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#0F8A5F]"
                >
                  Password saved for {user.email}! You can now sign in with username &amp; password
                  anytime.
                </p>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPwSetupError(null);
                    if (pwSetupPassword.length < 8) {
                      setPwSetupError("Password must be at least 8 characters long.");
                      return;
                    }
                    if (pwSetupPassword !== pwSetupConfirm) {
                      setPwSetupError("Passwords do not match.");
                      return;
                    }
                    setPwSetupBusy(true);
                    try {
                      await linkPasswordToAccount(pwSetupPassword);
                      setPwSetupSent(true);
                      setPwSetupPassword("");
                      setPwSetupConfirm("");
                    } catch (err) {
                      setPwSetupError(formatAuthError(err));
                    } finally {
                      setPwSetupBusy(false);
                    }
                  }}
                  className="space-y-2"
                >
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={pwSetupPassword}
                      onChange={(e) => setPwSetupPassword(e.target.value)}
                      placeholder="New password (8+ chars)"
                      className="w-full rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#0F8A5F]"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={pwSetupConfirm}
                      onChange={(e) => setPwSetupConfirm(e.target.value)}
                      placeholder="Confirm password"
                      className="w-full rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#0F8A5F]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={pwSetupBusy}
                    className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-[#0F8A5F] px-3 text-xs font-extrabold text-white transition hover:bg-[#0B6F4C] disabled:opacity-55"
                  >
                    {pwSetupBusy ? "Saving Password…" : "Save Password"}
                  </button>
                </form>
              )}
              {pwSetupError && (
                <p role="alert" className="text-[11px] font-bold text-[#C24914]">
                  {pwSetupError}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <Link
              href={trackHref}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-extrabold text-white transition hover:bg-[#0B6F4C]"
            >
              <PackageSearch className="h-4 w-4" />
              Track Live Order Status
            </Link>

            {createdOrder.trackingToken && (
              <button
                type="button"
                onClick={() =>
                  void handleCopyTrackLink(createdOrder.orderId, createdOrder.trackingToken)
                }
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-4 py-2.5 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
              >
                {copiedTrackLink ? (
                  <>
                    <Check className="h-4 w-4 text-[#0F8A5F]" />
                    Tracking Link Copied! Save it to check anytime
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#525B56]" />
                    Copy Personal Order Tracking Link
                  </>
                )}
              </button>
            )}

            <Link
              href="/"
              className="inline-flex min-h-10 w-full items-center justify-center rounded-xl px-4 py-2 text-xs font-bold text-[#525B56] hover:text-[#1F2421]"
            >
              Back to Storefront
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-5 pb-12">
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0F8A5F]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Menu
        </Link>
        <span className="text-xs font-bold text-[#525B56]">{settings.businessName}</span>
      </div>

      <CutoffCountdownBanner cutoffTimePht={settings.cutoffTimePht} />

      {!hydrated ? (
        <div className="h-40 animate-pulse rounded-2xl border border-[#E7E2D9] bg-white" />
      ) : items.length === 0 ? (
        <section className="rounded-2xl border border-[#E7E2D9] bg-white p-8 text-center shadow-xs">
          <p className="text-base font-bold text-[#1F2421]">Your basket is empty</p>
          <p className="mt-1 text-sm text-[#525B56]">
            Add Ready-to-Cook kits or Ready-to-Eat pouches before the 7:30 PM cutoff.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0F8A5F] px-6 py-3 text-sm font-bold text-white"
          >
            Browse Ulam Menu
          </Link>
        </section>
      ) : (
        <form onSubmit={(e) => void handleSubmitOrder(e)} className="space-y-4">
          {deepLinkNotice && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-2xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-4 py-3 text-xs font-semibold text-[#0F8A5F]"
            >
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{deepLinkNotice}</span>
            </div>
          )}

          {/* Mixed Basket Summary */}
          <section className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-extrabold text-[#1F2421]">Your Mixed Basket</h1>
              <div className="flex gap-1.5 text-[11px] font-bold tabular-nums">
                {totalRtcPouches > 0 && (
                  <span className="rounded-full bg-[#E8F6F0] px-2 py-0.5 text-[#0F8A5F]">
                    {totalRtcPouches} RTC
                  </span>
                )}
                {totalRtePouches > 0 && (
                  <span className="rounded-full bg-[#FCEEE8] px-2 py-0.5 text-[#C24914]">
                    {totalRtePouches} RTE
                  </span>
                )}
              </div>
            </div>

            <ul className="divide-y divide-[#E7E2D9]">
              {items.map((item) => {
                const lineTotal = (item.unitPrice + item.addOnsTotalPerUnit) * item.qty;
                return (
                  <li key={item.cartKey} className="space-y-2 py-3 first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold text-white ${
                            item.mode === "rtc" ? "bg-[#0F8A5F]" : "bg-[#C24914]"
                          }`}
                        >
                          {item.mode === "rtc" ? "Ready-to-Cook" : "Ready-to-Eat"}
                        </span>
                        <p className="mt-1 text-sm font-bold text-[#1F2421]">{item.dishName}</p>
                        {item.excludedLabels.length > 0 && (
                          <p className="text-[11px] font-semibold text-[#C24914]">
                            No: {item.excludedLabels.join(", ")} (saved{" "}
                            {formatPhp(item.pantrySavingsPerUnit * item.qty)})
                          </p>
                        )}
                        {item.addOnLabels.length > 0 && (
                          <p className="text-[11px] font-medium text-[#525B56]">
                            + {item.addOnLabels.join(", ")}
                          </p>
                        )}
                      </div>
                      <span className="text-sm font-extrabold text-[#1F2421] tabular-nums">
                        {formatPhp(lineTotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-[#E7E2D9] bg-[#FAF8F5]">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          onClick={() => updateQty(item.cartKey, item.qty - 1)}
                          className="flex h-8 w-8 items-center justify-center text-[#1F2421]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-7 text-center text-xs font-bold tabular-nums">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() => updateQty(item.cartKey, item.qty + 1)}
                          className="flex h-8 w-8 items-center justify-center text-[#1F2421]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.cartKey)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#525B56] hover:text-[#C24914]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="border-t border-[#E7E2D9] pt-3">
              {totalPantrySavings > 0 && (
                <div className="mb-1 flex justify-between text-xs font-semibold text-[#0F8A5F] tabular-nums">
                  <span>Pantry exclusion savings</span>
                  <span>-{formatPhp(totalPantrySavings)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold text-[#1F2421] tabular-nums">
                <span>Exact Amount to Pay</span>
                <span>{formatPhp(subtotal)}</span>
              </div>
            </div>
          </section>

          {/* Delivery Wave Auto-Assignment & Address */}
          <section className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2 text-[#0F8A5F]">
              <MapPin className="h-5 w-5" />
              <h2 className="text-base font-bold text-[#1F2421]">
                Barangay Silangan Delivery Details
              </h2>
            </div>

            {configured && !isDemoMode && !user && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-4 py-2 text-xs font-bold text-[#0F8A5F]"
              >
                <LogIn className="h-4 w-4" />
                Optional: Sign in with Google (or checkout as guest below)
              </button>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2421]">Full Name</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Juan Dela Cruz"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#0F8A5F]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2421]">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  required
                  maxLength={30}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0917 123 4567"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-[#0F8A5F]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <ShareLocationField
                location={location}
                onChange={setLocation}
                onFallbackToManual={() => setShowManualAddress(true)}
              />

              <button
                type="button"
                onClick={() => setShowManualAddress((prev) => !prev)}
                className="w-full text-center text-xs font-bold text-[#525B56] underline underline-offset-2 hover:text-[#0F8A5F]"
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
                className={`rounded-xl px-3.5 py-2.5 text-xs ${
                  assignedZone.id === "east"
                    ? "border border-[#0F8A5F]/25 bg-[#E8F6F0] text-[#0F8A5F]"
                    : "border border-[#C24914]/25 bg-[#FCEEE8] text-[#C24914]"
                }`}
              >
                <p className="font-extrabold tabular-nums">
                  Assigned: {assignedZone.label} • {assignedZone.window}
                </p>
                <p className="mt-0.5 text-[#1F2421]/80">{assignedZone.description}</p>
              </div>
            )}

            {showManualAddress && (
              <div className="space-y-3 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5]/70 p-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1F2421]">
                    Subdivision / Street {location ? "(Optional override)" : "(Auto-Assigns Wave)"}
                  </label>
                  <select
                    required={!location}
                    value={subdivision}
                    onChange={(e) => setSubdivision(e.target.value)}
                    className="w-full rounded-xl border border-[#E7E2D9] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0F8A5F]"
                  >
                    <option value="">Select your Barangay Silangan street / subdivision…</option>
                    <optgroup
                      label={`${settings.deliveryZones.east.label} (${settings.deliveryZones.east.window})`}
                    >
                      {settings.deliveryZones.east.subdivisions.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup
                      label={`${settings.deliveryZones.west.label} (${settings.deliveryZones.west.window})`}
                    >
                      {settings.deliveryZones.west.subdivisions.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1F2421]">
                    House / Block / Lot No. {location ? "(Optional)" : ""}
                  </label>
                  <input
                    type="text"
                    required={!location}
                    maxLength={200}
                    value={houseAddress}
                    onChange={(e) => setHouseAddress(e.target.value)}
                    placeholder="Blk 4 Lot 12, Sampaguita St."
                    className="w-full rounded-xl border border-[#E7E2D9] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0F8A5F]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2421]">
                Landmark / Gate Notes (Optional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={landmarkNotes}
                onChange={(e) => setLandmarkNotes(e.target.value)}
                placeholder="Blue gate beside sari-sari store; leave with guard if unreachable"
                className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#0F8A5F]"
              />
            </div>
          </section>

          {/* Payment Method: QR Ph or Cash on Delivery (COD) */}
          <section className="space-y-4 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <div className="space-y-2">
              <h2 className="text-base font-bold text-[#1F2421]">Payment Method</h2>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod("qrph");
                    setError(null);
                  }}
                  className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                    paymentMethod === "qrph"
                      ? "border-[#0F8A5F] bg-[#E8F6F0] text-[#0F8A5F]"
                      : "border-[#E7E2D9] bg-[#FAF8F5] text-[#525B56] hover:text-[#1F2421]"
                  }`}
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                  QR Ph (GCash / Maya)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod("cod");
                    setError(null);
                  }}
                  className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                    paymentMethod === "cod"
                      ? "border-[#C24914] bg-[#FCEEE8] text-[#C24914]"
                      : "border-[#E7E2D9] bg-[#FAF8F5] text-[#525B56] hover:text-[#1F2421]"
                  }`}
                >
                  <Banknote className="h-4 w-4 shrink-0" />
                  Cash on Delivery (COD)
                </button>
              </div>
            </div>

            {paymentMethod === "cod" ? (
              <div className="space-y-3 rounded-xl border border-[#C24914]/25 bg-[#FCEEE8]/50 p-4">
                <div className="flex items-start gap-2.5">
                  <Banknote className="mt-0.5 h-5 w-5 shrink-0 text-[#C24914]" />
                  <div className="space-y-1 text-xs">
                    <p className="font-extrabold text-[#1F2421]">
                      Pay Cash at Your Gate —{" "}
                      <span className="text-[#C24914] tabular-nums">{formatPhp(subtotal)}</span>
                    </p>
                    <p className="leading-relaxed text-[#525B56]">
                      No receipt screenshot needed. Please prepare exact cash of{" "}
                      <strong className="text-[#1F2421] tabular-nums">{formatPhp(subtotal)}</strong>{" "}
                      for our Barangay Silangan rider during your morning delivery wave.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2 rounded-lg bg-white/80 px-3 py-2 text-[11px] text-[#525B56]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
                  <span>
                    Make sure your mobile number is reachable so our hub &amp; rider can confirm
                    your COD order before the 3:00 AM palengke run.
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-4">
                  <img
                    src={settings.qrPhStorageUrl}
                    alt={`${settings.businessName} QR Ph code`}
                    className="w-56 max-w-full rounded-xl border border-[#E7E2D9] bg-white p-2"
                  />
                  <p className="text-xs font-semibold text-[#525B56]">
                    Account: <strong className="text-[#1F2421]">{settings.qrPhAccountName}</strong>
                  </p>
                  <div className="grid w-full max-w-sm grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleSaveQr}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-bold text-[#1F2421]"
                    >
                      <Download className="h-4 w-4 text-[#0F8A5F]" />
                      Save QR
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyAmount(subtotal)}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0F8A5F] px-3 py-2 text-xs font-bold text-white tabular-nums"
                    >
                      {copiedAmount ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copiedAmount ? "Copied!" : `Copy ${formatPhp(subtotal)}`}
                    </button>
                  </div>
                </div>

                {/* Optional Reference Number Hint (speeds up Hybrid OCR & duplicate blocking) */}
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#1F2421]">
                    Reference Number{" "}
                    <span className="font-normal text-[#525B56]">
                      (optional, from GCash / Maya receipt)
                    </span>
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={refNumberHint}
                    onChange={(e) => setRefNumberHint(e.target.value)}
                    placeholder="e.g. 9021 844 210"
                    className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-semibold tabular-nums outline-none focus:border-[#0F8A5F]"
                  />
                </div>

                {/* Payment Screenshot Uploader (no Background Sync for iOS Safari) */}
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-[#1F2421]">
                    Upload Payment Receipt Screenshot
                  </label>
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
                    className="flex min-h-16 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#0F8A5F]/40 bg-[#E8F6F0]/40 px-4 py-3 text-xs font-bold text-[#0F8A5F] transition hover:bg-[#E8F6F0]"
                  >
                    <Upload className="h-5 w-5" />
                    {receiptFile ? receiptFile.name : "Tap to attach GCash / Maya / Bank receipt"}
                  </button>

                  {submitting && (
                    <div className="mt-2 space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#E7E2D9]">
                        <div
                          className="h-full bg-[#0F8A5F] transition-all duration-200"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <p className="text-right text-[11px] font-semibold text-[#525B56] tabular-nums">
                        Uploading receipt… {uploadProgress}%
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-start gap-2 rounded-xl bg-[#FAF8F5] px-3 py-2.5 text-[11px] leading-relaxed text-[#525B56]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
                  <span>
                    Your receipt screenshot is securely stored for{" "}
                    <strong>automated receipt verification</strong> (amount, reference number, and
                    timestamp) and is never visible to delivery riders.
                  </span>
                </div>
              </>
            )}
          </section>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[#C24914]/30 bg-[#FCEEE8] px-3.5 py-2.5 text-xs font-bold text-[#C24914]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-13 w-full items-center justify-center rounded-xl bg-[#C24914] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#A63D10] disabled:opacity-60 tabular-nums"
          >
            {submitting
              ? paymentMethod === "cod"
                ? "Placing COD Order…"
                : "Submitting Order & Receipt…"
              : paymentMethod === "cod"
                ? `Place COD Order • ${formatPhp(subtotal)}`
                : `Place Order • ${formatPhp(subtotal)}`}
          </button>
        </form>
      )}
      <CheckoutAccountChoiceModal
        open={showAccountChoice}
        busy={submitting}
        error={choiceError}
        onClose={() => setShowAccountChoice(false)}
        onSignInAndComplete={() => void handleSignInAndComplete()}
        onContinueAsGuest={() => void executeOrderSubmission({ guestCheckout: true })}
      />
    </main>
  );
}
