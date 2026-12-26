import type { HubRole, HubTab, OperationalHubTab, StaffRole, UserRole } from "@/types";

export const ALL_USER_ROLES: readonly UserRole[] = [
  "admin",
  "manager",
  "cashier",
  "kitchen",
  "rider",
  "customer",
] as const;

export const STAFF_ROLES: readonly StaffRole[] = [
  "admin",
  "manager",
  "cashier",
  "kitchen",
  "rider",
] as const;

export const HUB_ROLES: readonly HubRole[] = [
  "admin",
  "manager",
  "cashier",
  "kitchen",
] as const;

export const CUSTOMIZABLE_HUB_TABS: readonly OperationalHubTab[] = [
  "ocr",
  "palengke",
  "prep",
  "costing",
  "reports",
] as const;

export const ALL_HUB_TABS: readonly HubTab[] = [
  "ocr",
  "palengke",
  "prep",
  "costing",
  "reports",
  "settings",
] as const;

export interface HubTabMetadata {
  id: HubTab;
  label: string;
  shortLabel: string;
  description: string;
  adminOnly?: boolean;
}

export const HUB_TAB_META: readonly HubTabMetadata[] = [
  {
    id: "ocr",
    label: "OCR Queue",
    shortLabel: "Orders & OCR",
    description: "Verify QR Ph receipts & COD orders, approve or reject payments",
  },
  {
    id: "palengke",
    label: "3AM Palengke",
    shortLabel: "Palengke",
    description: "Aggregated wet-market ingredient quantities (no prices without Costing)",
  },
  {
    id: "prep",
    label: "Prep & Rider",
    shortLabel: "Prep & Packing",
    description: "RTE/RTC packing queue, Mark Packed, and Live Rider Monitor",
  },
  {
    id: "costing",
    label: "Dual Costing",
    shortLabel: "Costing",
    description: "Recipe COGS, profit simulator, ingredient costs & DA benchmarks",
  },
  {
    id: "reports",
    label: "Reports",
    shortLabel: "Reports",
    description: "Sales/profit summaries & CSV/JSON exports (Clean Slate stays Admin-only)",
  },
  {
    id: "settings",
    label: "Menu & Staff",
    shortLabel: "Settings & Staff",
    description: "Store settings, menu status toggles & Staff Role Manager",
    adminOnly: true,
  },
] as const;

export interface RoleMetadata {
  role: UserRole;
  label: string;
  badge: string;
  summary: string;
  defaultHubTabs: readonly HubTab[];
  riderPortalAccess: boolean;
}

export const ROLE_METADATA: Record<UserRole, RoleMetadata> = {
  admin: {
    role: "admin",
    label: "Full Admin (Owner)",
    badge: "Admin",
    summary: "All Merchant Hub tabs, Rider Portal, Staff Roles, Store Settings & Clean Slate",
    defaultHubTabs: ALL_HUB_TABS,
    riderPortalAccess: true,
  },
  manager: {
    role: "manager",
    label: "Operations Manager",
    badge: "Manager",
    summary: "Orders, Palengke, Prep, Costing, Reports & Rider Portal (no Staff/Settings/Clean Slate)",
    defaultHubTabs: ["ocr", "palengke", "prep", "costing", "reports"],
    riderPortalAccess: true,
  },
  cashier: {
    role: "cashier",
    label: "Cashier / Order Triage",
    badge: "Cashier",
    summary: "OCR Receipt Verification + Prep & Packing (no costing, reports, or settings)",
    defaultHubTabs: ["ocr", "prep"],
    riderPortalAccess: false,
  },
  kitchen: {
    role: "kitchen",
    label: "Kitchen / Prep Staff",
    badge: "Kitchen",
    summary: "3AM Palengke quantities + Prep & Packing only (no prices, margins, or settings)",
    defaultHubTabs: ["palengke", "prep"],
    riderPortalAccess: false,
  },
  rider: {
    role: "rider",
    label: "Delivery Rider",
    badge: "Rider",
    summary: "Delivery Rider Portal only (zero prices, receipts, or margins)",
    defaultHubTabs: [],
    riderPortalAccess: true,
  },
  customer: {
    role: "customer",
    label: "Customer",
    badge: "Customer",
    summary: "Storefront, checkout, order tracking & personal profile",
    defaultHubTabs: [],
    riderPortalAccess: false,
  },
};

export function isUserRole(val: unknown): val is UserRole {
  return typeof val === "string" && (ALL_USER_ROLES as readonly string[]).includes(val);
}

export function isStaffRole(val: unknown): val is StaffRole {
  return typeof val === "string" && (STAFF_ROLES as readonly string[]).includes(val);
}

export function isHubRole(role: UserRole): role is HubRole {
  return (HUB_ROLES as readonly string[]).includes(role);
}

export function canAccessRiderPortal(role: UserRole): boolean {
  return ROLE_METADATA[role].riderPortalAccess;
}

export function sanitizeCustomHubTabs(tabs: unknown): OperationalHubTab[] {
  if (!Array.isArray(tabs)) return [];
  const allowed = new Set<string>();
  for (const item of tabs) {
    if (typeof item === "string" && (CUSTOMIZABLE_HUB_TABS as readonly string[]).includes(item)) {
      allowed.add(item);
    }
  }
  return CUSTOMIZABLE_HUB_TABS.filter((tab) => allowed.has(tab));
}

export function getDefaultOperationalTabsForRole(role: UserRole): OperationalHubTab[] {
  return ROLE_METADATA[role].defaultHubTabs.filter(
    (t): t is OperationalHubTab => t !== "settings"
  );
}

/**
 * Resolves the effective Merchant Hub tabs a signed-in user may view and act on.
 * - `admin` always receives all 6 tabs (including `settings`).
 * - `manager`, `cashier`, and `kitchen` receive their owner-configured `allowedHubTabs`
 *   when present and non-empty, otherwise their role preset defaults. Never includes `settings`.
 * - `rider` and `customer` receive `[]`.
 */
export function resolveAllowedHubTabs(
  role: UserRole,
  customTabs?: readonly string[] | null
): HubTab[] {
  if (role === "admin") {
    return [...ALL_HUB_TABS];
  }
  if (!isHubRole(role)) {
    return [];
  }
  const sanitized = sanitizeCustomHubTabs(customTabs);
  if (sanitized.length > 0) {
    return sanitized;
  }
  return [...ROLE_METADATA[role].defaultHubTabs];
}

export function hasHubTabAccess(
  role: UserRole,
  tab: HubTab,
  customTabs?: readonly string[] | null
): boolean {
  return resolveAllowedHubTabs(role, customTabs).includes(tab);
}

export function hasCustomHubTabs(
  role: UserRole,
  customTabs?: readonly string[] | null
): boolean {
  if (role === "admin" || !isHubRole(role)) return false;
  const sanitized = sanitizeCustomHubTabs(customTabs);
  if (sanitized.length === 0) return false;
  const defaults = getDefaultOperationalTabsForRole(role);
  if (sanitized.length !== defaults.length) return true;
  return sanitized.some((t, i) => t !== defaults[i]);
}
