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
    user?.email === "colarchrslie@gmail.com" && user?.emailVerified === true;

  const effectiveRole: UserRole = isBootstrappedOwner
    ? "admin"
    : profile?.active === false
      ? "customer"
      : profile?.role ?? claimRole ?? "customer";

  const active = isBootstrappedOwner ? true : profile ? profile.active : true;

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
    await sendPasswordResetEmail(auth, email.trim());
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
