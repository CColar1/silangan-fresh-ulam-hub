/**
 * Converts Firebase Auth error codes into clear, customer-friendly messages
 * without leaking raw SDK internals.
 */
export function formatAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/popup-closed-by-user":
      return "Google sign-in was closed before finishing. Tap Sign in with Google to try again.";
    case "auth/cancelled-popup-request":
      return "Another sign-in window is already open. Please finish signing in or try again.";
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in popup. Please allow popups for this site or open the link in Chrome / Safari.";
    case "auth/unauthorized-domain":
      return "Sign-in is temporarily unavailable on this domain. Please open silangan-fresh.cloud.run.";
    case "auth/network-request-failed":
      return "Network connection interrupted. Please check your Wi-Fi or mobile data and try again.";
    case "auth/too-many-requests":
      return "Too many sign-in attempts. Please wait a couple of minutes and try again.";
    case "auth/user-disabled":
      return "This account has been disabled. Please contact Silangan Fresh support.";
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method.";
    default:
      return err instanceof Error && err.message && !err.message.includes("Firebase:")
        ? err.message
        : "Could not complete sign-in right now. Please try again.";
  }
}
