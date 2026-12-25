"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  LocateFixed,
  RefreshCw,
  X,
} from "lucide-react";
import type { CustomerLocationPin, DeliveryZoneId, StoreSettings } from "@/types";

interface ShareLocationFieldProps {
  location: CustomerLocationPin | null;
  onChange: (next: CustomerLocationPin | null) => void;
  onFallbackToManual?: () => void;
  compact?: boolean;
}

/**
 * Barangay Silangan East/West split runs roughly along Langka St. (~121.1345° E).
 */
export function inferSilanganWaveFromLocation(
  settings: Pick<StoreSettings, "deliveryZones">,
  loc: CustomerLocationPin
): { id: DeliveryZoneId; label: string; window: string; description: string } {
  if (loc.lng >= 121.1345) {
    return {
      id: "east",
      label: settings.deliveryZones.east.label,
      window: settings.deliveryZones.east.window,
      description: settings.deliveryZones.east.description,
    };
  }
  return {
    id: "west",
    label: settings.deliveryZones.west.label,
    window: settings.deliveryZones.west.window,
    description: settings.deliveryZones.west.description,
  };
}

export function ShareLocationField({
  location,
  onChange,
  onFallbackToManual,
  compact = false,
}: ShareLocationFieldProps) {
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  function requestCurrentLocation() {
    setGeoError(null);

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoError("GPS location is not supported on this browser. Please enter your address below.");
      onFallbackToManual?.();
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Math.round(position.coords.latitude * 1_000_000) / 1_000_000;
        const lng = Math.round(position.coords.longitude * 1_000_000) / 1_000_000;
        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : undefined;
        onChange({ lat, lng, accuracyMeters });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            "Location access was denied. Enable Location in your browser settings or type your Barangay Silangan address below."
          );
        } else if (err.code === err.TIMEOUT) {
          setGeoError(
            "Could not lock GPS signal in time. Tap retry or enter your Barangay Silangan address below."
          );
        } else {
          setGeoError(
            "Unable to detect your current location right now. Please enter your Barangay Silangan address below."
          );
        }
        onFallbackToManual?.();
      },
      {
        enableHighAccuracy: true,
        timeout: 12_000,
        maximumAge: 30_000,
      }
    );
  }

  return (
    <div className="space-y-2">
      {!location ? (
        <button
          type="button"
          onClick={requestCurrentLocation}
          disabled={locating}
          className={`flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 font-extrabold text-white shadow-xs transition hover:bg-[#0B704D] disabled:opacity-70 ${
            compact ? "min-h-11 py-2.5 text-xs" : "min-h-12 py-3 text-sm"
          }`}
        >
          {locating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Getting your exact GPS pin…
            </>
          ) : (
            <>
              <LocateFixed className="h-4 w-4" />
              Share My Current Location (Fastest)
            </>
          )}
        </button>
      ) : (
        <div className="rounded-xl border border-[#0F8A5F]/35 bg-[#E8F6F0]/75 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#0F8A5F]">
                  Delivery Pin Shared
                  {location.accuracyMeters !== undefined && (
                    <span className="ml-1.5 font-semibold text-[#1F2421]/75 tabular-nums">
                      (±{location.accuracyMeters}m)
                    </span>
                  )}
                </p>
                <p className="mt-0.5 truncate text-[11px] font-semibold text-[#1F2421] tabular-nums">
                  {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#0F8A5F]/30 bg-white px-2 text-[11px] font-bold text-[#0F8A5F] hover:bg-[#0F8A5F] hover:text-white"
              >
                Pin
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={requestCurrentLocation}
                disabled={locating}
                aria-label="Refresh GPS location"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E7E2D9] bg-white text-[#525B56] hover:text-[#0F8A5F]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${locating ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => onChange(null)}
                aria-label="Remove pinned location"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E7E2D9] bg-white text-[#525B56] hover:text-red-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {geoError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900"
        >
          {geoError}
        </div>
      )}
    </div>
  );
}
