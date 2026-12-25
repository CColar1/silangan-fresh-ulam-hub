"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { DishMode } from "@/types";

export interface CartItem {
  /** Deterministic key combining dishId + mode + sorted excludedIngredientIds + sorted addOnIds */
  cartKey: string;
  dishId: string;
  dishName: string;
  mode: DishMode;
  qty: number;
  baseUnitPrice: number;
  pantrySavingsPerUnit: number;
  unitPrice: number;
  excludedIngredientIds: string[];
  excludedLabels: string[];
  addOnIds: string[];
  addOnLabels: string[];
  addOnsTotalPerUnit: number;
  maxSlots: number;
  photoUrl: string;
}

interface CartContextValue {
  items: CartItem[];
  totalItemsCount: number;
  totalRtcPouches: number;
  totalRtePouches: number;
  subtotal: number;
  totalPantrySavings: number;
  hydrated: boolean;
  addItem: (item: Omit<CartItem, "cartKey">) => void;
  updateQty: (cartKey: string, nextQty: number) => void;
  removeItem: (cartKey: string) => void;
  clearCart: () => void;
}

const STORAGE_KEY = "silangan_fresh_cart_v1";

const CartContext = createContext<CartContextValue>({
  items: [],
  totalItemsCount: 0,
  totalRtcPouches: 0,
  totalRtePouches: 0,
  subtotal: 0,
  totalPantrySavings: 0,
  hydrated: false,
  addItem: () => {},
  updateQty: () => {},
  removeItem: () => {},
  clearCart: () => {},
});

function buildCartKey(item: Omit<CartItem, "cartKey">): string {
  const excluded = [...item.excludedIngredientIds].sort().join(",");
  const addOns = [...item.addOnIds].sort().join(",");
  return `${item.dishId}__${item.mode}__ex:${excluded}__ao:${addOns}`;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setItems(parsed as CartItem[]);
        }
      }
    } catch {
      // Ignore corrupt localStorage data
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota issues
    }
  }, [items, hydrated]);

  const addItem = useCallback((incoming: Omit<CartItem, "cartKey">) => {
    const cartKey = buildCartKey(incoming);
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.cartKey === cartKey);
      if (idx === -1) {
        return [...prev, { ...incoming, cartKey }];
      }
      const existing = prev[idx]!;
      const nextQty = Math.min(incoming.maxSlots || 99, existing.qty + incoming.qty);
      const updated = [...prev];
      updated[idx] = { ...existing, qty: nextQty, maxSlots: incoming.maxSlots };
      return updated;
    });
  }, []);

  const updateQty = useCallback((cartKey: string, nextQty: number) => {
    setItems((prev) => {
      if (nextQty <= 0) {
        return prev.filter((i) => i.cartKey !== cartKey);
      }
      return prev.map((i) =>
        i.cartKey === cartKey
          ? { ...i, qty: Math.min(i.maxSlots || 99, nextQty) }
          : i
      );
    });
  }, []);

  const removeItem = useCallback((cartKey: string) => {
    setItems((prev) => prev.filter((i) => i.cartKey !== cartKey));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totals = useMemo(() => {
    let totalItemsCount = 0;
    let totalRtcPouches = 0;
    let totalRtePouches = 0;
    let subtotal = 0;
    let totalPantrySavings = 0;

    for (const item of items) {
      totalItemsCount += item.qty;
      if (item.mode === "rtc") {
        totalRtcPouches += item.qty;
      } else {
        totalRtePouches += item.qty;
      }
      subtotal += (item.unitPrice + item.addOnsTotalPerUnit) * item.qty;
      totalPantrySavings += item.pantrySavingsPerUnit * item.qty;
    }

    return {
      totalItemsCount,
      totalRtcPouches,
      totalRtePouches,
      subtotal: roundMoney(subtotal),
      totalPantrySavings: roundMoney(totalPantrySavings),
    };
  }, [items]);

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      ...totals,
      hydrated,
      addItem,
      updateQty,
      removeItem,
      clearCart,
    }),
    [items, totals, hydrated, addItem, updateQty, removeItem, clearCart]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  return useContext(CartContext);
}
