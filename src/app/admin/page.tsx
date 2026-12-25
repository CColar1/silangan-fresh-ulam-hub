import { Store } from "lucide-react";

export default function AdminPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <section className="rounded-2xl border border-[#E7E2D9] bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2.5 text-[#C24914]">
          <Store className="h-6 w-6" />
          <h1 className="text-xl font-extrabold text-[#1F2421]">Owner Merchant Hub</h1>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#525B56]">
          OCR Verification Queue, 3:00 AM Smart Palengke Shopping List, Split Prep &amp; Packing
          Station, Dual-Margin Costing Calculator, and Store/Zone/Staff settings will be built here
          in Milestone 4.
        </p>
      </section>
    </main>
  );
}
