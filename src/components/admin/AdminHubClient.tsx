"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  CheckCircle2,
  ChefHat,
  FileSpreadsheet,
  PackageCheck,
  ReceiptText,
  Settings,
  ShoppingBasket,
  Store,
  XCircle,
} from "lucide-react";
import {
  collection,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { useAuth } from "@/components/auth/AuthProvider";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { isBootstrappedOwnerEmail } from "@/lib/admin-emails";
import { DEMO_ADMIN_ORDERS, DEMO_DELIVERY_STOPS } from "@/lib/demo-ops";
import { getFirebaseServices, isFirebaseConfigured } from "@/lib/firebase/client";
import { COLLECTIONS, DOC_IDS } from "@/lib/firebase/collections";
import { computeDualModeCosting, formatPhp } from "@/lib/pricing";
import {
  ALL_HUB_TABS,
  ALL_USER_ROLES,
  canAccessRiderPortal,
  CUSTOMIZABLE_HUB_TABS,
  getDefaultOperationalTabsForRole,
  hasCustomHubTabs,
  HUB_TAB_META,
  isHubRole,
  resolveAllowedHubTabs,
  ROLE_METADATA,
  STAFF_ROLES,
} from "@/lib/rbac";
import {
  buildPeriodReportSummary,
  formatQuarterKeyLabel,
  generateArchiveJson,
  generateOrdersLedgerCsv,
  getPhtQuarterContext,
  triggerFileDownload,
} from "@/lib/reports";
import {
  buildSeedCatalogWithCosting,
  SEED_DA_BENCHMARKS,
  SEED_INGREDIENTS,
} from "@/lib/seed-data";
import type {
  DaBenchmarksLatest,
  DeliveryStop,
  DishModeStatus,
  HubTab,
  Ingredient,
  MenuCosting,
  MenuItem,
  OperationalHubTab,
  Order,
  QuarterlyRolloverMeta,
  StaffRole,
  UserProfile,
  UserRole,
} from "@/types";
import { AdminReportsPanel } from "./AdminReportsPanel";
import {
  QuarterlyCleanSlateModal,
  type CleanSlateProposal,
} from "./QuarterlyCleanSlateModal";

type AdminTab = HubTab;

const DEFAULT_QUARTERLY_META: QuarterlyRolloverMeta = {
  enabled: true,
  lastCompletedQuarter: "",
  lastDismissedQuarter: "",
  lastDeletedOrdersCount: 0,
  lastDeletedStopsCount: 0,
  updatedAt: "",
};

const SEED_COSTINGS_INIT = buildSeedCatalogWithCosting().menuCostings.map((c) => ({
  ...c,
  updatedAt: new Date().toISOString(),
}));

const SEED_INGREDIENTS_INIT: Ingredient[] = SEED_INGREDIENTS.map((i) => ({
  ...i,
  updatedAt: new Date().toISOString(),
}));

const SEED_BENCHMARKS_INIT: DaBenchmarksLatest = {
  ...SEED_DA_BENCHMARKS,
  updatedAt: new Date().toISOString(),
};

export function AdminHubClient() {
  const { settings: liveSettings, menuItems: liveMenu } = useStorefrontData();
  const { user, role, allowedHubTabs, loading: authLoading } = useAuth();
  const configured = isFirebaseConfigured();

  const effectiveTabs = useMemo<HubTab[]>(
    () => (configured ? allowedHubTabs : [...ALL_HUB_TABS]),
    [configured, allowedHubTabs]
  );

  const isFullAdmin = !configured || role === "admin";
  const canOcr = effectiveTabs.includes("ocr");
  const canPalengke = effectiveTabs.includes("palengke");
  const canPrep = effectiveTabs.includes("prep");
  const canCosting = effectiveTabs.includes("costing");
  const canReports = effectiveTabs.includes("reports");
  const canSettings = isFullAdmin && effectiveTabs.includes("settings");
  const canSeePrices = canOcr || canCosting || canReports;
  const canEditCosts = canCosting;
  const canRunCleanSlate = isFullAdmin;
  const canViewRiderPortal = !configured || canAccessRiderPortal(role);

  const [tab, setTab] = useState<AdminTab>("ocr");
  const [orders, setOrders] = useState<Order[]>(configured ? [] : DEMO_ADMIN_ORDERS);
  const [stops, setStops] = useState<DeliveryStop[]>(configured ? [] : DEMO_DELIVERY_STOPS);
  const [ingredients, setIngredients] = useState<Ingredient[]>(
    configured ? [] : SEED_INGREDIENTS_INIT
  );
  const [costings, setCostings] = useState<MenuCosting[]>(
    configured ? [] : SEED_COSTINGS_INIT
  );
  const [benchmarks, setBenchmarks] = useState<DaBenchmarksLatest>(SEED_BENCHMARKS_INIT);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(liveMenu);
  const [staff, setStaff] = useState<UserProfile[]>(
    configured
      ? []
      : [
          {
            uid: "demo-owner",
            name: "Silangan Hub Owner",
            phone: "+639171000001",
            email: "colarchrslie@gmail.com",
            role: "admin",
            active: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            uid: "demo-kitchen",
            name: "Ate Rosa (Kitchen Prep)",
            phone: "+639171000003",
            email: "kitchen@silanganfresh.local",
            role: "kitchen",
            active: true,
            allowedHubTabs: ["palengke", "prep"],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            uid: "demo-rider",
            name: "Kuya Marco (Silangan Rider)",
            phone: "+639171000002",
            email: "rider1@silanganfresh.local",
            role: "rider",
            active: true,
            assignedZones: ["east", "west"],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]
  );

  // Palengke bought toggles + inline price overrides
  const [boughtIds, setBoughtIds] = useState<Record<string, boolean>>({});
  const [businessNameDraft, setBusinessNameDraft] = useState(liveSettings.businessName);
  const [cutoffDraft, setCutoffDraft] = useState(liveSettings.cutoffTimePht);
  const [toast, setToast] = useState<string | null>(null);

  // Break-Even & Profit Lever Simulator state (Dual Costing tab)
  const [simDailyPouches, setSimDailyPouches] = useState<number>(30);
  const [simRiderFuelCost, setSimRiderFuelCost] = useState<number>(400);
  const [simIcePrepCost, setSimIcePrepCost] = useState<number>(180);
  const [simAddOnAttachPct, setSimAddOnAttachPct] = useState<number>(35);
  const [simAvgAddOnProfit, setSimAvgAddOnProfit] = useState<number>(18);

  // Quarterly Auto-Export & Clean-Slate approval popup state
  const [quarterlyMeta, setQuarterlyMeta] = useState<QuarterlyRolloverMeta>(DEFAULT_QUARTERLY_META);
  const [ordersLoaded, setOrdersLoaded] = useState<boolean>(!configured);
  const [stopsLoaded, setStopsLoaded] = useState<boolean>(!configured);
  const [quarterlyMetaLoaded, setQuarterlyMetaLoaded] = useState<boolean>(!configured);
  const [cleanSlateProposal, setCleanSlateProposal] = useState<CleanSlateProposal | null>(null);
  const [cleanSlateProcessing, setCleanSlateProcessing] = useState<boolean>(false);
  const [cleanSlateError, setCleanSlateError] = useState<string | null>(null);
  const autoPromptCheckedRef = useRef<boolean>(false);

  // Staff invite & role management state
  const [inviteEmailDraft, setInviteEmailDraft] = useState<string>("");
  const [inviteRoleDraft, setInviteRoleDraft] = useState<StaffRole>("kitchen");
  const [inviteTabsDraft, setInviteTabsDraft] = useState<OperationalHubTab[]>(
    getDefaultOperationalTabsForRole("kitchen")
  );
  const [savingInvite, setSavingInvite] = useState<boolean>(false);

  // Keep active tab pinned to an allowed tab for the user's role/permissions
  useEffect(() => {
    if (effectiveTabs.length > 0 && !effectiveTabs.includes(tab)) {
      setTab(effectiveTabs[0]);
    }
  }, [effectiveTabs, tab]);

  useEffect(() => {
    setMenuItems(liveMenu);
  }, [liveMenu]);

  useEffect(() => {
    setBusinessNameDraft(liveSettings.businessName);
    setCutoffDraft(liveSettings.cutoffTimePht);
  }, [liveSettings.businessName, liveSettings.cutoffTimePht]);

  useEffect(() => {
    if (!configured || authLoading) return;
    if (!user || !isHubRole(role) || effectiveTabs.length === 0) {
      setOrders([]);
      setStops([]);
      setStaff([]);
      setIngredients([]);
      setCostings([]);
      setOrdersLoaded(false);
      setStopsLoaded(false);
      setQuarterlyMetaLoaded(false);
      return;
    }

    const { db } = getFirebaseServices();
    const onErr = (label: string) => (err: Error) => {
      console.error(`[AdminHub] ${label} listener error:`, err.message);
    };
    const unsubs: Array<() => void> = [];

    if (canOcr || canPalengke || canPrep || canReports) {
      unsubs.push(
        onSnapshot(
          collection(db, COLLECTIONS.ORDERS),
          (snap) => {
            setOrders(snap.docs.map((d) => d.data() as Order));
            setOrdersLoaded(true);
          },
          (err) => {
            onErr("orders")(err);
            setOrdersLoaded(true);
          }
        )
      );
    } else {
      setOrders([]);
      setOrdersLoaded(true);
    }

    if (canPrep || canReports) {
      unsubs.push(
        onSnapshot(
          collection(db, COLLECTIONS.DELIVERY_STOPS),
          (snap) => {
            setStops(snap.docs.map((d) => d.data() as DeliveryStop));
            setStopsLoaded(true);
          },
          (err) => {
            onErr("delivery_stops")(err);
            setStopsLoaded(true);
          }
        )
      );
    } else {
      setStops([]);
      setStopsLoaded(true);
    }

    if (canCosting) {
      unsubs.push(
        onSnapshot(
          collection(db, COLLECTIONS.INGREDIENTS),
          (snap) => {
            if (!snap.empty) {
              setIngredients(snap.docs.map((d) => d.data() as Ingredient));
            }
          },
          onErr("ingredients")
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, COLLECTIONS.DA_BENCHMARKS, DOC_IDS.DA_BENCHMARKS_LATEST),
          (snap) => {
            if (snap.exists()) setBenchmarks(snap.data() as DaBenchmarksLatest);
          },
          onErr("da_benchmarks")
        )
      );
    } else {
      setIngredients([]);
    }

    if (canCosting || canReports) {
      unsubs.push(
        onSnapshot(
          collection(db, COLLECTIONS.MENU_COSTING),
          (snap) => {
            if (!snap.empty) {
              setCostings(snap.docs.map((d) => d.data() as MenuCosting));
            }
          },
          onErr("menu_costing")
        )
      );
    } else {
      setCostings([]);
    }

    if (canRunCleanSlate) {
      unsubs.push(
        onSnapshot(
          doc(db, COLLECTIONS.SYSTEM_META, DOC_IDS.QUARTERLY_ROLLOVER),
          (snap) => {
            if (snap.exists()) {
              const d = snap.data() as Partial<QuarterlyRolloverMeta>;
              setQuarterlyMeta({
                enabled: typeof d.enabled === "boolean" ? d.enabled : true,
                lastCompletedQuarter: String(d.lastCompletedQuarter ?? ""),
                lastDismissedQuarter: String(d.lastDismissedQuarter ?? ""),
                lastDeletedOrdersCount: Number(d.lastDeletedOrdersCount ?? 0),
                lastDeletedStopsCount: Number(d.lastDeletedStopsCount ?? 0),
                lastExportedAt: d.lastExportedAt,
                updatedAt: d.updatedAt ?? "",
              });
            } else {
              setQuarterlyMeta(DEFAULT_QUARTERLY_META);
            }
            setQuarterlyMetaLoaded(true);
          },
          (err) => {
            onErr("quarterly_rollover")(err);
            setQuarterlyMetaLoaded(true);
          }
        )
      );
    } else {
      setQuarterlyMetaLoaded(true);
    }

    if (canSettings) {
      unsubs.push(
        onSnapshot(
          collection(db, COLLECTIONS.USERS),
          (snap) => {
            setStaff(snap.docs.map((d) => d.data() as UserProfile));
          },
          onErr("users")
        )
      );
    } else {
      setStaff([]);
    }

    return () => unsubs.forEach((u) => u());
  }, [
    configured,
    authLoading,
    user,
    role,
    effectiveTabs.length,
    canOcr,
    canPalengke,
    canPrep,
    canCosting,
    canReports,
    canRunCleanSlate,
    canSettings,
  ]);

  // Automatic Quarterly Rollover Popup Check (Full Admin / Owner only)
  useEffect(() => {
    if (!canRunCleanSlate) return;
    if (autoPromptCheckedRef.current) return;
    if (!ordersLoaded || !stopsLoaded || !quarterlyMetaLoaded) return;
    if (!quarterlyMeta.enabled) return;

    const { current, previous } = getPhtQuarterContext(new Date());
    if (
      quarterlyMeta.lastCompletedQuarter === previous.key ||
      quarterlyMeta.lastDismissedQuarter === previous.key
    ) {
      autoPromptCheckedRef.current = true;
      return;
    }

    const pastOrders = orders.filter((o) => (o.deliveryDate || "") < current.startDate);
    const pastStops = stops.filter((s) => (s.deliveryDate || "") < current.startDate);

    if (pastOrders.length === 0 && pastStops.length === 0) {
      autoPromptCheckedRef.current = true;
      return;
    }

    autoPromptCheckedRef.current = true;
    const pastRevenue = pastOrders.reduce(
      (sum, o) => sum + (o.fulfillmentStatus === "cancelled" ? 0 : Number(o.subtotal ?? 0)),
      0
    );

    setCleanSlateError(null);
    setCleanSlateProposal({
      isAutomaticPrompt: true,
      quarterKey: previous.key,
      title: `Quarterly Clean Slate Ready (${previous.label})`,
      subtitle: `New quarter ${current.label} has started. Approve to auto-export ${previous.label} & earlier reports and clear those records for a fresh start.`,
      orderCount: pastOrders.length,
      stopCount: pastStops.length,
      grossRevenue: pastRevenue,
      orderIds: pastOrders.map((o) => o.id),
      stopIds: pastStops.map((s) => s.orderId),
    });
  }, [canRunCleanSlate, orders, stops, ordersLoaded, stopsLoaded, quarterlyMeta, quarterlyMetaLoaded]);

  function notify(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  }

  function exportProposalBundle(proposal: CleanSlateProposal) {
    const orderIdSet = new Set(proposal.orderIds);
    const stopIdSet = new Set(proposal.stopIds);
    const targetOrders = orders.filter((o) => orderIdSet.has(o.id));
    const targetStops = stops.filter((s) => stopIdSet.has(s.orderId));
    const { todayYmd } = getPhtQuarterContext(new Date());
    const periodLabel =
      proposal.quarterKey === "MANUAL_CLEAN_SLATE"
        ? "Clean Slate Export"
        : formatQuarterKeyLabel(proposal.quarterKey);
    const slug =
      proposal.quarterKey === "MANUAL_CLEAN_SLATE"
        ? "clean-slate"
        : proposal.quarterKey.toLowerCase();

    const summary = buildPeriodReportSummary(targetOrders, targetStops, costings, periodLabel);
    const csv = generateOrdersLedgerCsv(targetOrders, targetStops);
    const archiveJson = generateArchiveJson({
      businessName: businessNameDraft.trim() || liveSettings.businessName,
      periodKey: proposal.quarterKey,
      periodLabel,
      summary,
      orders: targetOrders,
      stops: targetStops,
      menuItems,
    });

    // Trigger CSV immediately inside the click gesture, then JSON backup shortly after
    triggerFileDownload(
      csv,
      `silangan-fresh-orders-${slug}-${todayYmd}.csv`,
      "text/csv;charset=utf-8;"
    );
    window.setTimeout(() => {
      triggerFileDownload(
        archiveJson,
        `silangan-fresh-archive-${slug}-${todayYmd}.json`,
        "application/json;charset=utf-8;"
      );
    }, 350);
  }

  async function handleToggleQuarterlyAutoPrompt(nextEnabled: boolean) {
    const prev = quarterlyMeta;
    setQuarterlyMeta((cur) => ({ ...cur, enabled: nextEnabled }));
    if (configured && user) {
      try {
        const { db } = getFirebaseServices();
        await setDoc(doc(db, COLLECTIONS.SYSTEM_META, DOC_IDS.QUARTERLY_ROLLOVER), {
          enabled: nextEnabled,
          lastCompletedQuarter: prev.lastCompletedQuarter,
          lastDismissedQuarter: prev.lastDismissedQuarter,
          lastDeletedOrdersCount: prev.lastDeletedOrdersCount,
          lastDeletedStopsCount: prev.lastDeletedStopsCount,
          ...(prev.lastExportedAt && typeof prev.lastExportedAt !== "string"
            ? { lastExportedAt: prev.lastExportedAt }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setQuarterlyMeta(prev);
        notify(`Could not update quarterly setting: ${err instanceof Error ? err.message : "error"}`);
        return;
      }
    }
    notify(
      nextEnabled
        ? "Quarterly auto-export approval popup enabled."
        : "Quarterly auto-export approval popup paused."
    );
  }

  async function handleApproveCleanSlate(options: { resetMenuSlots: boolean }) {
    if (!cleanSlateProposal) return;
    const proposal = cleanSlateProposal;

    setCleanSlateProcessing(true);
    setCleanSlateError(null);

    try {
      // 1. ALWAYS auto-export CSV + JSON backup first before deleting any records
      exportProposalBundle(proposal);

      if (!configured || !user) {
        const orderIdSet = new Set(proposal.orderIds);
        const stopIdSet = new Set(proposal.stopIds);
        setOrders((prev) => prev.filter((o) => !orderIdSet.has(o.id)));
        setStops((prev) => prev.filter((s) => !stopIdSet.has(s.orderId)));
        setQuarterlyMeta((prev) => ({
          ...prev,
          lastCompletedQuarter:
            proposal.quarterKey === "MANUAL_CLEAN_SLATE"
              ? prev.lastCompletedQuarter
              : proposal.quarterKey,
          lastDeletedOrdersCount: proposal.orderCount,
          lastDeletedStopsCount: proposal.stopCount,
          lastExportedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }));
        setCleanSlateProposal(null);
        notify(
          `Auto-exported report & cleared ${proposal.orderCount} orders for a clean slate.`
        );
        return;
      }

      // 2. Delete ONLY the exact exported IDs via verified admin server endpoint
      const idToken = await user.getIdToken(true);
      const res = await fetch("/api/admin/quarterly-reset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          approved: true,
          exportedConfirmed: true,
          quarterKey: proposal.quarterKey,
          orderIds: proposal.orderIds,
          stopIds: proposal.stopIds,
          resetMenuSlots: options.resetMenuSlots,
          enabled: quarterlyMeta.enabled,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        deletedOrdersCount?: number;
        deletedStopsCount?: number;
      };

      if (!res.ok) {
        throw new Error(payload.error || "Could not complete clean-slate delete.");
      }

      setCleanSlateProposal(null);
      notify(
        `Report exported & clean slate complete (${payload.deletedOrdersCount ?? proposal.orderCount} orders, ${payload.deletedStopsCount ?? proposal.stopCount} stops cleared).`
      );
    } catch (err) {
      setCleanSlateError(
        err instanceof Error
          ? err.message
          : "Clean-slate failed. Your exported report is still saved on your device."
      );
    } finally {
      setCleanSlateProcessing(false);
    }
  }

  function handleExportOnlyFromModal() {
    if (!cleanSlateProposal) return;
    exportProposalBundle(cleanSlateProposal);
    setCleanSlateProposal(null);
    notify("Exported CSV + JSON backup. No records were deleted.");
  }

  function handleInviteRoleChange(nextRole: StaffRole) {
    setInviteRoleDraft(nextRole);
    setInviteTabsDraft(getDefaultOperationalTabsForRole(nextRole));
  }

  function handleToggleInviteTab(tabId: OperationalHubTab) {
    setInviteTabsDraft((prev) => {
      const exists = prev.includes(tabId);
      if (exists) {
        if (prev.length <= 1) {
          notify("Keep at least 1 Merchant Hub tab selected for this role.");
          return prev;
        }
        return prev.filter((t) => t !== tabId);
      }
      return CUSTOMIZABLE_HUB_TABS.filter((t) => t === tabId || prev.includes(t));
    });
  }

  async function handleInviteStaff() {
    const email = inviteEmailDraft.trim().toLowerCase();
    if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
      notify("Please enter a valid Google email address.");
      return;
    }

    const isCustomizableHubRole = isHubRole(inviteRoleDraft) && inviteRoleDraft !== "admin";
    const resolvedInviteTabs = isCustomizableHubRole
      ? inviteTabsDraft.length > 0
        ? inviteTabsDraft
        : getDefaultOperationalTabsForRole(inviteRoleDraft)
      : undefined;

    setSavingInvite(true);
    try {
      if (configured && user) {
        const { db } = getFirebaseServices();
        // If user already signed in previously, promote their /users/{uid} doc immediately too
        const existingMember = staff.find(
          (m) => (m.email ?? "").trim().toLowerCase() === email
        );
        if (existingMember && !isBootstrappedOwnerEmail(existingMember.email)) {
          await updateDoc(doc(db, COLLECTIONS.USERS, existingMember.uid), {
            role: inviteRoleDraft,
            active: true,
            allowedHubTabs: resolvedInviteTabs ?? deleteField(),
            updatedAt: serverTimestamp(),
          });
        }
        await setDoc(doc(db, COLLECTIONS.STAFF_INVITES, email), {
          email,
          role: inviteRoleDraft,
          ...(resolvedInviteTabs ? { allowedHubTabs: resolvedInviteTabs } : {}),
          active: true,
          claimed: Boolean(existingMember),
          ...(existingMember ? { claimedUid: existingMember.uid } : {}),
          invitedBy: user.email ?? user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        setStaff((prev) => {
          const exists = prev.some((m) => (m.email ?? "").toLowerCase() === email);
          if (exists) {
            return prev.map((m) =>
              (m.email ?? "").toLowerCase() === email
                ? {
                    ...m,
                    role: inviteRoleDraft,
                    active: true,
                    allowedHubTabs: resolvedInviteTabs,
                  }
                : m
            );
          }
          return [
            ...prev,
            {
              uid: `demo-${Date.now()}`,
              name: email.split("@")[0] || "Staff Member",
              phone: "",
              email,
              role: inviteRoleDraft,
              active: true,
              ...(resolvedInviteTabs ? { allowedHubTabs: resolvedInviteTabs } : {}),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ];
        });
      }
      setInviteEmailDraft("");
      const roleLabel = ROLE_METADATA[inviteRoleDraft].label;
      const portalHint = inviteRoleDraft === "rider" ? "/delivery" : "/admin";
      notify(
        `Granted ${roleLabel} access to ${email}. They can sign in with Google at ${portalHint}.`
      );
    } catch (err) {
      notify(`Could not invite staff: ${err instanceof Error ? err.message : "error"}`);
    } finally {
      setSavingInvite(false);
    }
  }

  async function handleUpdateStaffAccess(
    member: UserProfile,
    nextRole: UserRole,
    nextActive: boolean
  ) {
    if (isBootstrappedOwnerEmail(member.email)) return;
    const prevStaff = staff;
    const roleChanged = nextRole !== member.role;
    const nextAllowedTabs = roleChanged
      ? isHubRole(nextRole) && nextRole !== "admin"
        ? getDefaultOperationalTabsForRole(nextRole)
        : undefined
      : isHubRole(nextRole) && nextRole !== "admin"
        ? member.allowedHubTabs
        : undefined;

    setStaff((prev) =>
      prev.map((m) =>
        m.uid === member.uid
          ? {
              ...m,
              role: nextRole,
              active: nextActive,
              allowedHubTabs: nextAllowedTabs,
            }
          : m
      )
    );
    if (configured && user) {
      try {
        const { db } = getFirebaseServices();
        const payload: Record<string, unknown> = {
          role: nextRole,
          active: nextActive,
          updatedAt: serverTimestamp(),
        };
        if (roleChanged) {
          payload.allowedHubTabs = nextAllowedTabs ?? deleteField();
        }
        await updateDoc(doc(db, COLLECTIONS.USERS, member.uid), payload);
      } catch (err) {
        setStaff(prevStaff);
        notify(`Could not update staff role: ${err instanceof Error ? err.message : "error"}`);
        return;
      }
    }
    notify(
      `Updated ${member.email ?? member.name}: ${ROLE_METADATA[nextRole].label} (${nextActive ? "Active" : "Revoked"}).`
    );
  }

  async function handleToggleMemberHubTab(member: UserProfile, tabId: OperationalHubTab) {
    if (isBootstrappedOwnerEmail(member.email)) return;
    if (!isHubRole(member.role) || member.role === "admin") return;

    const currentTabs = resolveAllowedHubTabs(member.role, member.allowedHubTabs).filter(
      (t): t is OperationalHubTab => t !== "settings"
    );
    const hasTab = currentTabs.includes(tabId);
    if (hasTab && currentTabs.length <= 1) {
      notify("Keep at least 1 hub tab enabled, or revoke/change the member's role.");
      return;
    }

    const nextTabs = hasTab
      ? currentTabs.filter((t) => t !== tabId)
      : CUSTOMIZABLE_HUB_TABS.filter((t) => t === tabId || currentTabs.includes(t));

    const prevStaff = staff;
    setStaff((prev) =>
      prev.map((m) => (m.uid === member.uid ? { ...m, allowedHubTabs: nextTabs } : m))
    );

    if (configured && user) {
      try {
        const { db } = getFirebaseServices();
        await updateDoc(doc(db, COLLECTIONS.USERS, member.uid), {
          allowedHubTabs: nextTabs,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setStaff(prevStaff);
        notify(`Could not update tab access: ${err instanceof Error ? err.message : "error"}`);
        return;
      }
    }
    notify(`Updated hub tabs for ${member.email ?? member.name}.`);
  }

  async function handleDismissCleanSlate(skipQuarter: boolean) {
    const proposal = cleanSlateProposal;
    setCleanSlateProposal(null);
    setCleanSlateError(null);

    if (
      skipQuarter &&
      proposal &&
      proposal.quarterKey !== "MANUAL_CLEAN_SLATE" &&
      configured &&
      user
    ) {
      try {
        const { db } = getFirebaseServices();
        await setDoc(doc(db, COLLECTIONS.SYSTEM_META, DOC_IDS.QUARTERLY_ROLLOVER), {
          enabled: quarterlyMeta.enabled,
          lastCompletedQuarter: quarterlyMeta.lastCompletedQuarter,
          lastDismissedQuarter: proposal.quarterKey,
          lastDeletedOrdersCount: quarterlyMeta.lastDeletedOrdersCount,
          lastDeletedStopsCount: quarterlyMeta.lastDeletedStopsCount,
          ...(quarterlyMeta.lastExportedAt && typeof quarterlyMeta.lastExportedAt !== "string"
            ? { lastExportedAt: quarterlyMeta.lastExportedAt }
            : {}),
          updatedAt: serverTimestamp(),
        });
        notify(`Skipped quarterly clean-slate prompt for ${formatQuarterKeyLabel(proposal.quarterKey)}.`);
      } catch {
        // Non-blocking
      }
    }
  }

  const ingredientMap = useMemo(() => {
    const map: Record<string, Ingredient> = {};
    for (const ing of ingredients) map[ing.id] = ing;
    return map;
  }, [ingredients]);

  const dishMap = useMemo(() => {
    const map: Record<string, MenuItem> = {};
    for (const dish of menuItems) map[dish.id] = dish;
    return map;
  }, [menuItems]);

  // 1. OCR Verification Queue Actions
  async function handleApproveOrder(order: Order) {
    if (!configured || !user) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                fulfillmentStatus: "paid_verified",
                payment: { ...o.payment, ocrStatus: "approved" },
              }
            : o
        )
      );
      notify(`Approved ${order.id} → moved to 3:00 AM Palengke List.`);
      return;
    }

    try {
      const { db } = getFirebaseServices();
      await updateDoc(doc(db, COLLECTIONS.ORDERS, order.id), {
        fulfillmentStatus: "paid_verified",
        "payment.ocrStatus": "approved",
        "payment.verifiedBy": user.uid,
        "payment.verifiedAt": serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify(`Approved ${order.id}.`);
    } catch (err) {
      notify(`Failed to approve ${order.id}: ${err instanceof Error ? err.message : "error"}`);
    }
  }

  async function handleRejectOrder(order: Order) {
    if (!configured || !user) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                fulfillmentStatus: "cancelled",
                payment: {
                  ...o.payment,
                  ocrStatus: "rejected",
                  rejectionReason: "Receipt mismatch",
                },
              }
            : o
        )
      );
      notify(`Rejected ${order.id} & released reserved piece/pack slots.`);
      return;
    }

    try {
      const { db } = getFirebaseServices();
      const batch = writeBatch(db);
      batch.update(doc(db, COLLECTIONS.ORDERS, order.id), {
        fulfillmentStatus: "cancelled",
        "payment.ocrStatus": "rejected",
        "payment.rejectionReason": "Manual triage rejection",
        updatedAt: serverTimestamp(),
      });
      // Release reserved slots back to menu_items
      for (const item of order.items) {
        const dish = dishMap[item.dishId];
        if (!dish) continue;
        if (item.mode === "rtc") {
          batch.update(doc(db, COLLECTIONS.MENU_ITEMS, item.dishId), {
            "modes.rtc.remainingPieceSlots": Math.min(
              dish.modes.rtc.dailyPieceCap,
              dish.modes.rtc.remainingPieceSlots + item.qty
            ),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(doc(db, COLLECTIONS.MENU_ITEMS, item.dishId), {
            "modes.rte.remainingPackSlots": Math.min(
              dish.modes.rte.dailyPackCap,
              dish.modes.rte.remainingPackSlots + item.qty
            ),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      notify(`Rejected ${order.id} & released slots.`);
    } catch (err) {
      notify(`Failed to reject ${order.id}: ${err instanceof Error ? err.message : "error"}`);
    }
  }

  // 2. Smart Palengke Shopping List (aggregates paid_verified RTC orders minus exclusions)
  const palengkeList = useMemo(() => {
    const totals = new Map<
      string,
      { ingredientId: string; name: string; unit: string; totalQty: number; unitCost: number }
    >();
    const verifiedOrders = orders.filter((o) => o.fulfillmentStatus === "paid_verified");

    for (const order of verifiedOrders) {
      for (const item of order.items) {
        if (item.mode !== "rtc") continue;
        const dish = dishMap[item.dishId];
        if (!dish) continue;
        const excluded = new Set(item.excludedIngredientIds);
        for (const line of dish.ingredients) {
          if (excluded.has(line.ingredientId)) continue;
          const ing = ingredientMap[line.ingredientId];
          const existing = totals.get(line.ingredientId);
          const qtyAdd = line.qtyPerUnit * item.qty;
          if (existing) {
            existing.totalQty = Math.round((existing.totalQty + qtyAdd) * 1000) / 1000;
          } else {
            totals.set(line.ingredientId, {
              ingredientId: line.ingredientId,
              name: ing?.name ?? line.label,
              unit: line.unit,
              totalQty: Math.round(qtyAdd * 1000) / 1000,
              unitCost: ing?.merchantCostPerUnit ?? 0,
            });
          }
        }
      }
    }
    return [...totals.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [orders, dishMap, ingredientMap]);

  // 3. Mark Packed (Ready for Rider) -> creates rider-safe delivery_stops/{orderId}
  async function handleMarkPacked(order: Order) {
    let totalRtcPouches = 0;
    let totalRtePouches = 0;
    const itemsSummary = order.items.map((item) => {
      if (item.mode === "rtc") totalRtcPouches += item.qty;
      else totalRtePouches += item.qty;
      return {
        dishId: item.dishId,
        dishName: item.dishName,
        mode: item.mode,
        qty: item.qty,
        addOnLabels: item.addOnLabels,
      };
    });

    const isCod = order.payment.method === "cod";
    const stopDoc: DeliveryStop = {
      orderId: order.id,
      deliveryDate: order.deliveryDate,
      zone: order.zone,
      deliveryWindow: order.deliveryWindow,
      customerName: order.customer.name,
      customerPhone: order.customer.phone,
      houseAddress: order.customer.houseAddress,
      subdivision: order.customer.subdivision,
      landmarkNotes: order.customer.landmarkNotes,
      ...(order.customer.location ? { location: order.customer.location } : {}),
      paymentVerified: !isCod,
      paymentMethod: order.payment.method,
      ...(isCod ? { codAmountDue: order.subtotal } : {}),
      itemsSummary,
      totalRtcPouches,
      totalRtePouches,
      totalPouches: totalRtcPouches + totalRtePouches,
      fulfillmentStatus: "packed",
      riderId: "",
      updatedAt: new Date().toISOString(),
    };

    if (!configured || !user) {
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, fulfillmentStatus: "packed" } : o))
      );
      setStops((prev) => {
        const exists = prev.some((s) => s.orderId === order.id);
        return exists ? prev.map((s) => (s.orderId === order.id ? stopDoc : s)) : [stopDoc, ...prev];
      });
      notify(`Marked ${order.id} Packed → now visible in Rider Portal.`);
      return;
    }

    try {
      const { db } = getFirebaseServices();
      const batch = writeBatch(db);
      batch.update(doc(db, COLLECTIONS.ORDERS, order.id), {
        fulfillmentStatus: "packed",
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, COLLECTIONS.DELIVERY_STOPS, order.id), {
        ...stopDoc,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      notify(`Marked ${order.id} Packed & sent to Rider Portal.`);
    } catch (err) {
      notify(`Failed to mark ${order.id} packed: ${err instanceof Error ? err.message : "error"}`);
    }
  }

  // 4. Inline Palengke Cost Update (recalculates Dual-Margin preview immediately)
  async function handleUpdateIngredientCost(ingredientId: string, nextCost: number) {
    if (Number.isNaN(nextCost) || nextCost < 0) return;

    const prevIngredients = ingredients;
    setIngredients((prev) =>
      prev.map((i) => (i.id === ingredientId ? { ...i, merchantCostPerUnit: nextCost } : i))
    );

    if (configured && user) {
      try {
        const { db } = getFirebaseServices();
        await updateDoc(doc(db, COLLECTIONS.INGREDIENTS, ingredientId), {
          merchantCostPerUnit: nextCost,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setIngredients(prevIngredients);
        notify(`Failed to update cost: ${err instanceof Error ? err.message : "error"}`);
        return;
      }
    }
    notify(`Updated cost for ${ingredientId} to ${formatPhp(nextCost)}.`);
  }

  // 5. Menu mode toggle & Store settings save
  async function handleToggleDishModeStatus(
    dishId: string,
    mode: "rtc" | "rte",
    nextStatus: DishModeStatus
  ) {
    const prevMenu = menuItems;
    setMenuItems((prev) =>
      prev.map((d) =>
        d.id === dishId
          ? {
              ...d,
              modes: {
                ...d.modes,
                [mode]: { ...d.modes[mode], status: nextStatus },
              },
            }
          : d
      )
    );
    if (configured && user) {
      try {
        const { db } = getFirebaseServices();
        await updateDoc(doc(db, COLLECTIONS.MENU_ITEMS, dishId), {
          [`modes.${mode}.status`]: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setMenuItems(prevMenu);
        notify(`Failed to update status: ${err instanceof Error ? err.message : "error"}`);
        return;
      }
    }
    notify(`Set ${dishId} (${mode.toUpperCase()}) to ${nextStatus}.`);
  }

  async function handleSaveStoreSettings() {
    if (configured && user) {
      try {
        const { db } = getFirebaseServices();
        await setDoc(doc(db, COLLECTIONS.SETTINGS, DOC_IDS.STORE_SETTINGS), {
          ...liveSettings,
          businessName: businessNameDraft.trim() || liveSettings.businessName,
          cutoffTimePht: cutoffDraft.trim() || liveSettings.cutoffTimePht,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        notify(`Failed to save settings: ${err instanceof Error ? err.message : "error"}`);
        return;
      }
    }
    notify("Store settings saved.");
  }

  // Live recalculated dual margins + pantry-exclusion margin floors
  const liveDualMargins = useMemo(() => {
    return menuItems.map((dish) => {
      const existing = costings.find((c) => c.dishId === dish.id);
      const calc = computeDualModeCosting({
        dishIngredients: dish.ingredients,
        ingredientMap,
        rtcPricePerUnit: dish.modes.rtc.pricePerUnit,
        rtePricePerPack: dish.modes.rte.pricePerPack,
        rtcPackagingId: existing?.rtc.packagingIngredientId ?? "pouch_rtc_medium",
        rtePackagingId: existing?.rte.packagingIngredientId ?? "pouch_rte_boilable",
        labelIngredientId: existing?.rtc.labelIngredientId ?? "thermal_label",
        cookingOverheadCost: existing?.rte.cookingOverheadCost ?? 16,
        yieldShrinkageFactor: existing?.rte.yieldShrinkageFactor ?? 1.15,
      });

      let maxDeduction = 0;
      let actualSavedCost = 0;
      for (const line of dish.ingredients) {
        if (!line.removable) continue;
        maxDeduction += line.deductionPrice;
        const ing = ingredientMap[line.ingredientId];
        if (!ing) continue;
        const factor =
          line.unit === "g" && ing.unit === "kg"
            ? 0.001
            : line.unit === "kg" && ing.unit === "g"
              ? 1000
              : 1;
        actualSavedCost += line.qtyPerUnit * factor * ing.merchantCostPerUnit;
      }

      const floorPrice = Math.max(0, dish.modes.rtc.pricePerUnit - maxDeduction);
      const floorCost = Math.max(0, calc.rtc.computedCost - actualSavedCost);
      const floorMarginPct =
        floorPrice > 0 ? Math.round(((floorPrice - floorCost) / floorPrice) * 1000) / 10 : 0;
      const baseProfit = Math.round((dish.modes.rtc.pricePerUnit - calc.rtc.computedCost) * 100) / 100;
      const floorProfit = Math.round((floorPrice - floorCost) * 100) / 100;
      const deductionBuffer = Math.round((actualSavedCost - maxDeduction) * 100) / 100;

      return {
        dish,
        ...calc,
        maxDeduction: Math.round(maxDeduction * 100) / 100,
        actualSavedCost: Math.round(actualSavedCost * 100) / 100,
        deductionBuffer,
        floorPrice: Math.round(floorPrice * 100) / 100,
        floorMarginPct,
        baseProfit,
        floorProfit,
      };
    });
  }, [menuItems, costings, ingredientMap]);

  const profitSim = useMemo(() => {
    const avgBaseProfit =
      liveDualMargins.length > 0
        ? liveDualMargins.reduce((s, x) => s + x.baseProfit, 0) / liveDualMargins.length
        : 0;
    const addOnLiftPerPouch = (simAddOnAttachPct / 100) * simAvgAddOnProfit;
    const contributionPerPouch = avgBaseProfit + addOnLiftPerPouch;
    const fixedDaily = simRiderFuelCost + simIcePrepCost;
    const dailyGrossProfit = contributionPerPouch * simDailyPouches;
    const dailyNetProfit = dailyGrossProfit - fixedDaily;
    const breakEvenPouches =
      contributionPerPouch > 0 ? Math.ceil(fixedDaily / contributionPerPouch) : 0;

    return {
      avgBaseProfit: Math.round(avgBaseProfit * 100) / 100,
      contributionPerPouch: Math.round(contributionPerPouch * 100) / 100,
      fixedDaily,
      dailyGrossProfit: Math.round(dailyGrossProfit),
      dailyNetProfit: Math.round(dailyNetProfit),
      monthlyNetProfit: Math.round(dailyNetProfit * 26),
      breakEvenPouches,
    };
  }, [liveDualMargins, simDailyPouches, simRiderFuelCost, simIcePrepCost, simAddOnAttachPct, simAvgAddOnProfit]);

  const rteBatchTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) {
      if (o.fulfillmentStatus !== "paid_verified" && o.fulfillmentStatus !== "packed") continue;
      for (const item of o.items) {
        if (item.mode === "rte") {
          map.set(item.dishName, (map.get(item.dishName) ?? 0) + item.qty);
        }
      }
    }
    return [...map.entries()];
  }, [orders]);

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-5 px-4 py-5 pb-16">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FCEEE8] text-[#C24914]">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold text-[#1F2421]">
                {isFullAdmin ? "Owner Merchant Hub" : "Merchant Hub"}
              </h1>
              {configured && (
                <span className="rounded-full bg-[#FCEEE8] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#C24914]">
                  {ROLE_METADATA[role].badge}
                </span>
              )}
            </div>
            <p className="text-xs font-medium text-[#525B56]">
              {businessNameDraft} • 3:00 AM–9:30 AM Operations
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {canViewRiderPortal && (
            <Link
              href="/delivery"
              className="inline-flex min-h-10 items-center rounded-xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-3 text-xs font-bold text-[#0F8A5F]"
            >
              Rider View
            </Link>
          )}
          <Link
            href="/"
            className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[#E7E2D9] px-3 text-xs font-bold text-[#1F2421]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Storefront
          </Link>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className="rounded-xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-4 py-2.5 text-xs font-bold text-[#0F8A5F]"
        >
          {toast}
        </div>
      )}

      {/* Role-Filtered Operational Tabs */}
      <nav className="flex gap-1.5 overflow-x-auto rounded-2xl border border-[#E7E2D9] bg-white p-1.5 shadow-xs">
        {(
          [
            { id: "ocr", label: "OCR Queue", icon: ReceiptText },
            { id: "palengke", label: "3AM Palengke", icon: ShoppingBasket },
            { id: "prep", label: "Prep & Rider", icon: ChefHat },
            { id: "costing", label: "Dual Costing", icon: Calculator },
            { id: "reports", label: "Reports", icon: FileSpreadsheet },
            { id: "settings", label: "Menu & Staff", icon: Settings },
          ] as const
        )
          .filter((item) => effectiveTabs.includes(item.id))
          .map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? "bg-[#C24914] text-white"
                    : "text-[#525B56] hover:bg-[#FAF8F5] hover:text-[#1F2421]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
      </nav>

      {/* Tab 1: OCR Verification Queue */}
      {tab === "ocr" && canOcr && (
        <section className="space-y-4">
          {orders.map((order) => {
            const isCod = order.payment.method === "cod";
            const isManual = !isCod && order.payment.ocrStatus === "manual_review";
            const isApproved =
              order.fulfillmentStatus === "paid_verified" ||
              order.fulfillmentStatus === "packed" ||
              order.payment.ocrStatus === "auto_approved" ||
              order.payment.ocrStatus === "approved";

            return (
              <article
                key={order.id}
                className={`grid gap-4 rounded-2xl border bg-white p-4 shadow-xs md:grid-cols-3 ${
                  isManual ? "border-[#C24914]" : "border-[#E7E2D9]"
                }`}
              >
                <div className="flex flex-col items-center justify-center rounded-xl bg-[#FAF8F5] p-3">
                  {isCod ? (
                    <div className="flex flex-col items-center justify-center gap-1.5 py-6 text-center">
                      <span className="rounded-full bg-[#FCEEE8] px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-[#C24914]">
                        Cash on Delivery (COD)
                      </span>
                      <p className="text-lg font-extrabold text-[#1F2421] tabular-nums">
                        Collect {formatPhp(order.subtotal)}
                      </p>
                      <p className="text-[11px] font-medium text-[#525B56]">
                        Rider collects cash at customer gate
                      </p>
                    </div>
                  ) : (
                    <img
                      src={order.payment.receiptUrl || "/images/qrph-placeholder.svg"}
                      alt={`Receipt for ${order.id}`}
                      className="max-h-48 rounded-lg border border-[#E7E2D9] object-contain"
                    />
                  )}
                </div>
                <div className="space-y-2 md:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#525B56] tabular-nums">
                        {order.id} • {order.customer.name} ({order.zone.toUpperCase()})
                      </p>
                      <h2 className="text-lg font-extrabold text-[#1F2421] tabular-nums">
                        {isCod ? "COD Due" : "Expected"} {formatPhp(order.subtotal)}
                      </h2>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        isCod && !isApproved
                          ? "bg-[#FCEEE8] text-[#C24914]"
                          : isManual
                            ? "bg-[#FCEEE8] text-[#C24914]"
                            : isApproved
                              ? "bg-[#E8F6F0] text-[#0F8A5F]"
                              : "bg-[#FAF8F5] text-[#525B56]"
                      }`}
                    >
                      {isCod
                        ? isApproved
                          ? "COD • Confirmed"
                          : "COD • Awaiting Confirmation"
                        : isManual
                          ? "Tier 2 • Manual Triage"
                          : isApproved
                            ? "Tier 1 • Verified"
                            : order.payment.ocrStatus}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#FAF8F5] p-3 text-xs tabular-nums">
                    {isCod ? (
                      <p>
                        <strong>Payment:</strong> Cash on Delivery (COD) &nbsp;|&nbsp;{" "}
                        <strong>Phone:</strong> {order.customer.phone} &nbsp;|&nbsp;{" "}
                        <strong>Area:</strong> {order.customer.subdivision}
                      </p>
                    ) : (
                      <p>
                        <strong>Ref #:</strong> {order.payment.refNumber ?? "—"} &nbsp;|&nbsp;{" "}
                        <strong>Extracted:</strong>{" "}
                        {order.payment.extractedAmount != null
                          ? formatPhp(order.payment.extractedAmount)
                          : "—"}{" "}
                        &nbsp;|&nbsp; <strong>Confidence:</strong>{" "}
                        {order.payment.ocrConfidence != null
                          ? `${Math.round(order.payment.ocrConfidence * 100)}%`
                          : "—"}
                      </p>
                    )}
                    {!isCod &&
                      (order.payment.ocrProvider ||
                        order.payment.ocrReason ||
                        order.payment.extractedRecipient) && (
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#525B56]">
                          {order.payment.ocrProvider && (
                            <span className="rounded border border-[#E7E2D9] bg-white px-1.5 py-0.5 text-[#1F2421]">
                              Engine:{" "}
                              {order.payment.ocrProvider === "gemini_flash_lite"
                                ? "Gemini Flash-Lite"
                                : order.payment.ocrProvider === "tesseract"
                                  ? "Tesseract.js (Free)"
                                  : "Manual"}
                            </span>
                          )}
                          {order.payment.extractedRecipient && (
                            <span>To: {order.payment.extractedRecipient}</span>
                          )}
                          {order.payment.ocrReason && (
                            <span className="text-[#C24914]">({order.payment.ocrReason})</span>
                          )}
                        </p>
                      )}
                    <p className="mt-1 text-[#525B56]">
                      {order.items.map((i) => `${i.qty}× ${i.mode.toUpperCase()} ${i.dishName}`).join(" • ")}
                    </p>
                  </div>

                  {order.fulfillmentStatus === "pending_payment" && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleApproveOrder(order)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F8A5F] px-4 text-xs font-bold text-white"
                      >
                        <Check className="h-4 w-4" />
                        {isCod ? "Confirm COD Order" : "Approve Payment"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectOrder(order)}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#991B1B] px-4 text-xs font-bold text-[#991B1B]"
                      >
                        <XCircle className="h-4 w-4" />
                        Reject &amp; Release Slots
                      </button>
                    </div>
                  )}

                  {order.fulfillmentStatus === "paid_verified" && canPrep && (
                    <div className="flex pt-1">
                      <button
                        type="button"
                        onClick={() => void handleMarkPacked(order)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#C24914] px-4 text-xs font-bold text-white"
                      >
                        <PackageCheck className="h-4 w-4" />
                        Mark Packed (Send to Rider Portal)
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Tab 2: 3:00 AM Smart Palengke Shopping List */}
      {tab === "palengke" && canPalengke && (
        <section className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-[#1F2421]">
              3:00 AM Smart Palengke Shopping List
            </h2>
            <p className="text-xs text-[#525B56]">
              Aggregates all verified RTC orders and automatically subtracts every customer&apos;s
              unchecked pantry exclusions.
            </p>
          </div>
          {palengkeList.length === 0 ? (
            <p className="rounded-xl bg-[#FAF8F5] p-6 text-center text-sm text-[#525B56]">
              No verified RTC orders waiting for the palengke run.
            </p>
          ) : (
            <ul className="divide-y divide-[#E7E2D9]">
              {palengkeList.map((row) => {
                const bought = Boolean(boughtIds[row.ingredientId]);
                return (
                  <li
                    key={row.ingredientId}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <label className="flex cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        checked={bought}
                        onChange={(e) =>
                          setBoughtIds((p) => ({ ...p, [row.ingredientId]: e.target.checked }))
                        }
                        className="h-5 w-5 accent-[#0F8A5F]"
                      />
                      <div>
                        <p
                          className={`text-sm font-bold ${
                            bought ? "text-[#525B56] line-through" : "text-[#1F2421]"
                          }`}
                        >
                          {row.name}
                        </p>
                        <p className="text-xs font-semibold text-[#0F8A5F] tabular-nums">
                          Buy: {row.totalQty} {row.unit}
                        </p>
                      </div>
                    </label>
                    {canEditCosts && (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-[#525B56]">Actual ₱/{row.unit}:</span>
                        <input
                          type="number"
                          step="0.5"
                          defaultValue={row.unitCost}
                          onBlur={(e) =>
                            void handleUpdateIngredientCost(
                              row.ingredientId,
                              Number(e.target.value)
                            )
                          }
                          className="w-20 rounded-lg border border-[#E7E2D9] bg-[#FAF8F5] px-2 py-1 text-right font-bold tabular-nums"
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Tab 3: Split Prep & Packing Station + Live Rider Monitor */}
      {tab === "prep" && canPrep && (
        <div className="space-y-4">
          {/* RTE Batch Cook Queue */}
          <section className="rounded-2xl border border-[#C24914]/25 bg-[#FCEEE8]/40 p-4">
            <h2 className="text-sm font-extrabold uppercase text-[#C24914]">
              RTE Batch Cook Queue (Day-Before Afternoon)
            </h2>
            {rteBatchTotals.length === 0 ? (
              <p className="mt-1 text-xs text-[#525B56]">No active RTE packs in queue.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {rteBatchTotals.map(([name, qty]) => (
                  <span
                    key={name}
                    className="rounded-lg bg-[#C24914] px-3 py-1.5 text-xs font-bold text-white tabular-nums"
                  >
                    {qty}× {name} (Boil-in-Bag)
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* RTC Fresh Prep Packing Cards */}
          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-[#1F2421]">
              RTC Fresh Prep &amp; Packing Queue (4:30 AM–6:30 AM)
            </h2>
            {orders
              .filter((o) => o.fulfillmentStatus === "paid_verified" || o.fulfillmentStatus === "packed")
              .map((order) => (
                <article
                  key={order.id}
                  className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#525B56] tabular-nums">
                        {order.id} • {order.zone === "east" ? "Wave 1 (East)" : "Wave 2 (West)"} •{" "}
                        {order.customer.subdivision}
                      </p>
                      <h3 className="flex flex-wrap items-center gap-2 text-base font-extrabold text-[#1F2421]">
                        <span>{order.customer.name}</span>
                        {order.payment.method === "cod" && (
                          <span className="rounded-full bg-[#FCEEE8] px-2 py-0.5 text-[11px] font-extrabold text-[#C24914] tabular-nums">
                            {canSeePrices ? `COD • ${formatPhp(order.subtotal)}` : "COD"}
                          </span>
                        )}
                      </h3>
                    </div>
                    {order.fulfillmentStatus === "packed" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F6F0] px-3 py-1 text-xs font-bold text-[#0F8A5F]">
                        <CheckCircle2 className="h-4 w-4" />
                        Ready for Rider
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleMarkPacked(order)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0F8A5F] px-4 text-xs font-bold text-white"
                      >
                        <PackageCheck className="h-4 w-4" />
                        Mark Packed (Ready for Rider)
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="rounded-xl bg-[#FAF8F5] p-2.5 text-xs">
                        <p className="font-bold text-[#1F2421]">
                          {item.qty}× [{item.mode.toUpperCase()}] {item.dishName}
                        </p>
                        {item.excludedLabels.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {item.excludedLabels.map((lbl) => (
                              <span
                                key={lbl}
                                className="rounded bg-[#991B1B] px-2 py-0.5 text-[10px] font-extrabold uppercase text-white"
                              >
                                NO {lbl}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
          </section>

          {/* Live Rider Monitor */}
          <section className="space-y-2 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <h2 className="text-base font-extrabold text-[#1F2421]">Live Rider Monitor</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {stops.map((stop) => (
                <div
                  key={stop.orderId}
                  className={`flex items-center justify-between rounded-xl border p-3 text-xs ${
                    stop.fulfillmentStatus === "issue"
                      ? "border-[#991B1B] bg-[#FEE2E2]"
                      : "border-[#E7E2D9] bg-[#FAF8F5]"
                  }`}
                >
                  <div>
                    <p className="font-bold text-[#1F2421]">
                      {stop.orderId} • {stop.customerName}
                    </p>
                    <p className="text-[#525B56]">
                      {stop.zone.toUpperCase()} • {stop.fulfillmentStatus}
                    </p>
                  </div>
                  {stop.fulfillmentStatus === "issue" && (
                    <AlertTriangle className="h-4 w-4 text-[#991B1B]" />
                  )}
                  {stop.podPhotoUrl && (
                    <img
                      src={stop.podPhotoUrl}
                      alt="POD"
                      className="h-9 w-9 rounded object-cover"
                    />
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Tab 4: Dual-Margin Costing Calculator & DA Benchmarks */}
      {tab === "costing" && canCosting && (
        <div className="space-y-4">
          {/* Interactive Daily Profit & Break-Even Simulator */}
          <section className="space-y-4 rounded-2xl border border-[#0F8A5F]/30 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#1F2421]">
                  Daily Profit &amp; Break-Even Simulator
                </h2>
                <p className="text-xs text-[#525B56]">
                  Test daily pouch volume, delivery fuel/rider costs, and add-on attach rate
                  (using live avg RTC profit of{" "}
                  <strong className="text-[#0F8A5F] tabular-nums">
                    {formatPhp(profitSim.avgBaseProfit)}/pouch
                  </strong>
                  ).
                </p>
              </div>
              <span className="rounded-full bg-[#E8F6F0] px-3 py-1 text-xs font-extrabold text-[#0F8A5F] tabular-nums">
                Break-Even: {profitSim.breakEvenPouches} pouches/day
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs font-semibold text-[#525B56]">
                <span>Daily Pouches Sold: <strong className="text-[#1F2421] tabular-nums">{simDailyPouches}</strong></span>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={1}
                  value={simDailyPouches}
                  onChange={(e) => setSimDailyPouches(Number(e.target.value))}
                  className="w-full accent-[#0F8A5F]"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#525B56]">
                <span>Rider + Fuel / Day (₱)</span>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={simRiderFuelCost}
                  onChange={(e) => setSimRiderFuelCost(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-[#E7E2D9] bg-[#FAF8F5] px-2.5 py-1.5 font-bold text-[#1F2421] tabular-nums"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#525B56]">
                <span>Ice + Utilities / Day (₱)</span>
                <input
                  type="number"
                  min={0}
                  step={20}
                  value={simIcePrepCost}
                  onChange={(e) => setSimIcePrepCost(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-[#E7E2D9] bg-[#FAF8F5] px-2.5 py-1.5 font-bold text-[#1F2421] tabular-nums"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#525B56]">
                <span>Add-on Attach: <strong className="text-[#C24914] tabular-nums">{simAddOnAttachPct}%</strong> (+₱{simAvgAddOnProfit})</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={simAddOnAttachPct}
                  onChange={(e) => setSimAddOnAttachPct(Number(e.target.value))}
                  className="w-full accent-[#C24914]"
                />
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={simAvgAddOnProfit}
                  onChange={(e) => setSimAvgAddOnProfit(Number(e.target.value) || 0)}
                  aria-label="Average add-on profit in PHP"
                  className="mt-1 w-full rounded-lg border border-[#E7E2D9] bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-bold text-[#1F2421] tabular-nums"
                />
              </label>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <p className="text-[11px] font-semibold text-[#525B56]">Est. Daily Gross Profit</p>
                <p className="mt-0.5 text-lg font-extrabold text-[#1F2421] tabular-nums">
                  {formatPhp(profitSim.dailyGrossProfit)}
                </p>
              </div>
              <div
                className={`rounded-xl p-3 ${
                  profitSim.dailyNetProfit >= 0 ? "bg-[#E8F6F0]" : "bg-[#FEE2E2]"
                }`}
              >
                <p className="text-[11px] font-semibold text-[#525B56]">Est. Daily Net Profit</p>
                <p
                  className={`mt-0.5 text-lg font-extrabold tabular-nums ${
                    profitSim.dailyNetProfit >= 0 ? "text-[#0F8A5F]" : "text-[#991B1B]"
                  }`}
                >
                  {formatPhp(profitSim.dailyNetProfit)}
                </p>
              </div>
              <div className="rounded-xl bg-[#FCEEE8] p-3">
                <p className="text-[11px] font-semibold text-[#525B56]">
                  Est. Monthly Net (26 days)
                </p>
                <p className="mt-0.5 text-lg font-extrabold text-[#C24914] tabular-nums">
                  {formatPhp(profitSim.monthlyNetProfit)}
                </p>
              </div>
            </div>
          </section>

          <section className="overflow-x-auto rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <h2 className="mb-3 text-base font-extrabold text-[#1F2421]">
              Dual-Margin Costing Calculator (RTC vs RTE)
            </h2>
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#E7E2D9] text-[#525B56]">
                <tr>
                  <th className="py-2 pr-3">Dish</th>
                  <th className="py-2 pr-3">RTC Price / COGS</th>
                  <th className="py-2 pr-3">RTC Margin</th>
                  <th className="py-2 pr-3">RTE Price / COGS</th>
                  <th className="py-2">RTE Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E2D9]">
                {liveDualMargins.map(({ dish, rtc, rte, baseProfit }) => (
                  <tr key={dish.id}>
                    <td className="py-2.5 pr-3 font-bold text-[#1F2421]">{dish.name}</td>
                    <td className="py-2.5 pr-3">
                      {formatPhp(dish.modes.rtc.pricePerUnit)} / {formatPhp(rtc.computedCost)}
                    </td>
                    <td
                      className={`py-2.5 pr-3 font-extrabold ${
                        rtc.computedMarginPct < 24 ? "text-[#C24914]" : "text-[#0F8A5F]"
                      }`}
                    >
                      {rtc.computedMarginPct}% ({formatPhp(baseProfit)})
                    </td>
                    <td className="py-2.5 pr-3">
                      {formatPhp(dish.modes.rte.pricePerPack)} / {formatPhp(rte.computedCost)}
                    </td>
                    <td
                      className={`py-2.5 font-extrabold ${
                        rte.computedMarginPct < 22 ? "text-[#991B1B]" : "text-[#C24914]"
                      }`}
                    >
                      {rte.computedMarginPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Pantry-Exclusion Margin Floor Check */}
          <section className="overflow-x-auto rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <h2 className="mb-1 text-base font-extrabold text-[#1F2421]">
              RTC Pantry-Exclusion Margin Floor Check
            </h2>
            <p className="mb-3 text-xs text-[#525B56]">
              Shows what happens when a customer unchecks <strong>every</strong> optional pantry
              item. A positive buffer means you keep more profit per pouch.
            </p>
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#E7E2D9] text-[#525B56]">
                <tr>
                  <th className="py-2 pr-3">Dish</th>
                  <th className="py-2 pr-3">Max Deduct</th>
                  <th className="py-2 pr-3">Actual Saved</th>
                  <th className="py-2 pr-3">Buffer</th>
                  <th className="py-2 pr-3">Floor Price</th>
                  <th className="py-2">Floor Margin / Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E2D9]">
                {liveDualMargins.map((row) => {
                  const negative = row.deductionBuffer < 0;
                  return (
                    <tr key={row.dish.id} className={negative ? "bg-[#FEE2E2]/50" : ""}>
                      <td className="py-2 pr-3 font-bold text-[#1F2421]">{row.dish.name}</td>
                      <td className="py-2 pr-3">-{formatPhp(row.maxDeduction)}</td>
                      <td className="py-2 pr-3">{formatPhp(row.actualSavedCost)}</td>
                      <td
                        className={`py-2 pr-3 font-extrabold ${
                          negative ? "text-[#991B1B]" : "text-[#0F8A5F]"
                        }`}
                      >
                        {row.deductionBuffer >= 0 ? "+" : ""}
                        {formatPhp(row.deductionBuffer)}
                      </td>
                      <td className="py-2 pr-3 font-semibold">{formatPhp(row.floorPrice)}</td>
                      <td className="py-2 font-extrabold text-[#0F8A5F]">
                        {row.floorMarginPct}% ({formatPhp(row.floorProfit)})
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="overflow-x-auto rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <h2 className="mb-3 text-base font-extrabold text-[#1F2421]">
              Palengke &amp; Packaging Costs vs DA NCR Benchmark
            </h2>
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#E7E2D9] text-[#525B56]">
                <tr>
                  <th className="py-2 pr-3">Ingredient / Packaging</th>
                  <th className="py-2 pr-3">Unit</th>
                  <th className="py-2 pr-3">Actual Cost</th>
                  <th className="py-2">DA NCR Benchmark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E2D9]">
                {ingredients.map((ing) => {
                  const da = ing.daBenchmarkSlug
                    ? benchmarks.commodities[ing.daBenchmarkSlug]
                    : null;
                  const diffPct =
                    da && ing.merchantCostPerUnit > 0
                      ? ((da.prevailingPricePerKg - ing.merchantCostPerUnit) /
                          ing.merchantCostPerUnit) *
                        100
                      : 0;
                  const severeSpike = diffPct > 10;
                  const mildSpike = diffPct > 0 && diffPct <= 10;
                  return (
                    <tr
                      key={ing.id}
                      className={
                        severeSpike
                          ? "bg-[#FEE2E2]/55"
                          : mildSpike
                            ? "bg-[#FEF3C7]/45"
                            : ""
                      }
                    >
                      <td className="py-2 pr-3 font-semibold text-[#1F2421]">{ing.name}</td>
                      <td className="py-2 pr-3 text-[#525B56]">{ing.unit}</td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          step="0.5"
                          defaultValue={ing.merchantCostPerUnit}
                          onBlur={(e) =>
                            void handleUpdateIngredientCost(ing.id, Number(e.target.value))
                          }
                          className="w-20 rounded border border-[#E7E2D9] bg-white px-2 py-1 text-right font-bold"
                        />
                      </td>
                      <td className="py-2 font-semibold">
                        {da ? (
                          <span
                            className={
                              severeSpike
                                ? "text-[#991B1B]"
                                : mildSpike
                                  ? "text-[#C24914]"
                                  : "text-[#0F8A5F]"
                            }
                          >
                            {formatPhp(da.prevailingPricePerKg)}/kg{" "}
                            {severeSpike
                              ? `▲ +${diffPct.toFixed(0)}%`
                              : mildSpike
                                ? `▲ +${diffPct.toFixed(0)}%`
                                : "✓"}
                          </span>
                        ) : (
                          <span className="text-[#525B56]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* Tab 5: Menu, Zones & Staff Settings (Admin / Owner only) */}
      {tab === "settings" && canSettings && (
        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <h2 className="text-base font-extrabold text-[#1F2421]">Store Identity &amp; Cutoff</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={businessNameDraft}
                onChange={(e) => setBusinessNameDraft(e.target.value)}
                className="rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-semibold"
              />
              <input
                type="text"
                value={cutoffDraft}
                onChange={(e) => setCutoffDraft(e.target.value)}
                placeholder="19:30"
                className="rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-semibold tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveStoreSettings()}
              className="min-h-11 rounded-xl bg-[#0F8A5F] px-5 text-xs font-bold text-white"
            >
              Save Store Settings
            </button>
          </section>

          <section className="space-y-2 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <h2 className="text-base font-extrabold text-[#1F2421]">Dual-Mode Dish Status</h2>
            {menuItems.map((dish) => (
              <div
                key={dish.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF8F5] p-3 text-xs"
              >
                <span className="font-bold text-[#1F2421]">{dish.name}</span>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label={`${dish.name} RTC status`}
                    value={dish.modes.rtc.status}
                    onChange={(e) =>
                      void handleToggleDishModeStatus(
                        dish.id,
                        "rtc",
                        e.target.value as DishModeStatus
                      )
                    }
                    className="rounded-lg border border-[#0F8A5F]/40 bg-white px-2 py-1 font-bold text-[#0F8A5F]"
                  >
                    <option value="active">RTC: Active</option>
                    <option value="coming_soon">RTC: Coming Soon</option>
                    <option value="sold_out">RTC: Sold Out</option>
                  </select>
                  <select
                    aria-label={`${dish.name} RTE status`}
                    value={dish.modes.rte.status}
                    onChange={(e) =>
                      void handleToggleDishModeStatus(
                        dish.id,
                        "rte",
                        e.target.value as DishModeStatus
                      )
                    }
                    className="rounded-lg border border-[#C24914]/40 bg-white px-2 py-1 font-bold text-[#C24914]"
                  >
                    <option value="active">RTE: Active</option>
                    <option value="coming_soon">RTE: Coming Soon</option>
                    <option value="sold_out">RTE: Sold Out</option>
                  </select>
                </div>
              </div>
            ))}
          </section>

          <section className="space-y-4 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <div>
              <h2 className="text-base font-extrabold text-[#1F2421]">
                Staff Roles &amp; Hub Access Permissions
              </h2>
              <p className="mt-0.5 text-xs text-[#525B56]">
                Assign a preset role (Admin, Manager, Cashier, Kitchen, or Rider) and optionally
                customize individual Merchant Hub tabs per staff member.
              </p>
            </div>

            {/* Invite Staff Form */}
            <div className="space-y-3 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3">
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={inviteEmailDraft}
                  onChange={(e) => setInviteEmailDraft(e.target.value)}
                  placeholder="teammate@gmail.com"
                  className="min-h-11 min-w-[200px] flex-1 rounded-xl border border-[#E7E2D9] bg-white px-3 text-xs font-semibold text-[#1F2421]"
                />
                <select
                  aria-label="Invite role"
                  value={inviteRoleDraft}
                  onChange={(e) => handleInviteRoleChange(e.target.value as StaffRole)}
                  className="min-h-11 rounded-xl border border-[#E7E2D9] bg-white px-3 text-xs font-bold text-[#1F2421]"
                >
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_METADATA[r].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={savingInvite || !inviteEmailDraft.trim()}
                  onClick={() => void handleInviteStaff()}
                  className="min-h-11 rounded-xl bg-[#0F8A5F] px-4 text-xs font-extrabold text-white disabled:opacity-45"
                >
                  {savingInvite ? "Saving…" : "Grant Access"}
                </button>
              </div>

              <p className="text-[11px] font-medium text-[#525B56]">
                <strong className="text-[#1F2421]">{ROLE_METADATA[inviteRoleDraft].label}:</strong>{" "}
                {ROLE_METADATA[inviteRoleDraft].summary}
              </p>

              {/* Custom Per-Tab Checkboxes for non-admin hub roles */}
              {isHubRole(inviteRoleDraft) && inviteRoleDraft !== "admin" && (
                <div className="space-y-2 border-t border-[#E7E2D9] pt-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#525B56]">
                    Hub Tabs for This Invite (Customize Any Tab)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {HUB_TAB_META.map((tabMeta) => {
                      if (tabMeta.adminOnly) {
                        return (
                          <span
                            key={tabMeta.id}
                            title="Restricted to Full Admin / Owner accounts"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#E7E2D9] bg-white/60 px-2.5 py-1.5 text-[11px] font-semibold text-[#525B56] opacity-70"
                          >
                            {tabMeta.shortLabel} (Admin only)
                          </span>
                        );
                      }
                      const checked = inviteTabsDraft.includes(tabMeta.id as OperationalHubTab);
                      return (
                        <label
                          key={tabMeta.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                            checked
                              ? "border-[#0F8A5F] bg-[#E8F6F0] text-[#0F8A5F]"
                              : "border-[#E7E2D9] bg-white text-[#525B56]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleInviteTab(tabMeta.id as OperationalHubTab)}
                            className="h-3.5 w-3.5 accent-[#0F8A5F]"
                          />
                          {tabMeta.shortLabel}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Active & Revoked Staff Directory */}
            <div className="space-y-2.5">
              {staff.map((member) => {
                const isPrimaryOwner = isBootstrappedOwnerEmail(member.email);
                const isCustomizableMember =
                  !isPrimaryOwner && isHubRole(member.role) && member.role !== "admin";
                const memberTabs = resolveAllowedHubTabs(member.role, member.allowedHubTabs);
                const isCustomized = hasCustomHubTabs(member.role, member.allowedHubTabs);

                return (
                  <div
                    key={member.uid}
                    className="space-y-2.5 rounded-xl bg-[#FAF8F5] px-3 py-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-[#1F2421]">{member.name}</p>
                          {isCustomized && (
                            <span className="rounded-full bg-[#E8F6F0] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#0F8A5F]">
                              Custom Tabs
                            </span>
                          )}
                        </div>
                        <p className="text-[#525B56]">{member.email ?? member.phone}</p>
                      </div>
                      {isPrimaryOwner ? (
                        <span className="rounded-full bg-[#FCEEE8] px-2.5 py-1 font-extrabold uppercase text-[#C24914]">
                          Primary Owner
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Role for ${member.email ?? member.name}`}
                            value={member.role}
                            onChange={(e) =>
                              void handleUpdateStaffAccess(
                                member,
                                e.target.value as UserRole,
                                member.active
                              )
                            }
                            className="rounded-lg border border-[#E7E2D9] bg-white px-2 py-1 text-xs font-bold text-[#1F2421]"
                          >
                            {ALL_USER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_METADATA[r].label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateStaffAccess(member, member.role, !member.active)
                            }
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                              member.active
                                ? "bg-[#E8F6F0] text-[#0F8A5F]"
                                : "bg-[#FEE2E2] text-[#991B1B]"
                            }`}
                          >
                            {member.active ? "Active" : "Revoked"}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Inline Per-Tab Checkboxes for Manager / Cashier / Kitchen */}
                    {isCustomizableMember && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E7E2D9] pt-2">
                        <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wide text-[#525B56]">
                          Allowed Tabs:
                        </span>
                        {HUB_TAB_META.filter((m) => !m.adminOnly).map((tabMeta) => {
                          const enabled = memberTabs.includes(tabMeta.id);
                          return (
                            <label
                              key={tabMeta.id}
                              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                                enabled
                                  ? "border-[#0F8A5F] bg-[#E8F6F0] text-[#0F8A5F]"
                                  : "border-[#E7E2D9] bg-white text-[#525B56]"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() =>
                                  void handleToggleMemberHubTab(
                                    member,
                                    tabMeta.id as OperationalHubTab
                                  )
                                }
                                className="h-3.5 w-3.5 accent-[#0F8A5F]"
                              />
                              {tabMeta.shortLabel}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Tab 6: Reports Export & Quarterly Clean Slate */}
      {tab === "reports" && canReports && (
        <AdminReportsPanel
          businessName={businessNameDraft.trim() || liveSettings.businessName}
          orders={orders}
          stops={stops}
          menuItems={menuItems}
          costings={costings}
          quarterlyMeta={quarterlyMeta}
          canRunCleanSlate={canRunCleanSlate}
          onToggleAutoPrompt={handleToggleQuarterlyAutoPrompt}
          onRequestCleanSlate={(proposal) => {
            if (!canRunCleanSlate) return;
            setCleanSlateError(null);
            setCleanSlateProposal(proposal);
          }}
          onNotify={notify}
        />
      )}

      {/* Quarterly Auto-Export & Clean Slate Approval Popup (Full Admin / Owner only) */}
      {canRunCleanSlate && cleanSlateProposal && (
        <QuarterlyCleanSlateModal
          proposal={cleanSlateProposal}
          processing={cleanSlateProcessing}
          error={cleanSlateError}
          onApproveExportAndDelete={handleApproveCleanSlate}
          onExportOnly={handleExportOnlyFromModal}
          onDismiss={(skipQuarter) => void handleDismissCleanSlate(skipQuarter)}
        />
      )}
    </main>
  );
}
