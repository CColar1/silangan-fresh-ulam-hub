"use client";

import { useMemo, useState } from "react";
import {
  Bell,
  Check,
  Flame,
  Lock,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Thermometer,
  Waves,
} from "lucide-react";
import { useCart } from "@/components/cart/CartProvider";
import { computeRtcUnitPricing, formatPhp } from "@/lib/pricing";
import type { DishMode, MenuItem, ReheatMethod } from "@/types";
import { WaitlistModal } from "./WaitlistModal";

interface DualModeDishCardProps {
  dish: MenuItem;
  forcedMode?: DishMode | null;
  isDemoMode: boolean;
}

const REHEAT_META: Record<ReheatMethod, { label: string; icon: typeof Waves }> = {
  boil_5_8m: { label: "Boil 5–8m", icon: Waves },
  microwave_2m: { label: "Microwave 2m", icon: Thermometer },
  pan_reheat: { label: "Pan Reheat", icon: Flame },
};

export function DualModeDishCard({ dish, forcedMode, isDemoMode }: DualModeDishCardProps) {
  const { addItem } = useCart();
  const [selectedMode, setSelectedMode] = useState<DishMode>(forcedMode ?? "rtc");
  const mode: DishMode = forcedMode ?? selectedMode;

  const [qty, setQty] = useState<number>(1);
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [justAdded, setJustAdded] = useState(false);
  const [showWaitlist, setShowWaitlist] = useState(false);

  const rtcPricing = useMemo(
    () => computeRtcUnitPricing(dish, excludedIds),
    [dish, excludedIds]
  );

  const selectedAddOns = useMemo(() => {
    const idSet = new Set(selectedAddOnIds);
    return dish.modes.rte.addOns.filter((a) => idSet.has(a.id));
  }, [dish.modes.rte.addOns, selectedAddOnIds]);

  const addOnsTotalPerUnit = useMemo(
    () => selectedAddOns.reduce((sum, a) => sum + a.price, 0),
    [selectedAddOns]
  );

  const activeModeStatus = mode === "rtc" ? dish.modes.rtc.status : dish.modes.rte.status;
  const maxSlots =
    mode === "rtc" ? dish.modes.rtc.remainingPieceSlots : dish.modes.rte.remainingPackSlots;
  const clampedQty = maxSlots > 0 ? Math.min(qty, maxSlots) : 1;

  const lineTotal =
    mode === "rtc"
      ? rtcPricing.unitPrice * clampedQty
      : (dish.modes.rte.pricePerPack + addOnsTotalPerUnit) * clampedQty;

  function toggleExcludedIngredient(ingredientId: string) {
    setExcludedIds((prev) =>
      prev.includes(ingredientId)
        ? prev.filter((id) => id !== ingredientId)
        : [...prev, ingredientId]
    );
  }

  function toggleAddOn(addOnId: string) {
    setSelectedAddOnIds((prev) =>
      prev.includes(addOnId) ? prev.filter((id) => id !== addOnId) : [...prev, addOnId]
    );
  }

  function handleAddToBasket() {
    if (activeModeStatus !== "active" || maxSlots <= 0) return;

    if (mode === "rtc") {
      addItem({
        dishId: dish.id,
        dishName: dish.name,
        mode: "rtc",
        qty: clampedQty,
        baseUnitPrice: rtcPricing.basePrice,
        pantrySavingsPerUnit: rtcPricing.pantrySavings,
        unitPrice: rtcPricing.unitPrice,
        excludedIngredientIds: excludedIds,
        excludedLabels: rtcPricing.excludedLabels,
        addOnIds: [],
        addOnLabels: [],
        addOnsTotalPerUnit: 0,
        maxSlots,
        photoUrl: dish.photoRtcUrl,
      });
    } else {
      addItem({
        dishId: dish.id,
        dishName: dish.name,
        mode: "rte",
        qty: clampedQty,
        baseUnitPrice: dish.modes.rte.pricePerPack,
        pantrySavingsPerUnit: 0,
        unitPrice: dish.modes.rte.pricePerPack,
        excludedIngredientIds: [],
        excludedLabels: [],
        addOnIds: selectedAddOns.map((a) => a.id),
        addOnLabels: selectedAddOns.map((a) => a.name),
        addOnsTotalPerUnit,
        maxSlots,
        photoUrl: dish.photoRteUrl,
      });
    }

    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1600);
  }

  const photoUrl = mode === "rtc" ? dish.photoRtcUrl : dish.photoRteUrl;

  return (
    <>
      <article className="overflow-hidden rounded-2xl border border-[#E7E2D9] bg-white shadow-xs transition hover:border-[#0F8A5F]/40">
        {/* Dish Vacuum-Sealed Pouch Photo */}
        <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#FAF8F5]">
          <img
            src={photoUrl}
            alt={`${dish.name} — ${mode === "rtc" ? "Raw & Vacuum-Sealed" : "Cooked & Vacuum-Sealed"}`}
            className="h-full w-full object-cover"
            loading="lazy"
          />
          <span
            className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold text-white shadow-xs ${
              mode === "rtc" ? "bg-[#0F8A5F]" : "bg-[#C24914]"
            }`}
          >
            {mode === "rtc" ? "Raw & Vacuum-Sealed" : "Cooked & Vacuum-Sealed"}
          </span>

          {activeModeStatus === "active" && (
            <span className="absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-[#1F2421] shadow-xs tabular-nums">
              {maxSlots} {mode === "rtc" ? "pcs" : "packs"} left
            </span>
          )}
          {activeModeStatus === "coming_soon" && (
            <span className="absolute right-3 top-3 rounded-full bg-[#1F2421]/90 px-2.5 py-1 text-xs font-bold text-white">
              Phase 2 • Coming Soon
            </span>
          )}
          {activeModeStatus === "sold_out" && (
            <span className="absolute right-3 top-3 rounded-full bg-[#991B1B] px-2.5 py-1 text-xs font-bold text-white">
              Sold Out Tonight
            </span>
          )}
        </div>

        <div className="space-y-4 p-4">
          {/* Title & Serving Meta */}
          <div>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-extrabold leading-snug text-[#1F2421]">{dish.name}</h2>
              <span className="shrink-0 text-right text-base font-extrabold text-[#1F2421] tabular-nums">
                {formatPhp(mode === "rtc" ? rtcPricing.unitPrice : dish.modes.rte.pricePerPack)}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[#0F8A5F] tabular-nums">
              {dish.baseUnit} • {dish.servingNote}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#525B56]">{dish.description}</p>
          </div>

          {/* Inline Segmented Mode Toggle */}
          {!forcedMode && (
            <div
              role="tablist"
              aria-label={`Fulfillment mode for ${dish.name}`}
              className="grid grid-cols-2 rounded-xl bg-[#FAF8F5] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "rtc"}
                onClick={() => {
                  setSelectedMode("rtc");
                  setQty(1);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  mode === "rtc"
                    ? "bg-[#0F8A5F] text-white shadow-xs"
                    : "text-[#525B56] hover:text-[#1F2421]"
                }`}
              >
                Ready-to-Cook
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "rte"}
                onClick={() => {
                  setSelectedMode("rte");
                  setQty(1);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  mode === "rte"
                    ? "bg-[#C24914] text-white shadow-xs"
                    : "text-[#525B56] hover:text-[#1F2421]"
                }`}
              >
                Ready-to-Eat
              </button>
            </div>
          )}

          {/* RTC Mode: Interactive Pantry Exclusions */}
          {mode === "rtc" && (
            <div className="space-y-2.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#1F2421]">
                  Uncheck pantry items you have to save
                </p>
                {rtcPricing.pantrySavings > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F6F0] px-2 py-0.5 text-[11px] font-bold text-[#0F8A5F] tabular-nums">
                    <Sparkles className="h-3 w-3" />
                    Save {formatPhp(rtcPricing.pantrySavings)}
                  </span>
                )}
              </div>

              <ul className="space-y-1.5">
                {dish.ingredients.map((ing) => {
                  const isExcluded = excludedIds.includes(ing.ingredientId);
                  if (!ing.removable) {
                    return (
                      <li
                        key={ing.ingredientId}
                        className="flex items-center justify-between rounded-lg bg-white px-2.5 py-2 text-xs text-[#1F2421]"
                      >
                        <span className="flex items-center gap-2 font-semibold">
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                          {ing.label}
                        </span>
                        <span className="text-[11px] font-medium text-[#525B56]">Core protein</span>
                      </li>
                    );
                  }

                  return (
                    <li key={ing.ingredientId}>
                      <label className="flex cursor-pointer items-center justify-between rounded-lg bg-white px-2.5 py-2 text-xs transition hover:bg-[#E8F6F0]/40">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={!isExcluded}
                            onChange={() => toggleExcludedIngredient(ing.ingredientId)}
                            className="h-4 w-4 rounded accent-[#0F8A5F]"
                          />
                          <span
                            className={
                              isExcluded ? "text-[#525B56] line-through" : "font-medium text-[#1F2421]"
                            }
                          >
                            {ing.label}
                          </span>
                        </span>
                        <span
                          className={`text-[11px] font-bold tabular-nums ${
                            isExcluded ? "text-[#0F8A5F]" : "text-[#525B56]"
                          }`}
                        >
                          {isExcluded ? `-${formatPhp(ing.deductionPrice)}` : `Opt -${formatPhp(ing.deductionPrice)}`}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <p className="pt-1 text-[11px] font-medium text-[#525B56] tabular-nums">
                Base price <strong className="text-[#1F2421]">{formatPhp(rtcPricing.basePrice)}</strong>{" "}
                • Saved{" "}
                <strong className="text-[#0F8A5F]">{formatPhp(rtcPricing.pantrySavings)}</strong> on
                pantry exclusions
              </p>
            </div>
          )}

          {/* RTE Mode: Reheat Icons + Add-Ons */}
          {mode === "rte" && (
            <div className="space-y-3 rounded-xl border border-[#C24914]/20 bg-[#FCEEE8]/50 p-3">
              <div className="flex flex-wrap gap-2">
                {dish.modes.rte.reheatMethods.map((method) => {
                  const meta = REHEAT_META[method];
                  const Icon = meta.icon;
                  return (
                    <span
                      key={method}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#C24914]"
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {meta.label}
                    </span>
                  );
                })}
              </div>

              {dish.modes.rte.addOns.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#1F2421]">Optional Add-Ons</p>
                  {dish.modes.rte.addOns.map((addOn) => {
                    const checked = selectedAddOnIds.includes(addOn.id);
                    return (
                      <label
                        key={addOn.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg bg-white px-2.5 py-2 text-xs"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleAddOn(addOn.id)}
                            className="h-4 w-4 rounded accent-[#C24914]"
                          />
                          <span className="font-medium text-[#1F2421]">
                            {addOn.name}{" "}
                            <span className="text-[#525B56]">({addOn.unitLabel})</span>
                          </span>
                        </span>
                        <span className="font-bold text-[#C24914] tabular-nums">
                          +{formatPhp(addOn.price)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Action Row: Quantity Stepper + Add to Basket OR Notify Me */}
          {activeModeStatus === "coming_soon" ? (
            <button
              type="button"
              onClick={() => setShowWaitlist(true)}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C24914] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#A63D10]"
            >
              <Bell className="h-4 w-4" />
              Notify Me When Available
            </button>
          ) : activeModeStatus === "sold_out" || maxSlots <= 0 ? (
            <button
              type="button"
              disabled
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#E7E2D9] px-4 py-3 text-sm font-bold text-[#525B56]"
            >
              Sold Out for Next Morning
            </button>
          ) : (
            <div className="flex items-center gap-2.5">
              <div className="flex items-center rounded-xl border border-[#E7E2D9] bg-[#FAF8F5]">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="flex h-12 w-10 items-center justify-center text-[#1F2421]"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-10 text-center text-sm font-bold text-[#1F2421] tabular-nums">
                  {clampedQty} {mode === "rtc" ? (clampedQty === 1 ? "pc" : "pcs") : "pk"}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setQty((q) => Math.min(maxSlots, q + 1))}
                  className="flex h-12 w-10 items-center justify-center text-[#1F2421]"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleAddToBasket}
                className={`inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold text-white transition tabular-nums ${
                  justAdded
                    ? "bg-[#0B6F4C]"
                    : mode === "rtc"
                      ? "bg-[#0F8A5F] hover:bg-[#0B6F4C]"
                      : "bg-[#C24914] hover:bg-[#A63D10]"
                }`}
              >
                {justAdded ? (
                  <>
                    <Check className="h-4 w-4" />
                    Added!
                  </>
                ) : (
                  <>
                    <ShoppingBag className="h-4 w-4" />
                    Add to Basket • {formatPhp(lineTotal)}
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </article>

      {showWaitlist && (
        <WaitlistModal
          dishId={dish.id}
          dishName={dish.name}
          isDemoMode={isDemoMode}
          onClose={() => setShowWaitlist(false)}
        />
      )}
    </>
  );
}
