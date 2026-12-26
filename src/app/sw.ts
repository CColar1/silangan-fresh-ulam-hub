import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, RuntimeCaching, SerwistGlobalConfig } from "serwist";
import { CacheFirst, ExpirationPlugin, NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/**
 * Silangan Fresh • Ulam Hub — Service Worker Caching Policy
 *
 * 1. STRICTLY NETWORK-ONLY (never cached):
 *    - Live remainingPieceSlots / remainingPackSlots & Firestore API calls
 *    - Cutoff timers, checkout submissions, receipt uploads, POD uploads
 *    - Admin queues (/admin), Delivery Rider portal (/delivery), Checkout (/checkout), and /api/*
 *    - Firebase Auth, Firestore, Cloud Functions, and private Storage paths (receipts/, pod/)
 *
 * 2. CACHE-FIRST:
 *    - App shell static assets (Next.js static chunks, icons, manifest)
 *    - Google Fonts & web fonts
 *    - Public dish photography (/images/* and public menu_photos in Firebase Storage)
 */
const runtimeCaching: RuntimeCaching[] = [
  // Strictly Network-Only: Firebase live APIs & Cloud Functions
  {
    matcher: ({ url }) =>
      url.hostname.includes("firestore.googleapis.com") ||
      url.hostname.includes("identitytoolkit.googleapis.com") ||
      url.hostname.includes("securetoken.googleapis.com") ||
      url.hostname.includes("cloudfunctions.net") ||
      url.hostname.includes("run.app"),
    handler: new NetworkOnly(),
  },
  // Strictly Network-Only: Sensitive Firebase Storage uploads/downloads (receipts & POD photos)
  {
    matcher: ({ url }) =>
      (url.hostname.includes("firebasestorage.googleapis.com") ||
        url.hostname.includes("storage.googleapis.com")) &&
      (url.pathname.includes("receipts") || url.pathname.includes("pod")),
    handler: new NetworkOnly(),
  },
  // Strictly Network-Only: Dynamic operational & transactional app routes
  {
    matcher: ({ url, sameOrigin }) =>
      sameOrigin &&
      (url.pathname.startsWith("/api/") ||
        url.pathname === "/llms.txt" ||
        url.pathname === "/llms-full.txt" ||
        url.pathname.startsWith("/assistant") ||
        url.pathname.startsWith("/account") ||
        url.pathname.startsWith("/auth") ||
        url.pathname.startsWith("/track") ||
        url.pathname.startsWith("/admin") ||
        url.pathname.startsWith("/delivery") ||
        url.pathname.startsWith("/checkout")),
    handler: new NetworkOnly(),
  },
  // Cache-First: Public dish photography (local /images and public Storage menu_photos)
  {
    matcher: ({ url, request, sameOrigin }) => {
      if (request.destination !== "image") return false;
      if (sameOrigin && (url.pathname.startsWith("/images/") || url.pathname.startsWith("/icons/"))) {
        return true;
      }
      if (
        (url.hostname.includes("firebasestorage.googleapis.com") ||
          url.hostname.includes("storage.googleapis.com")) &&
        url.pathname.includes("menu_photos")
      ) {
        return true;
      }
      return false;
    },
    handler: new CacheFirst({
      cacheName: "silangan-dish-photos-v1",
      plugins: [
        new ExpirationPlugin({
          maxEntries: 80,
          maxAgeSeconds: 60 * 60 * 24 * 14, // 14 days
        }),
      ],
    }),
  },
  // Cache-First: Fonts
  {
    matcher: ({ request, url }) =>
      request.destination === "font" ||
      url.hostname === "fonts.gstatic.com" ||
      url.hostname === "fonts.googleapis.com",
    handler: new CacheFirst({
      cacheName: "silangan-fonts-v1",
      plugins: [
        new ExpirationPlugin({
          maxEntries: 20,
          maxAgeSeconds: 60 * 60 * 24 * 365,
        }),
      ],
    }),
  },
  // Fallback to Serwist Next.js defaults for static JS/CSS app shell
  ...defaultCache,
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
});

serwist.addEventListeners();
