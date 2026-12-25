/**
 * Mobile PWA & In-App Browser detection utilities.
 *
 * Detects Facebook, Messenger, Instagram, and Viber in-app WebViews
 * where QR image saving and PWA installation are restricted.
 */

export type InAppBrowserName = "Facebook" | "Messenger" | "Instagram" | "Viber" | null;

export function detectInAppBrowser(userAgent: string): InAppBrowserName {
  if (!userAgent) return null;
  if (/Instagram/i.test(userAgent)) return "Instagram";
  if (/Viber/i.test(userAgent)) return "Viber";
  if (/Messenger|FB_IAB\/MESSENGER/i.test(userAgent)) return "Messenger";
  if (/FBAN|FBAV|FB_IAB/i.test(userAgent)) return "Facebook";
  return null;
}

export function isIosSafari(userAgent: string): boolean {
  if (!userAgent) return false;
  const isIos = /iP(hone|ad|od)/i.test(userAgent);
  const isWebKit = /WebKit/i.test(userAgent);
  const isOtherBrowser = /CriOS|FxiOS|OPiOS|EdgiOS|FBAN|FBAV|Instagram|Viber/i.test(userAgent);
  return isIos && isWebKit && !isOtherBrowser;
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

export function getAppBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return "http://localhost:3000";
}
