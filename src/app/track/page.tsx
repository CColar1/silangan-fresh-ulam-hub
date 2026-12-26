import type { Metadata } from "next";
import { OrderTrackerClient } from "@/components/track/OrderTrackerClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Track Your Order",
  description:
    "Live order status tracker for Silangan Fresh • Ulam Hub — works for both guest orders and signed-in customer accounts.",
};

export default function TrackOrderPage() {
  return <OrderTrackerClient />;
}
