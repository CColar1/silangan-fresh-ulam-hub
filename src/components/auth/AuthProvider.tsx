"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import {
  configureFirebaseClient,
  getFirebaseServices,
  isFirebaseConfigured,
  type ClientFirebaseConfig,
} from "@/lib/firebase/client";
import { isBootstrappedOwnerEmail } from "@/lib/admin-emails";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { isStaffRole, isUserRole, resolveAllowedHubTabs } from "@/lib/rbac";
import type { HubTab, SavedCustomerAddress, UserProfile, UserRole } from "@/types";

export interface SaveCustomerProfileInput {
  name: string;
  phone: string;
  savedAddress?: SavedCustomerAddress;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  role: UserRole;
  allowedHubTabs: HubTab[];
  active: boolean;
  hasPasswordProvider: boolean;
  loading: boolean;
  configured: boolean;
  signInWithGoogle: () => Promise<User | null>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string, continuePath?: string) => Promise<void>;
  linkPasswordToAccount: (newPassword: string) => Promise<void>;
  saveCustomerProfile: (
    input: SaveCustomerProfileInput,
    overrideUser?: User | null
  ) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  profile: null,
  role: "customer",
  allowedHubTabs: [],
  active: true,
  hasPasswordProvider: false,
  loading: true,
  configured: false,
  signInWithGoogle: async () => null,
  signInWithEmail: async () => {},
  sendPasswordReset: async () => {},
  linkPasswordToAccount: async () => {},
  saveCustomerProfile: async () => {},
  signOut: async () => {},
});

function sanitizeSavedAddress(addr?: SavedCustomerAddress): SavedCustomerAddress | undefined {
  if (!addr) return undefined;
  const houseAddress = addr.houseAddress.trim().slice(0, 200);
  const subdivision = addr.subdivision.trim().slice(0, 120);
  const landmarkNotes = addr.landmarkNotes.trim().slice(0, 300);

  let cleanLoc: SavedCustomerAddress["location"] = undefined;
  if (
    addr.location &&
    Number.isFinite(addr.location.lat) &&
    Number.isFinite(addr.location.lng) &&
    addr.location.lat >= -90 &&
    addr.location.lat <= 90 &&
    addr.location.lng >= -180 &&
    addr.location.lng <= 180
  ) {
    cleanLoc = {
      lat: addr.location.lat,
      lng: addr.location.lng,
      ...(typeof addr.location.accuracyMeters === "number" &&
      Number.isFinite(addr.location.accuracyMeters) &&
      addr.location.accuracyMeters >= 0 &&
      addr.location.accuracyMeters <= 50000
        ? { accuracyMeters: Math.round(addr.location.accuracyMeters) }
        : {}),
    };
  }

  return {
    houseAddress,
    subdivision,
    landmarkNotes,
    ...(cleanLoc ? { location: cleanLoc } : {}),
  };
}

