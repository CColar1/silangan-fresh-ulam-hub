import { Bike } from "lucide-react";

export default function DeliveryPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-6">
      <section className="rounded-2xl border-2 border-[#0F8A5F] bg-white p-5">
        <div className="flex items-center gap-2.5 text-[#0F8A5F]">
          <Bike className="h-6 w-6" />
          <h1 className="text-xl font-extrabold text-[#0D110F]">Delivery Rider Portal</h1>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#525B56]">
          Wave 1 (East 7:00–8:30 AM) &amp; Wave 2 (West 8:30–9:30 AM) dispatch, 8:30 AM Hub Reload
          checklist, subdivision stop cards, and Proof of Delivery camera capture will be built here
          in Milestone 3.
        </p>
      </section>
    </main>
  );
}
