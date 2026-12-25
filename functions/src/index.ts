/**
 * Silangan Fresh • Ulam Hub — Firebase Cloud Functions v2 Entrypoint
 *
 * Planned v2 functions (implemented in Milestone 4):
 *  - syncDaDailyBenchmarks (onSchedule, "0 9 * * *" Asia/Manila)
 *  - recalculateRecipeMargins (onDocumentWritten on ingredients/{ingredientId})
 *  - verifyReceiptOcr (onObjectFinalized on receipts/{orderId}/*)
 *  - syncUserRoleClaims (onDocumentWritten on users/{uid})
 *  - syncDeliveryStopStatus (onDocumentWritten on delivery_stops/{orderId})
 */

export const FUNCTIONS_VERSION = "0.1.0";
