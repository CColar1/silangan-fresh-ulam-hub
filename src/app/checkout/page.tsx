import Link from "next/link";
import { ArrowLeft, QrCode } from "lucide-react";

export const metadata = {
  title: "Checkout",
};

export default function CheckoutPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <Link
        href="/"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F8A5F]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Menu
      </Link>
      <section className="rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2 text-[#C24914]">
          <QrCode className="h-5 w-5" />
          <h1 className="text-lg font-bold text-[#1F2421]">Mixed Cart &amp; QR Ph Checkout</h1>
        </div>
        <p className="mt-2 text-sm text-[#525B56]">
          Barangay Silangan East/West wave auto-assignment, QR Ph payment saving, receipt upload,
          and atomic slot-deduction checkout will be wired here in Milestone 2.
        </p>
      </section>
    </main>
  );
}
