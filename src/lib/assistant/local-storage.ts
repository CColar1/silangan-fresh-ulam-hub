import {
  openAIAdapter,
  openAIMessageFormat,
  type ChatLLM,
  type ChatStorage,
  type Message,
  type Thread,
  type UserMessage,
} from "@openuidev/react-ui";

const THREADS_STORAGE_KEY = "silangan_fresh_assistant_threads_v1";
const ACTIVE_THREAD_KEY = "silangan_fresh_assistant_active_thread_v1";
const MAX_STORED_THREADS = 25;

interface StoredThreadRecord {
  thread: Thread;
  messages: Message[];
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readAllRecords(): StoredThreadRecord[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredThreadRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        "thread" in item &&
        "messages" in item &&
        Array.isArray((item as StoredThreadRecord).messages)
    );
  } catch {
    return [];
  }
}

function writeAllRecords(records: StoredThreadRecord[]): void {
  if (!canUseStorage()) return;
  try {
    const trimmed = records.slice(0, MAX_STORED_THREADS);
    window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // If localStorage is full, prune oldest half and retry once
    try {
      window.localStorage.setItem(
        THREADS_STORAGE_KEY,
        JSON.stringify(records.slice(0, Math.max(5, Math.floor(records.length / 2))))
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
}

function extractUserTitle(msg: UserMessage): string {
  if (typeof msg.content === "string") {
    const cleaned = msg.content.trim();
    return cleaned.length > 52 ? `${cleaned.slice(0, 52)}…` : cleaned || "Ulam Plan";
  }
  if (Array.isArray(msg.content)) {
    const firstText = msg.content.find(
      (p) => p && typeof p === "object" && "type" in p && p.type === "text" && "text" in p
    );
    if (firstText && "text" in firstText && typeof firstText.text === "string") {
      const cleaned = firstText.text.trim();
      return cleaned.length > 52 ? `${cleaned.slice(0, 52)}…` : cleaned || "Ulam Plan";
    }
  }
  return "Ulam Plan";
}

export function getLastActiveThreadId(): string | null {
  if (!canUseStorage()) return null;
  try {
    return window.localStorage.getItem(ACTIVE_THREAD_KEY) || null;
  } catch {
    return null;
  }
}

export function setLastActiveThreadId(threadId: string | null): void {
  if (!canUseStorage()) return;
  try {
    if (threadId) {
      window.localStorage.setItem(ACTIVE_THREAD_KEY, threadId);
    } else {
      window.localStorage.removeItem(ACTIVE_THREAD_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function saveThreadMessages(threadId: string, messages: Message[]): void {
  if (!threadId || !canUseStorage()) return;
  const records = readAllRecords();
  const idx = records.findIndex((r) => r.thread.id === threadId);
  if (idx >= 0) {
    const existing = records[idx]!;
    const updated: StoredThreadRecord = {
      thread: existing.thread,
      messages,
    };
    const next = [updated, ...records.filter((_, i) => i !== idx)];
    writeAllRecords(next);
  } else {
    const firstUser = messages.find((m): m is UserMessage => m.role === "user");
    const newThread: Thread = {
      id: threadId,
      title: firstUser ? extractUserTitle(firstUser) : "Ulam Plan",
      createdAt: Date.now(),
    };
    writeAllRecords([{ thread: newThread, messages }, ...records]);
  }
}

export const localAssistantStorage: ChatStorage = {
  thread: {
    async listThreads() {
      const records = readAllRecords();
      return {
        threads: records.map((r) => r.thread),
      };
    },

    async createThread(firstMessage: UserMessage) {
      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `thread_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const thread: Thread = {
        id,
        title: extractUserTitle(firstMessage),
        createdAt: Date.now(),
      };

      const records = readAllRecords();
      writeAllRecords([{ thread, messages: [firstMessage] }, ...records]);
      setLastActiveThreadId(id);
      return thread;
    },

    async getMessages(threadId: string) {
      const records = readAllRecords();
      const found = records.find((r) => r.thread.id === threadId);
      return found ? found.messages : [];
    },

    async updateThread(thread: Thread) {
      const records = readAllRecords();
      const next = records.map((r) => (r.thread.id === thread.id ? { ...r, thread } : r));
      writeAllRecords(next);
      return thread;
    },

    async deleteThread(id: string) {
      const records = readAllRecords();
      writeAllRecords(records.filter((r) => r.thread.id !== id));
      if (getLastActiveThreadId() === id) {
        setLastActiveThreadId(null);
      }
    },
  },
};

export function createPersistentAssistantLLM(): ChatLLM {
  return {
    streamProtocol: openAIAdapter(),
    async send({ threadId, messages, signal }) {
      if (threadId) {
        saveThreadMessages(threadId, messages);
        setLastActiveThreadId(threadId);
      }

      const response = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          threadId,
          messages: openAIMessageFormat.toApi(messages),
        }),
        signal,
      });

      if (!response.ok || !response.body || !threadId) {
        return response;
      }

      const decoder = new TextDecoder();
      let sseBuffer = "";
      let assistantText = "";

      const tapStream = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
          sseBuffer += decoder.decode(chunk, { stream: true });
          const lines = sseBuffer.split("\n");
          sseBuffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data: ")) continue;
            const payload = trimmed.slice(6).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                assistantText += delta;
              }
            } catch {
              // Ignore partial or non-JSON SSE lines
            }
          }
        },
        flush() {
          const trimmedReply = assistantText.trim();
          if (trimmedReply) {
            const assistantMsg: Message = {
              id:
                typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                  ? crypto.randomUUID()
                  : `msg_${Date.now()}`,
              role: "assistant",
              content: trimmedReply,
            };
            saveThreadMessages(threadId, [...messages, assistantMsg]);
          }
        },
      });

      return new Response(response.body.pipeThrough(tapStream), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    },
  };
}
