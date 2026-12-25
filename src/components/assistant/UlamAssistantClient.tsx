"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, ShoppingBag, Sparkles } from "lucide-react";
import type { ActionEvent } from "@openuidev/react-lang";
import {
  AgentInterface,
  useThread,
  useThreadList,
  type ConversationStarterProps,
} from "@openuidev/react-ui";
import { useCart } from "@/components/cart/CartProvider";
import { ExternalAiPlannerButton } from "@/components/storefront/ExternalAiPlannerButton";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import {
  createPersistentAssistantLLM,
  getLastActiveThreadId,
  localAssistantStorage,
  saveThreadMessages,
  setLastActiveThreadId,
} from "@/lib/assistant/local-storage";
import { library } from "@/lib/openui";
import { computeRtcUnitPricing, formatPhp } from "@/lib/pricing";

const llm = createPersistentAssistantLLM();

const STARTERS: ConversationStarterProps[] = [
  {
    displayText: "Plan a ₱500 family ulam budget",
    prompt:
      "Plan a ₱500 ulam budget for a family of 4 using Ready-to-Cook kits. I already have garlic and red onion at home—show my pantry savings.",
  },
  {
    displayText: "Compare Ready-to-Cook vs Ready-to-Eat",
    prompt:
      "Compare Ready-to-Cook vs Ready-to-Eat options on the Silangan Fresh menu, including prices, reheating methods, and which ones are active now.",
  },
  {
    displayText: "Check my Barangay Silangan delivery wave",
    prompt:
      "Which morning delivery wave covers Woodland Hills Subdivision and Langka St., and what time is the nightly cutoff?",
  },
  {
    displayText: "Show today's menu & pantry savings",
    prompt:
      "Show all dishes currently on today's Silangan Fresh menu with remaining daily slots and maximum pantry exclusion savings.",
  },
];

/**
 * Restores the customer's most recent active chat thread when navigating back
 * from the storefront or checkout, and keeps thread messages synced locally.
 */
function ThreadPersistenceSync({
  sendPromptRef,
}: {
  sendPromptRef: React.MutableRefObject<((text: string) => void) | null>;
}) {
  const { threads, isLoadingThreads, selectedThreadId, selectThread } = useThreadList();
  const { messages, isRunning, processMessage } = useThread();
  const hasRestoredRef = useRef(false);
  const prevSelectedIdRef = useRef<string | null>(null);

  useEffect(() => {
    sendPromptRef.current = (text: string) => {
      void processMessage({ role: "user", content: text });
    };
    return () => {
      sendPromptRef.current = null;
    };
  }, [processMessage, sendPromptRef]);

  // Restore last active thread once after threads load on mount
  useEffect(() => {
    if (hasRestoredRef.current || isLoadingThreads) return;
    hasRestoredRef.current = true;
    if (selectedThreadId || threads.length === 0) return;

    const lastId = getLastActiveThreadId();
    if (lastId && threads.some((t) => t.id === lastId)) {
      selectThread(lastId);
    }
  }, [isLoadingThreads, threads, selectedThreadId, selectThread]);

  // Keep active thread pointer updated as user switches threads or taps New Chat
  useEffect(() => {
    if (selectedThreadId) {
      setLastActiveThreadId(selectedThreadId);
    } else if (prevSelectedIdRef.current !== null) {
      // User explicitly switched from an active thread back to New Chat
      setLastActiveThreadId(null);
    }
    prevSelectedIdRef.current = selectedThreadId;
  }, [selectedThreadId]);

  // Persist completed turns cleanly whenever streaming finishes
  useEffect(() => {
    if (!selectedThreadId || isRunning || messages.length === 0) return;
    saveThreadMessages(selectedThreadId, messages);
  }, [selectedThreadId, isRunning, messages]);

  return null;
}

