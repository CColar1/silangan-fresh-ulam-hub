"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Sparkles, X } from "lucide-react";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { buildExternalAiMenuPrompt, type PlannerLanguage } from "@/lib/checkout-deeplink";

interface ExternalAiPlannerButtonProps {
  businessName?: string;
  variant?: "storefront" | "header";
}

export function ExternalAiPlannerButton({
  businessName,
  variant = "storefront",
}: ExternalAiPlannerButtonProps) {
  const { settings } = useStorefrontData();
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<PlannerLanguage>("ask");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedMenuLink, setCopiedMenuLink] = useState(false);

  const origin = useMemo(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      return window.location.origin;
    }
    return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
  }, []);

  const prompt = useMemo(
    () => buildExternalAiMenuPrompt(origin, businessName || settings.businessName, language),
    [origin, businessName, settings.businessName, language]
  );

  const llmsUrl = `${origin}/llms.txt`;
  const apiMenuUrl = `${origin}/api/menu`;
  const claudeHref = `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
  const chatgptHref = `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`;

  async function handleCopyOnly(text: string, kind: "prompt" | "menu") {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === "prompt") {
        setCopiedPrompt(true);
        window.setTimeout(() => setCopiedPrompt(false), 2500);
      } else {
        setCopiedMenuLink(true);
        window.setTimeout(() => setCopiedMenuLink(false), 2500);
      }
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <>
      {variant === "header" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-2.5 text-[11px] font-bold text-[#1F2421] transition hover:border-[#0F8A5F] hover:text-[#0F8A5F]"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#0F8A5F]" />
          <span className="hidden sm:inline">Claude / ChatGPT</span>
          <span className="sm:hidden">AI Menu</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#E7E2D9] bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-[#525B56] transition hover:border-[#0F8A5F] hover:text-[#1F2421]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[#0F8A5F]" />
            <span className="truncate">
              Prefer your own AI?{" "}
              <strong className="text-[#1F2421]">Open in Claude or ChatGPT</strong>
            </span>
          </span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="external-ai-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 backdrop-blur-[2px] sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#E7E2D9] bg-[#FAF8F5] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F8A5F]">
                  Use Your Own AI
                </p>
                <h2 id="external-ai-title" className="text-base font-extrabold text-[#1F2421]">
                  Plan Your Ulam in Claude or ChatGPT
                </h2>
                <p className="mt-0.5 text-xs text-[#525B56]">
                  Starts an interactive menu chat with today&apos;s live dishes &amp; pantry
                  savings, then returns a 1-tap checkout link.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E7E2D9] bg-white text-[#525B56]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Preferred Language Picker */}
            <div className="space-y-1.5 rounded-xl border border-[#E7E2D9] bg-white p-3">
              <p className="text-[11px] font-bold text-[#1F2421]">
                Preferred Language / Wika:
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "ask", label: "Ask in Chat" },
                    { id: "tagalog", label: "Tagalog" },
                    { id: "english", label: "English" },
                  ] as const
                ).map((opt) => {
                  const active = language === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLanguage(opt.id)}
                      className={`min-h-9 rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                        active
                          ? "bg-[#0F8A5F] text-white"
                          : "border border-[#E7E2D9] bg-[#FAF8F5] text-[#525B56] hover:text-[#1F2421]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary: 1-Tap Pre-Filled Launch into Claude AI or ChatGPT */}
            <div className="space-y-2 rounded-xl border border-[#0F8A5F]/25 bg-white p-3">
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={claudeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0F8A5F] px-3 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#0B704D]"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  Claude AI
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                <a
                  href={chatgptHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#1F2421] px-3 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#323A35]"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  ChatGPT
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyOnly(prompt, "prompt")}
                className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-[#FAF8F5] px-3 py-2 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#0F8A5F]" />
                    Menu Prompt Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#525B56]" />
                    Copy Interactive Prompt Only
                  </>
                )}
              </button>
            </div>

            {/* Public Menu Feed Links */}
            <div className="space-y-1.5 rounded-xl border border-[#E7E2D9] bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#1F2421]">
                  Public AI Menu Link (for QR / GPT / Claude)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyOnly(llmsUrl, "menu")}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#FAF8F5] px-2 py-1 text-[11px] font-bold text-[#0F8A5F]"
                >
                  {copiedMenuLink ? (
                    <>
                      <Check className="h-3 w-3" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <p className="truncate rounded-lg bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-[11px] text-[#525B56]">
                {llmsUrl}
              </p>
              <div className="flex items-center justify-between pt-1 text-[11px] text-[#525B56]">
                <a
                  href={llmsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#0F8A5F] underline"
                >
                  View /llms.txt
                </a>
                <a
                  href={apiMenuUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#0F8A5F] underline"
                >
                  View /api/menu JSON
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
