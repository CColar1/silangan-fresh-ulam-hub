import OpenAI from "openai";
import type {
  ChatCompletionAssistantMessageParam,
  ChatCompletionMessageParam,
  ChatCompletionMessageToolCall,
} from "openai/resources/chat/completions";
import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { ASSISTANT_TOOLS, executeAssistantTool } from "@/lib/assistant/tools";
import openuiSpec from "@/lib/openui.spec.json";
import { promptOptions } from "@/lib/prompt-options";
import {
  checkRateLimit,
  getClientIp,
  jsonNoStore,
  readBoundedJson,
  verifySameOrigin,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_FREE_MODEL = "google/gemini-4-hydrogen-free";
const ALLOWED_MODEL_PATTERN = /^[a-z0-9-]+\/[a-z0-9._-]+$/i;
const MAX_TOOL_ROUNDS = 4;
const MAX_HISTORY_MESSAGES = 24;

const SILANGAN_DOMAIN_PROMPT = `
You are the Silangan Ulam Planner for Silangan Fresh • Ulam Hub, a single-business home-based vacuum-sealed ulam delivery kitchen serving Barangay Silangan, San Mateo, Rizal.

Core business facts:
- Two vacuum-sealed fulfillment modes:
  1. Ready-to-Cook (RTC): Fresh 3:00 AM palengke cuts, washed, portioned, and vacuum-sealed raw ulam kits ordered per piece. Customers can uncheck pantry items they already have at home (garlic, red onion, sinigang mix, soy sauce, vinegar, etc.) to lower the price.
  2. Ready-to-Eat (RTE): Fully cooked, chilled boil-in-bag / microwave-safe ulam pouches (no raw ingredient removal; optional add-ons like steamed rice, chili oil, atsara). Dishes marked coming_soon have a Notify Me waitlist on the storefront.
- Delivery waves in Barangay Silangan:
  - Wave 1 — East Side (7:00–8:30 AM)
  - Wave 2 — West Side (8:30–9:30 AM)
- Nightly preorder cutoff: 7:30 PM PHT for next-morning delivery.
- Payment: QR Ph (GCash / Maya / InstaPay) uploaded at /checkout for cashless gate drop-off.

Tool usage:
- Always call get_silangan_menu, calculate_meal_plan, or check_delivery_wave before quoting prices, pantry deductions, remaining slots, or delivery waves.
- Keep your UI warm, crisp, scannable on mobile screens, and practical for Barangay Silangan households.
`.trim();

const OPENUI_SYSTEM_PROMPT = [
  generateSystemPrompt({
    library: openuiSpec as unknown as LibrarySpec,
    promptOptions,
  }),
  SILANGAN_DOMAIN_PROMPT,
].join("\n\n");

interface RawIncomingMessage {
  role?: unknown;
  content?: unknown;
}

interface RawChatRequest {
  messages?: unknown;
}

function extractTextContent(content: unknown, maxChars: number): string {
  if (typeof content === "string") {
    return content.trim().slice(0, maxChars);
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (
        part &&
        typeof part === "object" &&
        "type" in part &&
        (part as { type?: unknown }).type === "text" &&
        typeof (part as { text?: unknown }).text === "string"
      ) {
        parts.push((part as { text: string }).text);
      }
    }
    return parts.join("\n").trim().slice(0, maxChars);
  }
  return "";
}

function sanitizeIncomingMessages(raw: unknown): ChatCompletionMessageParam[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const cleaned: ChatCompletionMessageParam[] = [];
  const slice = raw.slice(-MAX_HISTORY_MESSAGES);

  for (const item of slice) {
    if (!item || typeof item !== "object") continue;
    const msg = item as RawIncomingMessage;

    // Never accept client-supplied system or developer prompts
    if (msg.role === "user") {
      const text = extractTextContent(msg.content, 2_000);
      if (text) cleaned.push({ role: "user", content: text });
    } else if (msg.role === "assistant") {
      // Preserve earlier OpenUI Lang turns verbatim so multi-turn context stays valid
      const text = extractTextContent(msg.content, 12_000);
      if (text) cleaned.push({ role: "assistant", content: text });
    }
  }

  if (cleaned.length === 0 || cleaned[cleaned.length - 1]?.role !== "user") {
    return null;
  }

  return cleaned;
}

