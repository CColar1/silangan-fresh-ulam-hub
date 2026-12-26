"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  LogIn,
  LogOut,
  MapPin,
  PackageSearch,
  Phone,
  Save,
  ShieldCheck,
  Store,
  User,
  UserRoundCheck,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  inferSilanganWaveFromLocation,
  ShareLocationField,
} from "@/components/checkout/ShareLocationField";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { formatAuthError } from "@/lib/auth-errors";
import type { CustomerLocationPin } from "@/types";

export function CustomerAccountClient() {
  const { settings } = useStorefrontData();
  const {
    user,
    profile,
    role,
    loading,
    configured,
    signInWithGoogle,
    saveCustomerProfile,
    signOut,
  } = useAuth();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [houseAddress, setHouseAddress] = useState("");
  const [subdivision, setSubdivision] = useState("");
  const [landmarkNotes, setLandmarkNotes] = useState("");
  const [location, setLocation] = useState<CustomerLocationPin | null>(null);

  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [hydratedUid, setHydratedUid] = useState<string | null>(null);

  // Sync form fields once profile loads for the active user
  useEffect(() => {
    if (!user) {
      setHydratedUid(null);
      setName("");
      setPhone("");
      setHouseAddress("");
      setSubdivision("");
      setLandmarkNotes("");
      setLocation(null);
      return;
    }

    if (hydratedUid !== user.uid || profile) {
      setName(profile?.name || user.displayName || "");
      setPhone(profile?.phone || "");
      setHouseAddress(profile?.savedAddress?.houseAddress || "");
      setSubdivision(profile?.savedAddress?.subdivision || "");
      setLandmarkNotes(profile?.savedAddress?.landmarkNotes || "");
      setLocation(profile?.savedAddress?.location ?? null);
      setHydratedUid(user.uid);
    }
  }, [user, profile, hydratedUid]);

  const inferredZone = useMemo(() => {
    if (subdivision) {
      if (settings.deliveryZones.east.subdivisions.includes(subdivision)) {
        return settings.deliveryZones.east;
      }
      if (settings.deliveryZones.west.subdivisions.includes(subdivision)) {
        return settings.deliveryZones.west;
      }
    }
    if (location) {
      return inferSilanganWaveFromLocation(settings, location);
    }
    return null;
  }, [settings, subdivision, location]);

  async function handleGoogleSignIn() {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    setAuthError(null);
    setSaveSuccess(null);
    setSaveError(null);
    setAuthBusy(true);
    try {
      await signOut();
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName) {
      setSaveError("Please enter your full name.");
      return;
    }
    if (trimmedPhone && !/^[0-9+\-\s()]{7,20}$/.test(trimmedPhone)) {
      setSaveError("Please enter a valid mobile number (e.g. 0917 123 4567).");
      return;
    }

    setSaving(true);
    try {
      await saveCustomerProfile({
        name: trimmedName,
        phone: trimmedPhone,
        savedAddress: {
          houseAddress: houseAddress.trim(),
          subdivision,
          landmarkNotes: landmarkNotes.trim(),
          ...(location ? { location } : {}),
        },
      });
      setSaveSuccess("Profile saved! Future checkouts will automatically pre-fill your details.");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not save profile right now. Please retry."
      );
    } finally {
      setSaving(false);
    }
  }

  const initials = (profile?.name || user?.displayName || user?.email || "S")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <main className="mx-auto min-h-screen max-w-2xl space-y-4 px-4 py-5 pb-16">
      {/* Top Nav */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-[#1F2421] hover:text-[#0F8A5F]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Menu
        </Link>
        <Link
          href="/track"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 text-xs font-bold text-[#1F2421] hover:border-[#0F8A5F]"
        >
          <PackageSearch className="h-3.5 w-3.5 text-[#0F8A5F]" />
          My Orders
        </Link>
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-44 animate-pulse rounded-2xl border border-[#E7E2D9] bg-white" />
          <div className="h-64 animate-pulse rounded-2xl border border-[#E7E2D9] bg-white" />
        </div>
      ) : !configured ? (
        <section className="rounded-2xl border border-[#E7E2D9] bg-white p-6 text-center shadow-xs">
          <p className="text-sm font-bold text-[#1F2421]">Preview Mode</p>
          <p className="mt-1 text-xs text-[#525B56]">
            Customer sign-in activates once Firebase authentication is configured.
          </p>
        </section>
      ) : !user ? (
        /* Signed-Out Customer Sign-In View */
        <section className="space-y-5 rounded-3xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E8F6F0] text-[#0F8A5F]">
              <UserRoundCheck className="h-6 w-6" />
            </span>
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0F8A5F]">
                {settings.businessName} Account
              </p>
              <h1 className="mt-0.5 text-xl font-extrabold text-[#1F2421]">
                Sign In or Create Account
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-[#525B56]">
                Use your Google account for faster 1-tap checkout and live order tracking synced
                across all your devices.
              </p>
            </div>
          </div>

          <div className="grid gap-2.5 rounded-2xl bg-[#FAF8F5] p-4 text-xs text-[#1F2421]">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
              <span>
                <strong>Faster Repeat Checkout:</strong> Save your mobile number, Barangay Silangan
                address, and GPS pin once.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <PackageSearch className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
              <span>
                <strong>Synced Live Order History:</strong> Track all your morning deliveries from
                any phone or browser.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
              <span>
                <strong>Private &amp; Isolated:</strong> Only your account&apos;s orders appear here
                — never mixed with guest checkouts.
              </span>
            </div>
          </div>

          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C24914]/30 bg-[#FCEEE8] px-3.5 py-2.5 text-xs font-bold text-[#C24914]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={authBusy}
            onClick={() => void handleGoogleSignIn()}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#0B6F4C] disabled:opacity-55"
          >
            <LogIn className="h-4 w-4" />
            {authBusy ? "Opening Google Sign-In…" : "Continue with Google"}
          </button>

          <div className="border-t border-[#E7E2D9] pt-4 text-center">
            <p className="text-xs text-[#525B56]">Prefer not to create an account?</p>
            <Link
              href="/track"
              className="mt-1 inline-flex items-center gap-1 text-xs font-extrabold text-[#C24914] hover:underline"
            >
              Track guest orders saved on this device →
            </Link>
          </div>
        </section>
      ) : (
        /* Signed-In Customer Profile View */
        <>
          <header className="space-y-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={profile?.name || user.displayName || "Profile"}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-2xl border border-[#0F8A5F]/25 object-cover"
                  />
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0F8A5F] text-lg font-extrabold text-white">
                    {initials}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h1 className="truncate text-base font-extrabold text-[#1F2421]">
                      {profile?.name || user.displayName || "Silangan Customer"}
                    </h1>
                    {role !== "customer" && (
                      <span className="rounded-full bg-[#FCEEE8] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#C24914]">
                        {role}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs font-medium text-[#525B56]">
                    {user.email || "Signed-in account"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignOut()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 text-xs font-bold text-[#525B56] transition hover:border-[#C24914] hover:text-[#C24914] disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>

            {/* Staff Quick Links (only shown for authorized Admins/Riders) */}
            {(role === "admin" || role === "rider") && (
              <div className="flex flex-wrap gap-2 border-t border-[#E7E2D9] pt-3">
                {role === "admin" && (
                  <Link
                    href="/admin"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#FCEEE8] px-3 text-xs font-extrabold text-[#C24914]"
                  >
                    <Store className="h-3.5 w-3.5" />
                    Owner Merchant Hub
                  </Link>
                )}
                <Link
                  href="/delivery"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#E8F6F0] px-3 text-xs font-extrabold text-[#0F8A5F]"
                >
                  <Bike className="h-3.5 w-3.5" />
                  Rider Portal
                </Link>
              </div>
            )}
          </header>

          {/* Saved Delivery Profile Form */}
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="space-y-4 rounded-2xl border border-[#E7E2D9] bg-white p-5 shadow-xs"
          >
            <div>
              <h2 className="text-base font-extrabold text-[#1F2421]">
                Saved Delivery Profile
              </h2>
              <p className="mt-0.5 text-xs text-[#525B56]">
                Used to automatically pre-fill your Barangay Silangan checkout details.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="profile-name"
                  className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#1F2421]"
                >
                  <User className="h-3.5 w-3.5 text-[#0F8A5F]" />
                  Full Name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Juan Dela Cruz"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0F8A5F]"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-phone"
                  className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#1F2421]"
                >
                  <Phone className="h-3.5 w-3.5 text-[#0F8A5F]" />
                  Mobile Number
                </label>
                <input
                  id="profile-phone"
                  type="tel"
                  maxLength={30}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0917 123 4567"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0F8A5F]"
                />
              </div>
            </div>

            <ShareLocationField
              location={location}
              onChange={setLocation}
            />

            <div className="space-y-3 border-t border-[#E7E2D9] pt-3">
              <p className="text-xs font-extrabold text-[#1F2421]">
                Default Address (Optional if GPS Pin is saved)
              </p>

              <div>
                <label
                  htmlFor="profile-subdivision"
                  className="mb-1 block text-xs font-bold text-[#525B56]"
                >
                  Barangay Silangan Subdivision / Area
                </label>
                <select
                  id="profile-subdivision"
                  value={subdivision}
                  onChange={(e) => setSubdivision(e.target.value)}
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0F8A5F]"
                >
                  <option value="">Select subdivision or area…</option>
                  <optgroup label={`Wave 1 — East (${settings.deliveryZones.east.window})`}>
                    {settings.deliveryZones.east.subdivisions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={`Wave 2 — West (${settings.deliveryZones.west.window})`}>
                    {settings.deliveryZones.west.subdivisions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <label
                  htmlFor="profile-house"
                  className="mb-1 block text-xs font-bold text-[#525B56]"
                >
                  House / Blk &amp; Lot / Street
                </label>
                <input
                  id="profile-house"
                  type="text"
                  maxLength={200}
                  value={houseAddress}
                  onChange={(e) => setHouseAddress(e.target.value)}
                  placeholder="Blk 4 Lot 12, Sampaguita St."
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0F8A5F]"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-landmark"
                  className="mb-1 block text-xs font-bold text-[#525B56]"
                >
                  Gate Color / Landmark Notes
                </label>
                <input
                  id="profile-landmark"
                  type="text"
                  maxLength={300}
                  value={landmarkNotes}
                  onChange={(e) => setLandmarkNotes(e.target.value)}
                  placeholder="Green gate beside sari-sari store, leave with guard"
                  className="w-full rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0F8A5F]"
                />
              </div>
            </div>

            {inferredZone && (
              <div className="rounded-xl border border-[#0F8A5F]/25 bg-[#E8F6F0]/70 px-3.5 py-2.5 text-xs font-bold text-[#0F8A5F] tabular-nums">
                Assigned Morning Wave: {inferredZone.label} ({inferredZone.window})
              </div>
            )}

            {saveError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#991B1B]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {saveSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#0F8A5F]/30 bg-[#E8F6F0] px-3.5 py-2.5 text-xs font-bold text-[#0F8A5F]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{saveSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#0B6F4C] disabled:opacity-55"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving Profile…" : "Save Profile Details"}
            </button>
          </form>

          {/* Quick Order History Card */}
          <Link
            href="/track"
            className="flex items-center justify-between gap-3 rounded-2xl border border-[#E7E2D9] bg-white p-4 shadow-xs transition hover:border-[#0F8A5F]"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6F0] text-[#0F8A5F]">
                <PackageSearch className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-[#1F2421]">View My Orders &amp; Status</p>
                <p className="text-xs text-[#525B56]">
                  Live 5-step progress tracker for all orders on this account
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-xl bg-[#FAF8F5] px-3 py-1.5 text-xs font-extrabold text-[#0F8A5F]">
              Open →
            </span>
          </Link>
        </>
      )}
    </main>
  );
}
