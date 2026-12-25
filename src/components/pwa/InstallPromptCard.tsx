"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { isIosSafari, isStandalonePwa } from "@/lib/pwa";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "silangan_install_prompt_dismissed";

export function InstallPromptCard() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (isStandalonePwa()) return;
    if (window.localStorage.getItem(DISMISS_KEY) === "1") return;

    setDismissed(false);

    if (isIosSafari(window.navigator.userAgent)) {
      setShowIosGuide(true);
    }

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
  }, []);

  if (dismissed || (!deferredPrompt && !showIosGuide)) {
    return null;
  }

  async function handleAndroidInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDismissed(true);
    }
    setDeferredPrompt(null);
  }

  function handleDismiss() {
    window.localStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  }

  return (
    <div className="rounded-2xl border border-[#0F8A5F]/20 bg-[#E8F6F0] p-4 text-sm text-[#1F2421]">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="font-bold text-[#0F8A5F]">Install Silangan Fresh App</p>
          {deferredPrompt ? (
            <p className="text-xs leading-relaxed text-[#525B56]">
              Order faster before the 7:30 PM cutoff with 1-tap Home Screen access.
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-xs leading-relaxed text-[#525B56]">
              On iPhone Safari, tap <Share className="inline h-3.5 w-3.5 text-[#0F8A5F]" />{" "}
              <strong>Share → Add to Home Screen</strong>.
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="Dismiss install guide"
          onClick={handleDismiss}
          className="rounded-lg p-1 text-[#525B56] hover:bg-black/5"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {deferredPrompt && (
        <button
          type="button"
          onClick={() => void handleAndroidInstall()}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0B6F4C]"
        >
          <Download className="h-4 w-4" />
          Install on Home Screen
        </button>
      )}
    </div>
  );
}
