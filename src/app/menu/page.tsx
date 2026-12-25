import type { Metadata } from "next";
import { PublicOrderMenuPage } from "@/components/storefront/PublicOrderMenuPage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order Menu",
  description:
    "Public daily order menu for Silangan Fresh • Ulam Hub — Ready-to-Cook & Ready-to-Eat vacuum-sealed ulam with pantry-exclusion savings in Barangay Silangan, San Mateo, Rizal.",
  robots: {
    index: true,
    follow: true,
  },
};

export default async function PublicMenuPage() {
  return <PublicOrderMenuPage />;
}
