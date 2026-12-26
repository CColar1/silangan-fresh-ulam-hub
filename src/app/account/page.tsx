import type { Metadata } from "next";
import { CustomerAccountClient } from "@/components/account/CustomerAccountClient";

export const metadata: Metadata = {
  title: "My Account & Profile",
  description:
    "Sign in to Silangan Fresh to save your Barangay Silangan delivery details for faster checkout and track your orders across devices.",
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = "force-dynamic";

export default function CustomerAccountPage() {
  return <CustomerAccountClient />;
}
