/**
 * Flat root-level single-business Firestore collection & document paths.
 * No multi-tenant prefixing: all data belongs exclusively to this single business.
 */
export const COLLECTIONS = {
  SETTINGS: "settings",
  USERS: "users",
  DA_BENCHMARKS: "da_benchmarks",
  SYSTEM_META: "system_meta",
  INGREDIENTS: "ingredients",
  MENU_ITEMS: "menu_items",
  MENU_COSTING: "menu_costing",
  ORDERS: "orders",
  DELIVERY_STOPS: "delivery_stops",
  WAITLIST_RTE: "waitlist_rte",
  STAFF_INVITES: "staff_invites",
} as const;

export const DOC_IDS = {
  STORE_SETTINGS: "store",
  DA_BENCHMARKS_LATEST: "latest",
  DA_SCRAPER_STATE: "da_scraper_state",
  QUARTERLY_ROLLOVER: "quarterly_rollover",
} as const;

export const STORAGE_PATHS = {
  storeQrPh: (filename: string) => `store/qrph/${filename}`,
  menuPhoto: (dishId: string, filename: string) => `menu_photos/${dishId}/${filename}`,
  orderReceipt: (orderId: string, filename: string) => `receipts/${orderId}/${filename}`,
  deliveryPod: (deliveryDate: string, orderId: string) => `pod/${deliveryDate}/${orderId}.jpg`,
} as const;
