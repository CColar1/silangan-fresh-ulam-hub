import type { DeliveryZoneId, FirestoreTimestamp } from "./store";
import type { DishMode } from "./menu";

export type FulfillmentStatus =
  | "pending_payment"
  | "paid_verified"
  | "packed"
  | "out_for_delivery"
  | "delivered"
  | "issue"
  | "cancelled";

export type RiderStopStatus = "packed" | "out_for_delivery" | "delivered" | "issue";

export type OcrStatus =
  | "pending"
  | "auto_approved"
  | "manual_review"
  | "approved"
  | "rejected";

export type DeliveryIssueReason =
  | "customer_unreachable"
  | "gate_locked_guard_hold"
  | "wrong_pin"
  | "other";

export interface CustomerLocationPin {
  lat: number;
  lng: number;
  accuracyMeters?: number;
}

export interface OrderCustomer {
  name: string;
  phone: string;
  houseAddress: string;
  subdivision: string;
  landmarkNotes: string;
  location?: CustomerLocationPin;
}

export interface OrderItem {
  dishId: string;
  dishName: string;
  mode: DishMode;
  qty: number;
  unitPrice: number;
  excludedIngredientIds: string[];
  excludedLabels: string[];
  addOnIds: string[];
  addOnLabels: string[];
  addOnsTotal: number;
  lineTotal: number;
}

export type OcrProvider = "tesseract" | "gemini_flash_lite" | "manual";

export type PaymentMethod = "qrph" | "cod";

export interface OrderPayment {
  method: PaymentMethod;
  receiptUrl: string;
  ocrStatus: OcrStatus;
  ocrConfidence: number | null;
  refNumber: string | null;
  refNumberNormalized?: string | null;
  extractedAmount: number | null;
  extractedRecipient?: string | null;
  receiptTimestamp?: string | null;
  ocrProvider?: OcrProvider;
  ocrReason?: string | null;
  verifiedBy?: string;
  verifiedAt?: FirestoreTimestamp;
  rejectionReason?: string;
}

export interface OrderDelivery {
  riderId?: string;
  dispatchedAt?: FirestoreTimestamp;
  deliveredAt?: FirestoreTimestamp;
  podPhotoUrl?: string;
  issueReason?: DeliveryIssueReason;
  issueNote?: string;
}

/**
 * Firestore document: `orders/{orderId}`
 * Readable only by the owning customer (`customerUid == auth.uid`) and admins.
 * Riders are explicitly denied access to `orders` to protect payment receipts and financials.
 */
export interface Order {
  id: string;
  customerUid: string;
  isGuest?: boolean;
  trackingTokenHash?: string;
  /** YYYY-MM-DD in Asia/Manila (PHT) representing the morning delivery date */
  deliveryDate: string;
  customer: OrderCustomer;
  zone: DeliveryZoneId;
  deliveryWindow: string;
  items: OrderItem[];
  subtotal: number;
  payment: OrderPayment;
  fulfillmentStatus: FulfillmentStatus;
  delivery: OrderDelivery;
  editableUntil: FirestoreTimestamp;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface DeliveryStopItemSummary {
  dishId: string;
  dishName: string;
  mode: DishMode;
  qty: number;
  addOnLabels: string[];
}

/**
 * Firestore document: `delivery_stops/{orderId}`
 * Rider-safe projection created when Admin marks an order `packed`.
 * Intentionally omits ALL prices, subtotals, margins, and payment receipts.
 */
export interface DeliveryStop {
  orderId: string;
  deliveryDate: string;
  zone: DeliveryZoneId;
  deliveryWindow: string;
  stopNumber?: number;
  customerName: string;
  customerPhone: string;
  houseAddress: string;
  subdivision: string;
  landmarkNotes: string;
  location?: CustomerLocationPin;
  /** True for prepaid QR Ph orders; false for Cash on Delivery (COD) stops */
  paymentVerified: boolean;
  paymentMethod?: PaymentMethod;
  /** Populated only when paymentMethod === "cod" so rider knows exact cash to collect */
  codAmountDue?: number;
  itemsSummary: DeliveryStopItemSummary[];
  totalRtcPouches: number;
  totalRtePouches: number;
  totalPouches: number;
  fulfillmentStatus: RiderStopStatus;
  /** Empty string "" when unclaimed and waiting in the Wave Load-Out Checklist */
  riderId: string;
  dispatchedAt?: FirestoreTimestamp;
  deliveredAt?: FirestoreTimestamp;
  podPhotoUrl?: string;
  issueReason?: DeliveryIssueReason;
  issueNote?: string;
  updatedAt: FirestoreTimestamp;
}

/**
 * Firestore document: `waitlist_rte/{entryId}`
 * Captures 1-tap "Notify Me" requests for Phase 2 Ready-to-Eat dishes.
 */
export interface WaitlistRteEntry {
  id: string;
  customerUid: string;
  dishId: string;
  dishName: string;
  phone: string;
  name: string;
  createdAt: FirestoreTimestamp;
}
