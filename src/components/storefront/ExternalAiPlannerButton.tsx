"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Sparkles, X } from "lucide-react";
import { useStorefrontData } from "@/hooks/useStorefrontData";
import { buildExternalAiMenuPrompt } from "@/lib/checkout-deeplink";

interface ExternalAiPlannerButtonProps {
  businessName?: string;
  variant?: "storefront" | "header";
}

export function ExternalAiPlannerButton({
  businessName,
  variant = "storefront",
}: ExternalAiPlannerButtonProps) {
  const { settings, menuItems } = useStorefrontData();
  const [open, setOpen] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedMenuLink, setCopiedMenuLink] = useState(false);

  const origin = useMemo(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      return window.location.origin;
    }
    return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
  }, []);

  const prompt = useMemo(
    () =>
      buildExternalAiMenuPrompt(
        origin,
        businessName ? { ...settings, businessName } : settings,
        menuItems
      ),
    [origin, settings, businessName, menuItems]
  );

  const llmsUrl = `${origin}/llms.txt`;
  const apiMenuUrl = `${origin}/api/menu`;
  const chatGptHref = `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`;
  const claudeHref = `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;

  async function handleCopyAndOpenGemini() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 3500);
    } catch {
      // Clipboard may be restricted in some in-app WebViews; still open Gemini
    }
    window.open("https://gemini.google.com/app", "_blank", "noopener,noreferrer");
  }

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
          <span className="hidden sm:inline">My Gemini</span>
          <span className="sm:hidden">Gemini</span>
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
              Prefer your own AI? <strong className="text-[#1F2421]">Open menu in Gemini / ChatGPT</strong>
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
                  Use Your Own AI Assistant
                </p>
                <h2 id="external-ai-title" className="text-base font-extrabold text-[#1F2421]">
                  Plan with Gemini, ChatGPT, or Claude
                </h2>
                <p className="mt-0.5 text-xs text-[#525B56]">
                  Your AI reads today&apos;s live menu &amp; pantry savings and gives you a 1-tap
                  pre-filled checkout link.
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

            {/* Primary: Google Gemini (copy prompt + open) */}
            <div className="space-y-2 rounded-xl border border-[#0F8A5F]/25 bg-white p-3">
              <button
                type="button"
                onClick={() => void handleCopyAndOpenGemini()}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0F8A5F] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#0B704D]"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-4 w-4" />
                    Prompt Copied! Paste &amp; Send in Gemini
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Copy Menu Prompt &amp; Open Gemini
                    <ExternalLink className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
              <p className="text-center text-[11px] text-[#525B56]">
                Gemini mobile doesn&apos;t auto-fill prompts from URLs—we copy it for you so you
                just tap <strong>Paste → Send</strong>.
              </p>
            </div>

            {/* 1-Tap Auto-Prefill AI Apps */}
            <div className="grid grid-cols-2 gap-2">
              <a
                href={chatGptHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
              >
                Open in ChatGPT
                <ExternalLink className="h-3.5 w-3.5 text-[#525B56]" />
              </a>
              <a
                href={claudeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2D9] bg-white px-3 py-2 text-xs font-bold text-[#1F2421] transition hover:border-[#0F8A5F]"
              >
                Open in Claude
                <ExternalLink className="h-3.5 w-3.5 text-[#525B56]" />
              </a>
            </div>

            {/* Public Menu Feed Links */}
            <div className="space-y-1.5 rounded-xl border border-[#E7E2D9] bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#1F2421]">
                  Public AI Menu Link (for QR / Gemini Gems)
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
                <button
                  type="button"
                  onClick={() => void handleCopyOnly(prompt, "prompt")}
                  className="font-semibold text-[#C24914] underline"
                >
                  Copy Prompt Only
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
