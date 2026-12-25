"use client";

import { useState, type FormEvent } from "react";
import { Bell, CheckCircle2, LogIn, X } from "lucide-react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { useAuth } from "@/components/auth/AuthProvider";
import { getFirebaseServices } from "@/lib/firebase/client";
import { COLLECTIONS } from "@/lib/firebase/collections";

interface WaitlistModalProps {
  dishId: string;
  dishName: string;
  isDemoMode: boolean;
  onClose: () => void;
}

export function WaitlistModal({ dishId, dishName, isDemoMode, onClose }: WaitlistModalProps) {
  const { user, profile, configured, signInWithGoogle } = useAuth();
  const [name, setName] = useState(profile?.name ?? user?.displayName ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !phone.trim()) {
      setError("Please enter your name and mobile number.");
      return;
    }

    setSubmitting(true);
    try {
      if (!configured || isDemoMode || !user) {
        // Store locally when running in offline/demo preview without Firebase credentials
        window.localStorage.setItem(
          `silangan_waitlist_${dishId}`,
          JSON.stringify({ dishId, dishName, name: name.trim(), phone: phone.trim() })
        );
        setSaved(true);
        return;
      }

      const { db } = getFirebaseServices();
      const entryId = `${user.uid}_${dishId}`;
      await setDoc(doc(db, COLLECTIONS.WAITLIST_RTE, entryId), {
        id: entryId,
        customerUid: user.uid,
        dishId,
        dishName,
        name: name.trim(),
        phone: phone.trim(),
        createdAt: serverTimestamp(),
      });
      setSaved(true);
    } catch {
      setError("Could not join the waitlist right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Notify me for ${dishName} Ready-to-Eat`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-[#C24914]">
            <Bell className="h-5 w-5" />
            <h3 className="text-base font-bold text-[#1F2421]">Notify Me — RTE Launch</h3>
          </div>
          <button
            type="button"
            aria-label="Close waitlist modal"
            onClick={onClose}
            className="rounded-lg p-1 text-[#525B56] hover:bg-[#FAF8F5]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {saved ? (
          <div className="py-5 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-[#0F8A5F]" />
            <p className="mt-3 text-base font-bold text-[#1F2421]">You&apos;re on the list!</p>
            <p className="mt-1 text-sm text-[#525B56]">
              We&apos;ll SMS <strong>{phone}</strong> as soon as{" "}
              <strong>{dishName} (Ready-to-Eat)</strong> launches in Barangay Silangan.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 min-h-12 w-full rounded-xl bg-[#0F8A5F] px-4 py-3 text-sm font-bold text-white"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
            <p className="text-xs leading-relaxed text-[#525B56]">
              Get first dibs when <strong>{dishName}</strong> cooked boil-in-bag pouches open for
              preorder.
            </p>

            {configured && !isDemoMode && !user && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-4 py-2 text-xs font-semibold text-[#0F8A5F]"
              >
                <LogIn className="h-4 w-4" />
                Sign in with Google to save to your account
              </button>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2421]">Your Name</label>
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Maria Santos"
                className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1F2421] outline-none focus:border-[#C24914]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2421]">
                Mobile Number (SMS alert)
              </label>
              <input
                type="tel"
                required
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0917 123 4567"
                className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1F2421] tabular-nums outline-none focus:border-[#C24914]"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs font-semibold text-[#C24914]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 w-full rounded-xl bg-[#C24914] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#A63D10] disabled:opacity-60"
            >
              {submitting ? "Saving…" : "Notify Me When Available"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
