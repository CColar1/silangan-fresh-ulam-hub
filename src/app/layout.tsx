import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { PasswordSetupModal } from "@/components/auth/PasswordSetupModal";
import { CartProvider } from "@/components/cart/CartProvider";
import { InAppBrowserBanner } from "@/components/pwa/InAppBrowserBanner";
import { getServerFirebaseWebConfig } from "@/lib/firebase/server-config";
import "./globals.css";

export const dynamic = "force-dynamic";

const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "Silangan Fresh",
    template: "%s | Silangan Fresh",
  },
  description:
    "Fresh 3:00 AM palengke Ready-to-Cook & Ready-to-Eat vacuum-sealed ulam delivery for Barangay Silangan, San Mateo, Rizal.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Silangan Fresh",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0F8A5F",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const firebaseWebConfig = getServerFirebaseWebConfig();

  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <link rel="alternate" type="text/plain" href="/llms.txt" title="AI-Readable Menu" />
      </head>
      <body className="min-h-screen bg-[#FAF8F5] text-[#1F2421] antialiased">
        <AuthProvider initialFirebaseConfig={firebaseWebConfig}>
          <CartProvider>
            <InAppBrowserBanner />
            {children}
            <PasswordSetupModal />
          </CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
