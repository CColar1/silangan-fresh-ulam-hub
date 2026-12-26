import { FieldValue } from "firebase-admin/firestore";
import { INITIAL_CO_OWNER_INVITE_EMAIL } from "@/lib/admin-emails";
import { getFirebaseAdmin, verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import {
  getDefaultOperationalTabsForRole,
  isHubRole,
  isStaffRole,
  sanitizeCustomHubTabs,
} from "@/lib/rbac";
import { checkRateLimit, getClientIp, jsonNoStore, verifySameOrigin } from "@/lib/security";
import type { OperationalHubTab, StaffRole } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/claim-invite
 *
 * Atomically claims a pending staff/admin invite for the authenticated user's
 * verified email and provisions their revocable `/users/{uid}` RBAC document.
 *
 * Because claimed invites are marked `claimed: true`, subsequent role changes
 * or deactivation (`active: false`) in `/users/{uid}` are always permanent and
 * cannot be bypassed by calling this endpoint again.
 */
export async function POST(request: Request) {
  try {
    if (!verifySameOrigin(request)) {
      return jsonNoStore({ error: "Cross-origin requests are not allowed." }, 403);
    }

    const ipLimit = checkRateLimit(`claim-invite:ip:${getClientIp(request)}`, 20, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonNoStore(
        { error: "Too many requests. Please wait a moment." },
        429,
        { "Retry-After": String(ipLimit.retryAfterSec) }
      );
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token || token.length > 8192) {
      return jsonNoStore({ error: "Sign-in required." }, 401);
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(token);
    } catch {
      return jsonNoStore({ error: "Authentication expired." }, 401);
    }

    const rawEmail = typeof decoded.email === "string" ? decoded.email.trim().toLowerCase() : "";
    if (!rawEmail || decoded.email_verified !== true) {
      return jsonNoStore({ claimed: false });
    }

    const { db } = getFirebaseAdmin();
    const inviteRef = db.collection(COLLECTIONS.STAFF_INVITES).doc(rawEmail);
    const userRef = db.collection(COLLECTIONS.USERS).doc(decoded.uid);

    const result = await db.runTransaction(async (tx) => {
      const [inviteSnap, userSnap] = await Promise.all([tx.get(inviteRef), tx.get(userRef)]);

      let targetRole: StaffRole | null = null;
      let targetHubTabs: OperationalHubTab[] | undefined;
      let shouldCreateInitialInviteDoc = false;

      if (inviteSnap.exists) {
        const invite = inviteSnap.data() as Record<string, unknown>;
        const role = invite.role;
        if (invite.active === true && invite.claimed !== true && isStaffRole(role)) {
          targetRole = role;
          if (isHubRole(role) && role !== "admin") {
            const sanitized = sanitizeCustomHubTabs(invite.allowedHubTabs);
            targetHubTabs =
              sanitized.length > 0 ? sanitized : getDefaultOperationalTabsForRole(role);
          }
        }
      } else if (rawEmail === INITIAL_CO_OWNER_INVITE_EMAIL) {
        // One-time initial co-owner invite requested by the store owner.
        // Marked claimed: true immediately so any later revocation in /users/{uid} sticks.
        targetRole = "admin";
        shouldCreateInitialInviteDoc = true;
      }

      if (!targetRole) {
        return { claimed: false, role: null as string | null };
      }

      const existingUser = userSnap.exists
        ? (userSnap.data() as Record<string, unknown>)
        : null;
      const displayName =
        (typeof decoded.name === "string" && decoded.name.trim()) ||
        (typeof existingUser?.name === "string" && existingUser.name.trim()) ||
        rawEmail.split("@")[0] ||
        "Staff Member";
      const existingPhone =
        typeof existingUser?.phone === "string" ? existingUser.phone : "";

      if (userSnap.exists) {
        tx.update(userRef, {
          name: displayName.slice(0, 100),
          email: rawEmail,
          role: targetRole,
          active: true,
          allowedHubTabs: targetHubTabs ?? FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.set(userRef, {
          uid: decoded.uid,
          name: displayName.slice(0, 100),
          phone: existingPhone.slice(0, 30),
          email: rawEmail,
          role: targetRole,
          active: true,
          ...(targetHubTabs ? { allowedHubTabs: targetHubTabs } : {}),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (shouldCreateInitialInviteDoc) {
        tx.set(inviteRef, {
          email: rawEmail,
          role: targetRole,
          active: true,
          claimed: true,
          claimedUid: decoded.uid,
          invitedBy: "owner",
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.update(inviteRef, {
          claimed: true,
          claimedUid: decoded.uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      return { claimed: true, role: targetRole };
    });

    return jsonNoStore(result);
  } catch (err) {
    console.error("[POST /api/auth/claim-invite] error:", err);
    return jsonNoStore({ claimed: false }, 500);
  }
}
