"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  RefreshCw,
  Snowflake,
  X,
} from "lucide-react";
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { useAuth } from "@/components/auth/AuthProvider";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { DEMO_DELIVERY_STOPS } from "@/lib/demo-ops";
import { getFirebaseServices, isFirebaseConfigured } from "@/lib/firebase/client";
import { COLLECTIONS, STORAGE_PATHS } from "@/lib/firebase/collections";
import {
  buildMapsNavigateUrl,
  buildRiderSmsHref,
  compressPodImage,
  compressPodToDataUrl,
} from "@/lib/rider-utils";
import { getActiveCutoffSchedule } from "@/lib/time";
import type { DeliveryIssueReason, DeliveryStop, DeliveryZoneId } from "@/types";

type StopFilter = "pending" | "delivered" | "issue";

const ISSUE_OPTIONS: Array<{ value: DeliveryIssueReason; label: string }> = [
  { value: "customer_unreachable", label: "Customer Unreachable" },
  { value: "gate_locked_guard_hold", label: "Gate Locked / Guard Hold" },
  { value: "wrong_pin", label: "Wrong Pin / Address" },
  { value: "other", label: "Other Issue" },
];

export function RiderPortalClient() {
  const { settings } = useStorefrontData();
  const { user, role, loading: authLoading } = useAuth();
  const configured = isFirebaseConfigured();

  const activeDeliveryDate = useMemo(
    () => getActiveCutoffSchedule(settings.cutoffTimePht, new Date()).deliveryDate,
    [settings.cutoffTimePht]
  );

  const [stops, setStops] = useState<DeliveryStop[]>(configured ? [] : DEMO_DELIVERY_STOPS);
  const [listenerError, setListenerError] = useState<string | null>(null);
  const [zone, setZone] = useState<DeliveryZoneId>("east");
  const autoSelectedZoneRef = useRef(false);
  const [filter, setFilter] = useState<StopFilter>("pending");
  const [icePacksChecked, setIcePacksChecked] = useState<Record<DeliveryZoneId, boolean>>({
    east: false,
    west: false,
  });
  const [waveReloadConfirmed, setWaveReloadConfirmed] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  // POD camera capture state
  const [capturingStopId, setCapturingStopId] = useState<string | null>(null);
  const capturingStopIdRef = useRef<string | null>(null);
  const [uploadingPod, setUploadingPod] = useState(false);
  const podInputRef = useRef<HTMLInputElement>(null);

  // Issue reporting modal state
  const [issueStop, setIssueStop] = useState<DeliveryStop | null>(null);
  const [issueReason, setIssueReason] = useState<DeliveryIssueReason>("customer_unreachable");
  const [issueNote, setIssueNote] = useState("");
  const [savingIssue, setSavingIssue] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!configured || authLoading) return;
    if (!user || (role !== "admin" && role !== "manager" && role !== "rider")) {
      setStops([]);
      return;
    }
    const { db } = getFirebaseServices();
    const stopsCol = collection(db, COLLECTIONS.DELIVERY_STOPS);
    setListenerError(null);

    if (role === "admin" || role === "manager") {
      // Read delivery_stops directly (no composite index needed; shows all active dates)
      const unsub = onSnapshot(
        stopsCol,
        (snap) => {
          setListenerError(null);
          const list = snap.docs
            .map((d) => d.data() as DeliveryStop)
            .sort((a, b) => (b.deliveryDate || "").localeCompare(a.deliveryDate || ""));
          setStops(list);
        },
        (err) => {
          console.error("[RiderPortal] admin stops listener error:", err.message);
          setListenerError(`Could not load delivery stops: ${err.message}`);
          setStops([]);
        }
      );
      return () => unsub();
    }

    let unclaimedPacked: DeliveryStop[] = [];
    let assignedStops: DeliveryStop[] = [];
    const mergeStops = () => {
      const byId = new Map<string, DeliveryStop>();
      for (const s of unclaimedPacked) byId.set(s.orderId, s);
      for (const s of assignedStops) byId.set(s.orderId, s);
      setStops(
        [...byId.values()].sort((a, b) =>
          (b.deliveryDate || "").localeCompare(a.deliveryDate || "")
        )
      );
    };

    const unclaimedQuery = query(
      stopsCol,
      where("riderId", "==", ""),
      where("fulfillmentStatus", "==", "packed")
    );
    const assignedQuery = query(stopsCol, where("riderId", "==", user.uid));

    const unsubUnclaimed = onSnapshot(
      unclaimedQuery,
      (snap) => {
        unclaimedPacked = snap.docs.map((d) => d.data() as DeliveryStop);
        mergeStops();
      },
      (err) => {
        console.error("[RiderPortal] unclaimed stops listener error:", err.message);
        setListenerError(`Could not load packed stops: ${err.message}`);
        unclaimedPacked = [];
        mergeStops();
      }
    );

    const unsubAssigned = onSnapshot(
      assignedQuery,
      (snap) => {
        assignedStops = snap.docs.map((d) => d.data() as DeliveryStop);
        mergeStops();
      },
      (err) => {
        console.error("[RiderPortal] assigned stops listener error:", err.message);
        assignedStops = [];
        mergeStops();
      }
    );

    return () => {
      unsubUnclaimed();
      unsubAssigned();
    };
  }, [configured, authLoading, user, role]);

  const eastCount = useMemo(() => stops.filter((s) => s.zone === "east").length, [stops]);
  const westCount = useMemo(() => stops.filter((s) => s.zone === "west").length, [stops]);

  // Auto-select whichever wave has stops if East is empty on initial load
  useEffect(() => {
    if (autoSelectedZoneRef.current || stops.length === 0) return;
    autoSelectedZoneRef.current = true;
    if (eastCount === 0 && westCount > 0) {
      setZone("west");
    }
  }, [stops.length, eastCount, westCount]);

  const waveStops = useMemo(
    () => stops.filter((s) => s.zone === zone),
    [stops, zone]
  );

  const deliveredCount = useMemo(
    () => waveStops.filter((s) => s.fulfillmentStatus === "delivered").length,
    [waveStops]
  );
  const packedCount = useMemo(
    () => waveStops.filter((s) => s.fulfillmentStatus === "packed").length,
    [waveStops]
  );
  const totalRtc = useMemo(
    () => waveStops.reduce((sum, s) => sum + s.totalRtcPouches, 0),
    [waveStops]
  );
  const totalRte = useMemo(
    () => waveStops.reduce((sum, s) => sum + s.totalRtePouches, 0),
    [waveStops]
  );
  const totalCodToCollect = useMemo(
    () =>
      waveStops.reduce(
        (sum, s) => sum + (s.paymentMethod === "cod" ? Number(s.codAmountDue ?? 0) : 0),
        0
      ),
    [waveStops]
  );

  const filteredStops = useMemo(() => {
    return waveStops.filter((s) => {
      if (filter === "pending") {
        return s.fulfillmentStatus === "packed" || s.fulfillmentStatus === "out_for_delivery";
      }
      if (filter === "delivered") {
        return s.fulfillmentStatus === "delivered";
      }
      return s.fulfillmentStatus === "issue";
    });
  }, [waveStops, filter]);

  const groupedBySubdivision = useMemo(() => {
    const map = new Map<string, DeliveryStop[]>();
    for (const stop of filteredStops) {
      const list = map.get(stop.subdivision) ?? [];
      list.push(stop);
      map.set(stop.subdivision, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredStops]);

  const progressPct =
    waveStops.length > 0 ? Math.round((deliveredCount / waveStops.length) * 100) : 0;

  async function handleStartWaveDispatch() {
    const toDispatch = waveStops.filter((s) => s.fulfillmentStatus === "packed");
    if (toDispatch.length === 0 || !icePacksChecked[zone]) return;

    setDispatching(true);
    setFeedback(null);

    try {
      if (!configured || !user) {
        setStops((prev) =>
          prev.map((s) =>
            s.zone === zone && s.fulfillmentStatus === "packed"
              ? {
                  ...s,
                  fulfillmentStatus: "out_for_delivery",
                  riderId: "demo-rider",
                  dispatchedAt: new Date().toISOString(),
                }
              : s
          )
        );
        setFeedback(`Wave ${zone === "east" ? "1 (East)" : "2 (West)"} dispatched — ${toDispatch.length} stops out for delivery.`);
        return;
      }

      const { db } = getFirebaseServices();
      const batch = writeBatch(db);
      for (const stop of toDispatch) {
        batch.update(doc(db, COLLECTIONS.DELIVERY_STOPS, stop.orderId), {
          fulfillmentStatus: "out_for_delivery",
          riderId: user.uid,
          dispatchedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFeedback(`Dispatched ${toDispatch.length} stops for ${zone === "east" ? "Wave 1 (East)" : "Wave 2 (West)"}.`);
    } catch {
      setFeedback("Could not dispatch wave. Please check your signal and retry.");
    } finally {
      setDispatching(false);
    }
  }

  function triggerPodCapture(orderId: string) {
    capturingStopIdRef.current = orderId;
    setCapturingStopId(orderId);
    podInputRef.current?.click();
  }

  async function saveStopDelivered(targetOrderId: string, podUrl?: string) {
    const { db } = getFirebaseServices();
    const stopUpdate: Record<string, unknown> = {
      fulfillmentStatus: "delivered",
      deliveredAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (podUrl) {
      stopUpdate.podPhotoUrl = podUrl;
    }

    await updateDoc(doc(db, COLLECTIONS.DELIVERY_STOPS, targetOrderId), stopUpdate);

    // When owner/admin or manager completes drop-off, keep orders/{orderId} in sync too (best-effort)
    if (role === "admin" || role === "manager") {
      try {
        const orderUpdate: Record<string, unknown> = {
          fulfillmentStatus: "delivered",
          "delivery.deliveredAt": serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (podUrl) {
          orderUpdate["delivery.podPhotoUrl"] = podUrl;
        }
        await updateDoc(doc(db, COLLECTIONS.ORDERS, targetOrderId), orderUpdate);
      } catch {
        // Non-blocking: /track and Rider Portal read live status from delivery_stops
      }
    }
  }

  async function handleCompleteWithoutPhoto(orderId: string) {
    setCapturingStopId(orderId);
    setUploadingPod(true);
    setFeedback(null);

    try {
      if (!configured || !user) {
        setStops((prev) =>
          prev.map((s) =>
            s.orderId === orderId
              ? {
                  ...s,
                  fulfillmentStatus: "delivered",
                  riderId: "demo-rider",
                  deliveredAt: new Date().toISOString(),
                }
              : s
          )
        );
        setFeedback(`Drop-off confirmed for ${orderId}.`);
        return;
      }

      await saveStopDelivered(orderId);
      setFeedback(`Drop-off confirmed for ${orderId}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      setFeedback(`Could not confirm drop-off: ${msg}`);
    } finally {
      setUploadingPod(false);
      setCapturingStopId(null);
      capturingStopIdRef.current = null;
    }
  }

  async function handlePodFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const targetOrderId = capturingStopIdRef.current ?? capturingStopId;
    if (!file || !targetOrderId) return;

    setUploadingPod(true);
    setFeedback(null);

    try {
      const stop = stops.find((s) => s.orderId === targetOrderId);
      const dateStr = stop?.deliveryDate ?? activeDeliveryDate;

      if (!configured || !user) {
        let previewUrl: string | undefined;
        try {
          const compressedBlob = await compressPodImage(file, 1024, 0.72);
          previewUrl = URL.createObjectURL(compressedBlob);
        } catch {
          previewUrl = undefined;
        }
        setStops((prev) =>
          prev.map((s) =>
            s.orderId === targetOrderId
              ? {
                  ...s,
                  fulfillmentStatus: "delivered",
                  riderId: "demo-rider",
                  deliveredAt: new Date().toISOString(),
                  ...(previewUrl ? { podPhotoUrl: previewUrl } : {}),
                }
              : s
          )
        );
        setFeedback(`Drop-off complete for ${targetOrderId}.`);
        return;
      }

      let podUrl: string | undefined;
      let savedMode: "storage" | "inline" | "none" = "none";

      // 1. Try Firebase Storage first (with fast 5s timeout so Starter Tier without Storage falls back immediately)
      try {
        const compressedBlob = await compressPodImage(file, 1024, 0.72);
        const { storage } = getFirebaseServices();
        const storageRef = ref(storage, STORAGE_PATHS.deliveryPod(dateStr, targetOrderId));
        podUrl = await Promise.race<string>([
          uploadBytes(storageRef, compressedBlob, { contentType: "image/jpeg" }).then(() =>
            getDownloadURL(storageRef)
          ),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error("Storage upload timed out")), 5000)
          ),
        ]);
        savedMode = "storage";
      } catch {
        // 2. Starter Tier fallback: save compact compressed JPEG thumbnail directly in Firestore
        try {
          podUrl = await compressPodToDataUrl(file, 140000);
          savedMode = "inline";
        } catch {
          // 3. Final fallback: still complete the drop-off cleanly even if camera image couldn't be decoded
          podUrl = undefined;
          savedMode = "none";
        }
      }

      await saveStopDelivered(targetOrderId, podUrl);

      if (savedMode === "storage" || savedMode === "inline") {
        setFeedback(`Drop-off verified & POD photo saved for ${targetOrderId}.`);
      } else {
        setFeedback(`Drop-off confirmed for ${targetOrderId} (photo skipped).`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Please check mobile data and retry.";
      setFeedback(`Could not save drop-off: ${msg}`);
    } finally {
      setUploadingPod(false);
      setCapturingStopId(null);
      capturingStopIdRef.current = null;
    }
  }

  async function handleConfirmIssue() {
    if (!issueStop) return;
    setSavingIssue(true);
    setFeedback(null);

    try {
      if (!configured || !user) {
        setStops((prev) =>
          prev.map((s) =>
            s.orderId === issueStop.orderId
              ? {
                  ...s,
                  fulfillmentStatus: "issue",
                  riderId: "demo-rider",
                  issueReason,
                  issueNote: issueNote.trim(),
                }
              : s
          )
        );
        setFeedback(`Flagged ${issueStop.orderId} for Owner Dispatch Board.`);
      } else {
        const { db } = getFirebaseServices();
        await updateDoc(doc(db, COLLECTIONS.DELIVERY_STOPS, issueStop.orderId), {
          fulfillmentStatus: "issue",
          issueReason,
          issueNote: issueNote.trim(),
          updatedAt: serverTimestamp(),
        });
        setFeedback(`Reported issue for ${issueStop.orderId}. Owner notified.`);
      }
      setIssueStop(null);
      setIssueNote("");
    } catch {
      setFeedback("Could not report issue right now.");
    } finally {
      setSavingIssue(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-xl space-y-4 bg-white px-4 py-4 pb-16 text-[#0D110F]">
      {/* Hidden native camera input for POD capture */}
      <input
        ref={podInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePodFileSelected(e)}
        className="hidden"
      />

      {/* Top Bar */}
      <header className="space-y-3 border-b-2 border-[#0D110F]/10 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bike className="h-6 w-6 text-[#0F8A5F]" />
            <div>
              <h1 className="text-xl font-extrabold leading-tight">Rider Portal</h1>
              <p className="text-xs font-semibold text-[#525B56] tabular-nums">
                {settings.businessName} • {activeDeliveryDate}
              </p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex min-h-12 items-center gap-1 rounded-xl border-2 border-[#0D110F]/15 px-3 text-xs font-extrabold"
          >
            <ArrowLeft className="h-4 w-4" />
            Menu
          </Link>
        </div>

        {/* Sticky Wave Switcher */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setZone("east")}
            className={`min-h-14 rounded-xl border-2 px-3 py-2 text-left transition ${
              zone === "east"
                ? "border-[#0F8A5F] bg-[#0F8A5F] text-white"
                : "border-[#E7E2D9] bg-[#FAF8F5] text-[#0D110F]"
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold uppercase">Wave 1: East</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                  zone === "east" ? "bg-white/20 text-white" : "bg-[#E8F6F0] text-[#0F8A5F]"
                }`}
              >
                {eastCount}
              </span>
            </div>
            <span className="block text-xs font-bold opacity-90 tabular-nums">
              {settings.deliveryZones.east.window}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setZone("west")}
            className={`min-h-14 rounded-xl border-2 px-3 py-2 text-left transition ${
              zone === "west"
                ? "border-[#C24914] bg-[#C24914] text-white"
                : "border-[#E7E2D9] bg-[#FAF8F5] text-[#0D110F]"
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold uppercase">Wave 2: West</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                  zone === "west" ? "bg-white/20 text-white" : "bg-[#FCEEE8] text-[#C24914]"
                }`}
              >
                {westCount}
              </span>
            </div>
            <span className="block text-xs font-bold opacity-90 tabular-nums">
              {settings.deliveryZones.west.window}
            </span>
          </button>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5 rounded-xl bg-[#FAF8F5] p-3">
          <div className="flex items-center justify-between text-sm font-extrabold tabular-nums">
            <span>{zone === "east" ? "East Loop Progress" : "West Loop Progress"}</span>
            <span className={zone === "east" ? "text-[#0F8A5F]" : "text-[#C24914]"}>
              {deliveredCount} / {waveStops.length} Delivered ({progressPct}%)
            </span>
          </div>
          <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#E7E2D9]">
            <div
              className={`h-full transition-all duration-300 ${
                zone === "east" ? "bg-[#0F8A5F]" : "bg-[#C24914]"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {listenerError && (
        <div
          role="alert"
          className="rounded-xl border-2 border-[#991B1B] bg-[#FEF2F2] px-4 py-3 text-xs font-bold text-[#991B1B]"
        >
          {listenerError}
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="rounded-xl border-2 border-[#0F8A5F] bg-[#E8F6F0] px-4 py-3 text-sm font-bold text-[#0D110F]"
        >
          {feedback}
        </div>
      )}

      {/* 8:30 AM Hub Reload Card (between Wave 1 and Wave 2) */}
      {zone === "west" && !waveReloadConfirmed && (
        <section className="space-y-3 rounded-2xl border-2 border-[#C24914] bg-[#FCEEE8] p-4">
          <div className="flex items-start gap-2.5">
            <RefreshCw className="mt-0.5 h-6 w-6 shrink-0 text-[#C24914]" />
            <div>
              <h2 className="text-base font-extrabold text-[#0D110F]">
                8:30 AM Hub Reload Reminder
              </h2>
              <p className="mt-1 text-xs font-semibold leading-relaxed text-[#1F2421]">
                Return to the Home Hub before starting Wave 2 (West). Swap thermal bags/ice packs
                and verify your West Side pouch counts below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setWaveReloadConfirmed(true)}
            className="min-h-12 w-full rounded-xl bg-[#C24914] px-4 text-sm font-extrabold text-white"
          >
            Confirm Reload Complete
          </button>
        </section>
      )}

      {/* Pre-Departure Load-Out Checklist */}
      {packedCount > 0 && (
        <section className="space-y-3 rounded-2xl border-2 border-[#0D110F] bg-[#FAF8F5] p-4">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[#0F8A5F]" />
            <h2 className="text-base font-extrabold">Pre-Departure Load-Out Checklist</h2>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
            <div className="rounded-xl border border-[#E7E2D9] bg-white p-2.5">
              <p className="text-xl font-extrabold">{waveStops.length}</p>
              <p className="text-[11px] font-bold text-[#525B56]">Orders</p>
            </div>
            <div className="rounded-xl border border-[#0F8A5F]/20 bg-[#E8F6F0] p-2.5">
              <p className="text-xl font-extrabold text-[#0F8A5F]">{totalRtc}</p>
              <p className="text-[11px] font-bold text-[#0F8A5F]">RTC Pouches</p>
            </div>
            <div className="rounded-xl border border-[#C24914]/20 bg-[#FCEEE8] p-2.5">
              <p className="text-xl font-extrabold text-[#C24914]">{totalRte}</p>
              <p className="text-[11px] font-bold text-[#C24914]">RTE Pouches</p>
            </div>
          </div>

          {totalCodToCollect > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-[#C24914]/30 bg-[#FCEEE8] px-3.5 py-2 text-xs font-extrabold text-[#C24914] tabular-nums">
              <span>Total COD Cash to Collect (This Wave)</span>
              <span>₱{totalCodToCollect.toFixed(0)}</span>
            </div>
          )}

          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 border-[#E7E2D9] bg-white px-3.5 py-2.5 text-sm font-bold">
            <input
              type="checkbox"
              checked={icePacksChecked[zone]}
              onChange={(e) =>
                setIcePacksChecked((prev) => ({ ...prev, [zone]: e.target.checked }))
              }
              className="h-5 w-5 accent-[#0F8A5F]"
            />
            <Snowflake className="h-5 w-5 text-[#0F8A5F]" />
            Thermal bag ice packs &amp; pouch counts verified
          </label>

          <button
            type="button"
            disabled={!icePacksChecked[zone] || dispatching}
            onClick={() => void handleStartWaveDispatch()}
            className={`min-h-14 w-full rounded-xl px-4 text-base font-extrabold text-white transition disabled:opacity-45 ${
              zone === "east" ? "bg-[#0F8A5F]" : "bg-[#C24914]"
            }`}
          >
            {dispatching
              ? "Dispatching Wave…"
              : `Start Wave Dispatch (${packedCount} ${packedCount === 1 ? "Stop" : "Stops"})`}
          </button>
        </section>
      )}

      {/* Status Filter Pills */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { id: "pending", label: "Pending" },
            { id: "delivered", label: "Delivered" },
            { id: "issue", label: "Issues" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-12 rounded-xl border-2 text-xs font-extrabold transition ${
              filter === tab.id
                ? "border-[#0D110F] bg-[#0D110F] text-white"
                : "border-[#E7E2D9] bg-white text-[#525B56]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Subdivision-Grouped Stop Cards */}
      {groupedBySubdivision.length === 0 ? (
        <div className="space-y-3 rounded-2xl border-2 border-dashed border-[#E7E2D9] p-8 text-center">
          <p className="text-sm font-bold text-[#525B56]">
            No {filter} stops in {zone === "east" ? "Wave 1 (East)" : "Wave 2 (West)"}.
          </p>
          <p className="text-xs font-medium text-[#525B56]">
            Orders appear here once confirmed and tapped{" "}
            <strong className="text-[#0D110F]">Mark Packed (Send to Rider Portal)</strong> in the
            Owner Merchant Hub.
          </p>
          {(role === "admin" || role === "manager") && (
            <Link
              href="/admin"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0F8A5F] px-4 text-xs font-extrabold text-white"
            >
              Open Merchant Hub (/admin)
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedBySubdivision.map(([subdivision, groupStops]) => (
            <section key={subdivision} className="space-y-3">
              <div className="flex items-center gap-2 border-b-2 border-[#0D110F]/10 pb-1.5">
                <MapPin className="h-5 w-5 text-[#0F8A5F]" />
                <h3 className="text-sm font-extrabold uppercase tracking-wide">{subdivision}</h3>
                <span className="ml-auto rounded-full bg-[#FAF8F5] px-2.5 py-0.5 text-xs font-extrabold tabular-nums">
                  {groupStops.length}
                </span>
              </div>

              {groupStops.map((stop, idx) => {
                const maps = buildMapsNavigateUrl(
                  stop.houseAddress,
                  stop.subdivision,
                  settings.barangay,
                  stop.location
                );
                const smsHref = buildRiderSmsHref(stop.customerPhone, settings.businessName);
                const isDone = stop.fulfillmentStatus === "delivered";
                const isIssue = stop.fulfillmentStatus === "issue";

                return (
                  <article
                    key={stop.orderId}
                    className={`space-y-3 rounded-2xl border-2 bg-white p-4 ${
                      isIssue
                        ? "border-[#991B1B]"
                        : isDone
                          ? "border-[#0F8A5F]/40 bg-[#E8F6F0]/30"
                          : "border-[#0D110F]/15"
                    }`}
                  >
                    {/* Header: Stop # + Customer + Bold PAID Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold uppercase text-[#525B56] tabular-nums">
                          Stop #{stop.stopNumber ?? idx + 1} • {stop.orderId}
                        </p>
                        <h4 className="text-lg font-extrabold text-[#0D110F]">
                          {stop.customerName}
                        </h4>
                      </div>
                      {stop.paymentMethod === "cod" ? (
                        <span className="rounded-lg bg-[#C24914] px-2.5 py-1 text-xs font-extrabold text-white tabular-nums">
                          COD • Collect ₱{Number(stop.codAmountDue ?? 0).toFixed(0)}
                        </span>
                      ) : (
                        <span className="rounded-lg bg-[#0F8A5F] px-2.5 py-1 text-xs font-extrabold text-white">
                          PAID (QR Ph)
                        </span>
                      )}
                    </div>

                    {/* Address & Landmark */}
                    <div className="rounded-xl bg-[#FAF8F5] p-3 text-sm">
                      <p className="font-extrabold text-[#0D110F]">{stop.houseAddress}</p>
                      <p className="font-semibold text-[#525B56]">{stop.subdivision}</p>
                      {stop.landmarkNotes && (
                        <p className="mt-1 text-xs font-bold text-[#C24914]">
                          Note: {stop.landmarkNotes}
                        </p>
                      )}
                    </div>

                    {/* Exact Bag Contents Summary (ZERO PRICES) */}
                    <div className="space-y-1.5">
                      <p className="text-xs font-extrabold uppercase text-[#525B56] tabular-nums">
                        Bag Contents — {stop.totalPouches}{" "}
                        {stop.totalPouches === 1 ? "Pouch" : "Pouches"} Total
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {stop.itemsSummary.map((item, i) => (
                          <span
                            key={`${item.dishId}-${i}`}
                            className={`rounded-lg px-2.5 py-1 text-xs font-extrabold text-white tabular-nums ${
                              item.mode === "rtc" ? "bg-[#0F8A5F]" : "bg-[#C24914]"
                            }`}
                          >
                            {item.qty}× {item.mode.toUpperCase()} {item.dishName}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* 1-Tap Quick Actions Row */}
                    <div className="grid grid-cols-3 gap-2">
                      <a
                        role="button"
                        href={maps.googleMaps}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border-2 border-[#0D110F]/15 bg-[#FAF8F5] px-2 text-xs font-extrabold"
                      >
                        <Navigation className="h-4 w-4 text-[#0F8A5F]" />
                        Maps
                      </a>
                      <a
                        role="button"
                        href={`tel:${stop.customerPhone}`}
                        className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border-2 border-[#0D110F]/15 bg-[#FAF8F5] px-2 text-xs font-extrabold"
                      >
                        <Phone className="h-4 w-4 text-[#0F8A5F]" />
                        Call
                      </a>
                      <a
                        role="button"
                        href={smsHref}
                        className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border-2 border-[#0D110F]/15 bg-[#FAF8F5] px-2 text-xs font-extrabold"
                      >
                        <MessageSquare className="h-4 w-4 text-[#C24914]" />
                        SMS
                      </a>
                    </div>

                    {/* Gate Handoff & POD Actions */}
                    {isDone ? (
                      <div className="flex items-center justify-between rounded-xl bg-[#E8F6F0] px-3 py-2.5 text-sm font-extrabold text-[#0F8A5F]">
                        <span className="flex items-center gap-2">
                          <CheckCircle2 className="h-5 w-5" />
                          {stop.podPhotoUrl ? "Delivered with POD" : "Delivered (Confirmed)"}
                        </span>
                        {stop.podPhotoUrl && (
                          <img
                            src={stop.podPhotoUrl}
                            alt={`POD for ${stop.orderId}`}
                            className="h-10 w-10 rounded-lg border border-[#0F8A5F]/30 object-cover"
                          />
                        )}
                      </div>
                    ) : stop.fulfillmentStatus === "packed" ? (
                      <div className="rounded-xl border-2 border-[#0F8A5F]/30 bg-[#E8F6F0]/60 px-3 py-2.5 text-center text-xs font-extrabold text-[#0F8A5F]">
                        Packed at Hub — tap Start Wave Dispatch above before drop-off
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {isIssue && (
                          <div className="rounded-xl bg-[#FEE2E2] px-3 py-2 text-xs font-extrabold text-[#991B1B]">
                            Issue: {stop.issueReason} {stop.issueNote ? `— ${stop.issueNote}` : ""}
                          </div>
                        )}
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            disabled={uploadingPod && capturingStopId === stop.orderId}
                            onClick={() => triggerPodCapture(stop.orderId)}
                            className="col-span-2 inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-3 text-sm font-extrabold text-white disabled:opacity-50"
                          >
                            <Camera className="h-5 w-5" />
                            {uploadingPod && capturingStopId === stop.orderId
                              ? "Saving Drop-Off…"
                              : "Complete Drop-Off"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setIssueStop(stop)}
                            className="inline-flex min-h-14 items-center justify-center gap-1 rounded-xl border-2 border-[#991B1B] bg-white px-2 text-xs font-extrabold text-[#991B1B]"
                          >
                            <AlertTriangle className="h-4 w-4" />
                            Issue
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={uploadingPod && capturingStopId === stop.orderId}
                          onClick={() => void handleCompleteWithoutPhoto(stop.orderId)}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#0F8A5F]/30 bg-[#E8F6F0]/60 px-3 text-xs font-extrabold text-[#0F8A5F] transition active:scale-[0.99] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm Delivered Without Photo
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {/* Issue Reporting Modal */}
      {issueStop && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report delivery issue"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#991B1B]">
                Report Issue — {issueStop.orderId}
              </h3>
              <button
                type="button"
                aria-label="Close issue modal"
                onClick={() => setIssueStop(null)}
                className="rounded-lg p-1 text-[#525B56]"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-2">
              {ISSUE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setIssueReason(opt.value)}
                  className={`min-h-12 w-full rounded-xl border-2 px-4 text-left text-sm font-bold ${
                    issueReason === opt.value
                      ? "border-[#991B1B] bg-[#FEE2E2] text-[#991B1B]"
                      : "border-[#E7E2D9] bg-[#FAF8F5] text-[#0D110F]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              maxLength={300}
              value={issueNote}
              onChange={(e) => setIssueNote(e.target.value)}
              placeholder="Optional note (e.g. tried calling twice)"
              className="min-h-12 w-full rounded-xl border-2 border-[#E7E2D9] px-3.5 text-sm outline-none focus:border-[#991B1B]"
            />

            <button
              type="button"
              disabled={savingIssue}
              onClick={() => void handleConfirmIssue()}
              className="min-h-14 w-full rounded-xl bg-[#991B1B] text-base font-extrabold text-white disabled:opacity-50"
            >
              {savingIssue ? "Flagging…" : "Flag Order for Owner"}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
