# Silangan Fresh • Ulam Hub

A production-ready, **single-business**, mobile-first **Progressive Web App (PWA)** for a home-based preorder *ulam* delivery business serving **Barangay Silangan, San Mateo, Rizal**.

Built with **Next.js 15 (App Router, TypeScript)**, **Tailwind CSS v4**, **Lucide Icons**, **Serwist (PWA Service Worker)**, and **Firebase** (Firestore, Auth, Storage, Cloud Functions v2).

---

## Core Product Model (Dual-Mode Vacuum-Sealed Catalog)

Every dish in the single-business storefront supports two vacuum-sealed fulfillment modes:
1. **Ready-to-Cook (RTC) — Phase 1 Launch Active:** Fresh 3:00 AM *palengke* cuts, washed, portioned, and vacuum-sealed per piece. Customers can uncheck pantry staples they already have at home (garlic, red onion, sinigang mix, veggies, sauces) for instant price deductions.
2. **Ready-to-Eat (RTE) — Phase 2 Built-In:** Cooked, chilled, boil-in-bag / microwave-safe pouches with add-ons (steamed rice, chili oil, *atsara*) and a 1-tap **"Notify Me"** waitlist when set to `coming_soon`.

## Barangay Silangan Delivery Waves (Zero-Maps-API)
- **Wave 1 — East Side (`7:00–8:30 AM`):** Silangan residential grids, east of Langka St., subdivisions near UCM Adventure Park.
- **Wave 2 — West Side (`8:30–9:30 AM`):** Mayor Jose F. Diaz Ext. and residential pockets toward Santo Niño.
- **Nightly Cutoff:** **7:30 PM PHT** (`Asia/Manila`) for next-morning delivery.

---

## Role-Based Access Control (RBAC)

| Role | Routes | Access & Security Isolation |
| :--- | :--- | :--- |
| **Public / Customer** | `/`, `/checkout` | Browse public `settings/store` & storefront-safe `menu_items/*` (zero COGS/margins). Authenticated customers create/track only their own `orders/*` and upload receipts to `receipts/{orderId}/*`. |
| **Delivery Rider** | `/delivery` | Strictly isolated to rider-safe `delivery_stops/{orderId}` (customer name, address/subdivision, phone, pouch counts, landmark notes — **zero prices, zero receipts, zero margins, zero ingredient costs**) and POD uploads to `pod/{YYYY-MM-DD}/{orderId}.jpg`. |
| **Owner / Admin** | `/admin` | Full access to OCR receipt triage, 3:00 AM Smart Palengke List, Split Prep & Packing Station, Dual-Margin Costing (`menu_costing/*`, `ingredients/*`, `da_benchmarks/latest`), store/zone settings, and staff role management. |

---

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and fill in your Firebase Web SDK, Firebase Admin SDK, and `NEXT_PUBLIC_APP_URL` values.

3. **Seed Firestore & Auth (Milestone 1):**
   ```bash
   # Preview seed payload & dual-margin calculations without writing to Firebase
   npm run seed:dry

   # Write settings/store, sample admin & rider profiles, packaging, ingredients,
   # DA benchmarks, and 5 Filipino ulam dishes to Firestore (or local Emulator)
   npm run seed
   ```

4. **Run locally:**
   ```bash
   npm run dev
   ```

---

## Milestone Roadmap
- **Milestone 1 (Complete):** Next.js App Router + Tailwind v4 + Serwist PWA, strict RBAC Firestore & Storage Security Rules, TypeScript interfaces, and Silangan seed script.
- **Milestone 2:** Customer Storefront (`/` & `/checkout`) with Dual-Mode RTC/RTE cards, live pantry deductions, mixed cart, Silangan zone auto-assignment, QR Ph checkout, and receipt upload.
- **Milestone 3:** Specialized Delivery Rider Portal (`/delivery`) with Outdoor Sunlight Mode, Wave 1/2 switcher, 8:30 AM Hub Reload checklist, subdivision-grouped stop cards, 1-tap Navigate/Call/SMS, compressed camera POD capture, and issue reporting.
- **Milestone 4:** Owner Merchant Hub (`/admin`) + Firebase Cloud Functions v2 (`syncDaDailyBenchmarks`, `recalculateRecipeMargins`, `verifyReceiptOcr`) with unit tests.
