import { NextResponse } from "next/server";

const rateBuckets = new Map<string, number[]>();

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
};

export function jsonNoStore(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: {
      ...NO_STORE_HEADERS,
      ...extraHeaders,
    },
  });
}

export function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    return xff.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Enforces strict same-origin requests for mutating API routes.
 * Rejects cross-origin browser calls and requests whose Origin does not match
 * either the incoming Host header or NEXT_PUBLIC_APP_URL.
 */
export function verifySameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  const allowedHosts = new Set<string>();
  if (host) allowedHosts.add(host.toLowerCase());
  if (configuredAppUrl) {
    try {
      allowedHosts.add(new URL(configuredAppUrl).host.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }

  // Browser fetch calls on POST always send Origin; reject if Origin is present and mismatched
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  // Fallback: verify Referer when Origin is absent
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return allowedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  // Reject bare cross-origin / script calls without Origin/Referer in production
  return process.env.NODE_ENV !== "production";
}

/**
 * In-memory sliding-window rate limiter (per IP or per authenticated UID).
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const timestamps = (rateBuckets.get(key) ?? []).filter((ts) => ts > windowStart);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);

  // Prevent unbounded memory growth across long-lived instances
  if (rateBuckets.size > 5000) {
    for (const [k, vals] of rateBuckets.entries()) {
      if (vals.every((ts) => ts <= windowStart)) {
        rateBuckets.delete(k);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Reads and parses a JSON body with strict Content-Type and byte-size cap.
 */
export async function readBoundedJson<T>(
  request: Request,
  maxBytes = 32 * 1024
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { ok: false, status: 415, error: "Content-Type must be application/json." };
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader && Number(contentLengthHeader) > maxBytes) {
    return { ok: false, status: 413, error: "Request payload too large." };
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return { ok: false, status: 413, error: "Request payload too large." };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) as T };
  } catch {
    return { ok: false, status: 400, error: "Malformed JSON request body." };
  }
}