export function UlamAssistantClient() {
  const { settings, menuItems } = useStorefrontData();
  const { addItem, totalItemsCount, subtotal } = useCart();
  const [basketToast, setBasketToast] = useState<string | null>(null);
  const sendPromptRef = useRef<((text: string) => void) | null>(null);

  const handleCustomAction = useCallback(
    (event: ActionEvent) => {
      if (event.type !== "AddToBasket") return;

      const params = (event.params ?? {}) as Record<string, unknown>;
      const dishId = typeof params.dishId === "string" ? params.dishId.trim() : "";
      const mode = params.mode === "rte" ? "rte" : "rtc";
      const rawQty = Number(params.qty ?? 1);
      const qty = Number.isFinite(rawQty) ? Math.max(1, Math.min(20, Math.round(rawQty))) : 1;
      const excludedCsv =
        typeof params.excludedIngredientIdsCsv === "string"
          ? params.excludedIngredientIdsCsv
          : "";
      const excludedIngredientIds = excludedCsv
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const dish = menuItems.find((item) => item.id === dishId);
      if (!dish) {
        setBasketToast("Could not find that dish in today's catalog.");
        return;
      }

      if (mode === "rtc") {
        if (dish.modes.rtc.status !== "active" || dish.modes.rtc.remainingPieceSlots <= 0) {
          setBasketToast(`${dish.name} (RTC) is currently unavailable.`);
          return;
        }
        const pricing = computeRtcUnitPricing(dish, excludedIngredientIds);
        addItem({
          dishId: dish.id,
          dishName: dish.name,
          mode: "rtc",
          qty,
          baseUnitPrice: pricing.basePrice,
          pantrySavingsPerUnit: pricing.pantrySavings,
          unitPrice: pricing.unitPrice,
          excludedIngredientIds,
          excludedLabels: pricing.excludedLabels,
          addOnIds: [],
          addOnLabels: [],
          addOnsTotalPerUnit: 0,
          maxSlots: dish.modes.rtc.remainingPieceSlots,
          photoUrl: dish.photoRtcUrl,
        });
        const savedNote =
          pricing.pantrySavings > 0
            ? ` (saved ${formatPhp(pricing.pantrySavings * qty)} on pantry items)`
            : "";
        setBasketToast(`Added ${qty}× ${dish.name} RTC${savedNote} to your basket.`);
      } else {
        if (dish.modes.rte.status !== "active" || dish.modes.rte.remainingPackSlots <= 0) {
          setBasketToast(
            `${dish.name} (RTE) is currently Coming Soon — tap Notify Me on the storefront.`
          );
          return;
        }
        addItem({
          dishId: dish.id,
          dishName: dish.name,
          mode: "rte",
          qty,
          baseUnitPrice: dish.modes.rte.pricePerPack,
          pantrySavingsPerUnit: 0,
          unitPrice: dish.modes.rte.pricePerPack,
          excludedIngredientIds: [],
          excludedLabels: [],
          addOnIds: [],
          addOnLabels: [],
          addOnsTotalPerUnit: 0,
          maxSlots: dish.modes.rte.remainingPackSlots,
          photoUrl: dish.photoRteUrl,
        });
        setBasketToast(`Added ${qty}× ${dish.name} RTE to your basket.`);
      }

      window.setTimeout(() => {
        setBasketToast((prev) => (prev ? null : prev));
      }, 4500);
    },
    [addItem, menuItems]
  );

  return (
    <div className="flex h-[100dvh] flex-col bg-[#FAF8F5]">
      {/* Compact Brand Header */}
      <header className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[#E7E2D9] bg-white px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F] hover:text-[#0F8A5F]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Menu
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
              <h1 className="truncate text-sm font-extrabold text-[#1F2421]">
                {settings.businessName} • Ulam Planner
              </h1>
            </div>
            <p className="truncate text-[11px] font-medium text-[#525B56] tabular-nums">
              Brgy. Silangan • East {settings.deliveryZones.east.window} | West{" "}
              {settings.deliveryZones.west.window}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <ExternalAiPlannerButton businessName={settings.businessName} variant="header" />
          <Link
            href="/checkout"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#FCEEE8] px-3 text-xs font-bold text-[#C24914] transition hover:bg-[#C24914] hover:text-white tabular-nums"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>{totalItemsCount > 0 ? `${totalItemsCount} • ${formatPhp(subtotal)}` : "Basket"}</span>
          </Link>
        </div>
      </header>

      {/* Live Basket Action Toast */}
      {basketToast && (
        <div
          role="status"
          className="z-20 flex items-center justify-between gap-2 border-b border-[#0F8A5F]/20 bg-[#E8F6F0] px-4 py-2 text-xs font-semibold text-[#0F8A5F]"
        >
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {basketToast}
          </span>
          <button
            type="button"
            onClick={() => {
              setBasketToast(null);
              sendPromptRef.current?.("Checkout my basket right here");
            }}
            className="shrink-0 rounded-lg bg-[#0F8A5F] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#0B704D]"
          >
            Checkout in Chat
          </button>
        </div>
      )}

      {/* OpenUI Generative Chat Interface */}
      <div className="silangan-openui-shell min-h-0 flex-1">
        <AgentInterface
          llm={llm}
          storage={localAssistantStorage}
          componentLibrary={library}
          agentName="Silangan Ulam Planner"
          logoUrl="/icons/icon-192x192.png"
          starters={STARTERS}
          starterVariant="short"
          onAction={handleCustomAction}
          theme={{ mode: "light" }}
        >
          <ThreadPersistenceSync sendPromptRef={sendPromptRef} />
          <AgentInterface.Welcome
            title="Plan your Barangay Silangan ulam"
            description="Ask for budget meal plans, pantry-exclusion savings, RTC vs RTE comparisons, or your morning delivery wave."
          />
        </AgentInterface>
      </div>
    </div>
  );
}