function resolveModelId(): string {
  const configured = process.env.OPENUI_MODEL?.trim();
  if (configured && ALLOWED_MODEL_PATTERN.test(configured)) {
    return configured;
  }
  return DEFAULT_FREE_MODEL;
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Cross-origin requests are not allowed." }, 403);
  }

  const clientIp = getClientIp(request);
  const rate = checkRateLimit(`assistant-chat:${clientIp}`, 20, 5 * 60 * 1000);
  if (!rate.allowed) {
    return jsonNoStore(
      { error: "Too many messages right now. Please wait a moment and try again." },
      429,
      { "Retry-After": String(rate.retryAfterSec) }
    );
  }

  const apiKey = process.env.THESYS_API_KEY?.trim();
  if (!apiKey) {
    return jsonNoStore(
      { error: "OpenUI Gateway is not configured on the server yet." },
      503
    );
  }

  const parsed = await readBoundedJson<RawChatRequest>(request, 48 * 1024);
  if (!parsed.ok) {
    return jsonNoStore({ error: parsed.error }, parsed.status);
  }

  const userMessages = sanitizeIncomingMessages(parsed.data.messages);
  if (!userMessages) {
    return jsonNoStore(
      { error: "Please provide at least one valid user message." },
      400
    );
  }

  const model = resolveModelId();
  const gateway = new OpenAI({
    apiKey,
    baseURL: "https://api.thesys.dev/v1",
  });

  const conversation: ChatCompletionMessageParam[] = [
    { role: "system", content: OPENUI_SYSTEM_PROMPT },
    ...userMessages,
  ];

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          const isFinalRound = round === MAX_TOOL_ROUNDS - 1;
          const completion = await gateway.chat.completions.create(
            {
              model,
              messages: conversation,
              tools: isFinalRound ? undefined : ASSISTANT_TOOLS,
              tool_choice: isFinalRound ? undefined : "auto",
              stream: true,
            },
            { signal: request.signal }
          );

          const pendingToolCalls = new Map<
            number,
            { id: string; name: string; arguments: string }
          >();
          let sawToolCalls = false;
          let streamedAnyContent = false;
          let assistantText = "";

          for await (const chunk of completion) {
            const choice = chunk.choices[0];
            const delta = choice?.delta;

            if (delta?.tool_calls && delta.tool_calls.length > 0) {
              sawToolCalls = true;
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                const existing = pendingToolCalls.get(idx) ?? {
                  id: tc.id || `call_${round}_${idx}`,
                  name: "",
                  arguments: "",
                };
                if (tc.id) existing.id = tc.id;
                if (tc.function?.name) existing.name += tc.function.name;
                if (tc.function?.arguments) existing.arguments += tc.function.arguments;
                pendingToolCalls.set(idx, existing);
              }
              continue;
            }

            if (!sawToolCalls && delta?.content) {
              streamedAnyContent = true;
              assistantText += delta.content;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
              continue;
            }

            if (!sawToolCalls && streamedAnyContent && choice?.finish_reason === "stop") {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
            }
          }

          if (sawToolCalls && pendingToolCalls.size > 0 && !isFinalRound) {
            const orderedCalls: ChatCompletionMessageToolCall[] = Array.from(
              pendingToolCalls.entries()
            )
              .sort(([a], [b]) => a - b)
              .map(([, tc]) => ({
                id: tc.id,
                type: "function",
                function: {
                  name: tc.name,
                  arguments: tc.arguments || "{}",
                },
              }));

            const assistantToolTurn: ChatCompletionAssistantMessageParam = {
              role: "assistant",
              content: assistantText || null,
              tool_calls: orderedCalls,
            };
            conversation.push(assistantToolTurn);

            for (const tc of orderedCalls) {
              if (tc.type !== "function") continue;
              const result = await executeAssistantTool(tc.function.name, tc.function.arguments);
              conversation.push({
                role: "tool",
                tool_call_id: tc.id,
                content: result,
              });
            }
            continue;
          }

          // Final round completed
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
          return;
        }

        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (error) {
        if (request.signal.aborted) {
          controller.close();
          return;
        }
        const status =
          typeof error === "object" && error !== null && "status" in error
            ? Number((error as { status?: unknown }).status)
            : 500;
        const code =
          typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code)
            : "gateway_error";
        console.error(`[assistant/chat] upstream error status=${status} code=${code}`);
        controller.error(new Error("Assistant response failed. Please try again."));
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
