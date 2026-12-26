"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import {
  configureFirebaseClient,
  getFirebaseServices,
  isFirebaseConfigured,
  type ClientFirebaseConfig,
} from "@/lib/firebase/client";
import { isBootstrappedOwnerEmail } from "@/lib/admin-emails";
import { COLLECTIONS } from "@/lib/firebase/collections";
import type { UserProfile, UserRole } from "@/types";

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  role: UserRole;
  active: boolean;
  loading: boolean;
  configured: boolean;
  signInWithGoogle: () => Promise<User | null>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  profile: null,
  role: "customer",
  active: true,
  loading: true,
  configured: false,
  signInWithGoogle: async () => null,
  signInWithEmail: async () => {},
  sendPasswordReset: async () => {},
  signOut: async () => {},
});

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
  const [claimRole, setClaimRole] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState<boolean>(configured);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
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
        setLoading(false);
        return;
      }

      try {
        const tokenResult = await firebaseUser.getIdTokenResult();
        const roleFromClaim = tokenResult.claims.role;
        if (roleFromClaim === "admin" || roleFromClaim === "rider" || roleFromClaim === "customer") {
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
          setLoading(false);
        },
        () => {
          setProfile(null);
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
      : profile?.role ?? claimRole ?? "customer";

  const active = isBootstrappedOwner ? true : profile ? profile.active : true;

  // Automatically claim any pending staff/admin invite for verified emails
  useEffect(() => {
    if (!configured || loading || !user) return;
    if (isBootstrappedOwner || !user.emailVerified || !user.email) return;
    if (profile && (profile.role === "admin" || profile.role === "rider")) return;

    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        if (cancelled) return;
        await fetch("/api/auth/claim-invite", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
      } catch {
        // Non-blocking: normal customer accounts simply have no invite
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [configured, loading, user, isBootstrappedOwner, profile]);

  async function signInWithGoogle(): Promise<User | null> {
    if (!configured) return null;
    const { auth } = getFirebaseServices();
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    return result.user;
  }

  async function signInWithEmail(email: string, password: string) {
    if (!configured) return;
    const { auth } = getFirebaseServices();
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }

  async function sendPasswordReset(email: string) {
    if (!configured) return;
    const { auth } = getFirebaseServices();
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : process.env.NEXT_PUBLIC_APP_URL || "https://silangan-fresh.cloud.run";
    const currentPath =
      typeof window !== "undefined" &&
      (window.location.pathname.startsWith("/delivery") ||
        window.location.pathname.startsWith("/admin"))
        ? window.location.pathname
        : "/admin";

    await sendPasswordResetEmail(auth, email.trim(), {
      url: `${origin}${currentPath}`,
      handleCodeInApp: false,
    });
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
        active,
        loading,
        configured,
        signInWithGoogle,
        signInWithEmail,
        sendPasswordReset,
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