export function AuthProvider({
  children,
  initialFirebaseConfig = null,
}: {
  children: ReactNode;
  initialFirebaseConfig?: ClientFirebaseConfig | null;
}) {
  if (initialFirebaseConfig) {
    configureFirebaseClient(initialFirebaseConfig);
  }
  const configured = isFirebaseConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileResolved, setProfileResolved] = useState<boolean>(!configured);
  const [claimRole, setClaimRole] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState<boolean>(configured);
  const [, setAuthVersion] = useState<number>(0);
  const bootstrappedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      setProfileResolved(true);
      return;
    }

    const { auth, db } = getFirebaseServices();
    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      setUser(firebaseUser);

      if (!firebaseUser) {
        setProfile(null);
        setClaimRole(null);
        setProfileResolved(true);
        bootstrappedUidRef.current = null;
        setLoading(false);
        return;
      }

      setProfileResolved(false);

      try {
        const tokenResult = await firebaseUser.getIdTokenResult();
        const roleFromClaim = tokenResult.claims.role;
        if (isUserRole(roleFromClaim)) {
          setClaimRole(roleFromClaim);
        } else {
          setClaimRole(null);
        }
      } catch {
        setClaimRole(null);
      }

      const userRef = doc(db, COLLECTIONS.USERS, firebaseUser.uid);
      unsubscribeProfile = onSnapshot(
        userRef,
        (snap) => {
          if (snap.exists()) {
            setProfile(snap.data() as UserProfile);
          } else {
            setProfile(null);
          }
          setProfileResolved(true);
          setLoading(false);
        },
        () => {
          setProfile(null);
          setProfileResolved(true);
          setLoading(false);
        }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) unsubscribeProfile();
    };
  }, [configured]);

  const isBootstrappedOwner =
    isBootstrappedOwnerEmail(user?.email) && user?.emailVerified === true;

  const effectiveRole: UserRole = isBootstrappedOwner
    ? "admin"
    : profile?.active === false
      ? "customer"
      : profile?.role && isUserRole(profile.role)
        ? profile.role
        : claimRole ?? "customer";

  const active = isBootstrappedOwner ? true : profile ? profile.active : true;
  const allowedHubTabs = active
    ? resolveAllowedHubTabs(effectiveRole, profile?.allowedHubTabs)
    : [];

  // Automatically claim any pending staff invite AND ensure every signed-in customer
  // has a persisted `/users/{uid}` profile document in Firestore.
  useEffect(() => {
    if (!configured || loading || !profileResolved || !user) return;
    if (bootstrappedUidRef.current === user.uid) return;
    bootstrappedUidRef.current = user.uid;

    let cancelled = false;
    (async () => {
      let claimedStaffInvite = false;

      // 1. Check for any pending staff/admin invite first (verified emails only)
      if (
        !isBootstrappedOwner &&
        user.emailVerified &&
        user.email &&
        (!profile || !isStaffRole(profile.role))
      ) {
        try {
          const idToken = await user.getIdToken();
          if (cancelled) return;
          const res = await fetch("/api/auth/claim-invite", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
          });
          if (res.ok) {
            const data = (await res.json()) as { claimed?: boolean };
            claimedStaffInvite = Boolean(data.claimed);
          }
        } catch {
          // Non-blocking: normal customer accounts simply have no invite
        }
      }

      if (cancelled || claimedStaffInvite || profile) return;

      // 2. Provision initial `/users/{uid}` profile doc for first-time signed-in customers
      try {
        const { db } = getFirebaseServices();
        const userRef = doc(db, COLLECTIONS.USERS, user.uid);
        const snap = await getDoc(userRef);
        if (cancelled || snap.exists()) return;

        const fallbackName =
          user.displayName?.trim() ||
          (user.email ? user.email.split("@")[0] : "") ||
          "Silangan Customer";

        await setDoc(userRef, {
          uid: user.uid,
          name: fallbackName.slice(0, 100),
          phone: "",
          ...(user.email && user.emailVerified ? { email: user.email } : {}),
          role: isBootstrappedOwner ? "admin" : "customer",
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking: user can still save profile manually from /account or /checkout
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [configured, loading, profileResolved, user, isBootstrappedOwner, profile]);

  const saveCustomerProfile = useCallback(
    async (input: SaveCustomerProfileInput, overrideUser?: User | null) => {
      if (!configured) return;
      const targetUser = overrideUser !== undefined ? overrideUser : user;
      if (!targetUser) {
        throw new Error("Please sign in to save your profile.");
      }

      const cleanName = input.name.trim().slice(0, 100);
      if (!cleanName) {
        throw new Error("Please enter your name.");
      }
      const cleanPhone = input.phone.trim().slice(0, 30);
      const cleanAddress = sanitizeSavedAddress(input.savedAddress);

      const { db } = getFirebaseServices();
      const userRef = doc(db, COLLECTIONS.USERS, targetUser.uid);
      const snap = await getDoc(userRef);

      if (snap.exists()) {
        const updatePayload: Record<string, unknown> = {
          name: cleanName,
          phone: cleanPhone,
          updatedAt: serverTimestamp(),
        };
        if (cleanAddress) {
          updatePayload.savedAddress = cleanAddress;
        }
        await updateDoc(userRef, updatePayload);
      } else {
        const ownerMatch =
          isBootstrappedOwnerEmail(targetUser.email) && targetUser.emailVerified === true;
        const createPayload: Record<string, unknown> = {
          uid: targetUser.uid,
          name: cleanName,
          phone: cleanPhone,
          ...(targetUser.email && targetUser.emailVerified ? { email: targetUser.email } : {}),
          role: ownerMatch ? "admin" : "customer",
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanAddress) {
          createPayload.savedAddress = cleanAddress;
        }
        await setDoc(userRef, createPayload);
      }
    },
    [configured, user]
  );

  async function signInWithGoogle(): Promise<User | null> {
    if (!configured) return null;
    const { auth } = getFirebaseServices();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const result = await signInWithPopup(auth, provider);
    return result.user;
  }

  async function signInWithEmail(email: string, password: string) {
    if (!configured) return;
    const { auth } = getFirebaseServices();
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }

  const hasPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === "password")
  );

  async function sendPasswordReset(email: string, continuePath?: string) {
    if (!configured) return;
    const { auth } = getFirebaseServices();
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : process.env.NEXT_PUBLIC_APP_URL || "https://silangan-fresh.cloud.run";
    let targetPath = continuePath;
    if (!targetPath) {
      if (typeof window !== "undefined") {
        if (window.location.pathname.startsWith("/delivery")) targetPath = "/delivery";
        else if (window.location.pathname.startsWith("/admin")) targetPath = "/admin";
        else targetPath = "/account";
      } else {
        targetPath = "/account";
      }
    }

    await sendPasswordResetEmail(auth, email.trim(), {
      url: `${origin}${targetPath}`,
      handleCodeInApp: false,
    });
  }

  async function linkPasswordToAccount(newPassword: string) {
    if (!configured) return;
    const { auth } = getFirebaseServices();
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error("Please sign in with Google first to set up a password.");
    }

    const credential = EmailAuthProvider.credential(currentUser.email, newPassword);
    try {
      await linkWithCredential(currentUser, credential);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code ?? "")
          : "";
      if (code === "auth/requires-recent-login") {
        const googleProvider = new GoogleAuthProvider();
        googleProvider.setCustomParameters({ login_hint: currentUser.email });
        await reauthenticateWithPopup(currentUser, googleProvider);
        await linkWithCredential(currentUser, credential);
      } else {
        throw err;
      }
    }

    await currentUser.reload();
    setUser(auth.currentUser);
    setAuthVersion((v) => v + 1);
  }

  async function signOut() {
    if (!configured) return;
    const { auth } = getFirebaseServices();
    await firebaseSignOut(auth);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role: effectiveRole,
        allowedHubTabs,
        active,
        hasPasswordProvider,
        loading,
        configured,
        signInWithGoogle,
        signInWithEmail,
        sendPasswordReset,
        linkPasswordToAccount,
        saveCustomerProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
