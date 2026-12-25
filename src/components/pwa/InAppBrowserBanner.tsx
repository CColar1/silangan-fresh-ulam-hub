"use client";

import { useEffect, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { detectInAppBrowser, type InAppBrowserName } from "@/lib/pwa";

const DISMISS_KEY = "silangan_iab_banner_dismissed";

export function InAppBrowserBanner() {
  const [browserName, setBrowserName] = useState<InAppBrowserName>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const detected = detectInAppBrowser(window.navigator.userAgent);
    const wasDismissed = window.sessionStorage.getItem(DISMISS_KEY) === "1";
    setBrowserName(detected);
    setDismissed(wasDismissed);
  }, []);

  if (!browserName || dismissed) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Browser recommendation"
      className="sticky top-0 z-50 border-b border-[#C24914]/20 bg-[#FCEEE8] px-3 py-2 text-xs text-[#1F2421]"
    >
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ExternalLink className="h-4 w-4 shrink-0 text-[#C24914]" />
          <p className="leading-snug">
            Opened in <strong>{browserName}</strong>. Tap <strong>⋯ → Open in Chrome / Safari</strong>{" "}
            for 1-tap QR Ph saving and Home Screen install.
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss browser notice"
          onClick={() => {
            window.sessionStorage.setItem(DISMISS_KEY, "1");
            setDismissed(true);
          }}
          className="rounded-lg p-1 text-[#525B56] hover:bg-black/5"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
