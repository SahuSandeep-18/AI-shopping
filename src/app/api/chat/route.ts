import { AIMessage, HumanMessage, type BaseMessage } from "@langchain/core/messages";
import { getStoreConfig } from "@/config/store";
import { buildGraph } from "@/lib/agent/graph";
import { saveMessages } from "@/lib/db";
import { acquireSlot, clientIp, originAllowed, proxySignatureOk, rateLimit } from "@/lib/guard";

type ChatMessage = { role: "user" | "assistant"; content: string };

const MAX_MESSAGES = 30;
const MAX_CHARS = 2000;
const MAX_BODY = 40_000; // bytes
const PER_IP = { limit: 8, windowMs: 60_000 };
const GLOBAL = { limit: 90, windowMs: 60_000 };

function parseMessages(body: unknown): ChatMessage[] | null {
  const raw = (body as { messages?: unknown })?.messages;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) return null;
  const out: ChatMessage[] = [];
  for (const m of raw) {
    const role = (m as ChatMessage)?.role;
    const content = (m as ChatMessage)?.content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    const text = content.trim();
    if (!text || text.length > MAX_CHARS) return null;
    out.push({ role, content: text });
  }
  return out[out.length - 1].role === "user" ? out : null;
}

function textOf(message: BaseMessage): string {
  const c = message.content;
  if (typeof c === "string") return c;
  return c.map((part) => (part.type === "text" ? part.text : "")).join("");
}

// The client only ever sees these generic messages. Details go to the server log.
function fail(status: number, error: string, extra: Record<string, string> = {}) {
  return Response.json({ error }, { status, headers: extra });
}

export async function POST(req: Request) {
  // 1. who is calling
  if (!originAllowed(req)) return fail(403, "Request not allowed.");
  if (!proxySignatureOk(req)) return fail(403, "Request not allowed.");

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return fail(413, "Message is too long.");

  // 2. how often
  const ip = clientIp(req);
  const perIp = rateLimit(`ip:${ip}`, PER_IP.limit, PER_IP.windowMs);
  const all = rateLimit("global", GLOBAL.limit, GLOBAL.windowMs);
  const blocked = !perIp.ok ? perIp : !all.ok ? all : null;
  if (blocked) {
    return fail(429, "You are sending messages too quickly. Please wait a moment.", {
      "Retry-After": String(blocked.retryAfter),
      "X-RateLimit-Limit": String(PER_IP.limit),
      "X-RateLimit-Remaining": "0",
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const messages = parseMessages(body);
  if (!messages) return fail(400, "Invalid request.");

  // 3. only a few model calls at once, the rest wait briefly
  const release = await acquireSlot();
  if (!release) {
    return fail(503, "We are busy right now. Please try again in a moment.", { "Retry-After": "10" });
  }

  try {
    const graph = buildGraph(getStoreConfig());
    const result = await graph.invoke(
      {
        messages: messages
          .slice(-10)
          .map((m) => (m.role === "user" ? new HumanMessage(m.content) : new AIMessage(m.content))),
      },
      { recursionLimit: 8 },
    );

    const last = result.messages[result.messages.length - 1];
    const lastUser = result.messages.map((m) => m.getType()).lastIndexOf("human");
    const toolMsg = result.messages
      .slice(lastUser + 1)
      .reverse()
      .find(
        (m) =>
          m.getType() === "tool" &&
          ["search_products", "browse_store"].includes((m as { name?: string }).name ?? ""),
      );
    const artifact = (toolMsg as { artifact?: unknown } | undefined)?.artifact;
    const products: unknown[] = Array.isArray(artifact) ? artifact : [];

    const b = body as { conversationId?: unknown; sessionId?: unknown };
    let conversationId: string | null = typeof b.conversationId === "string" ? b.conversationId.slice(0, 40) : null;
    const sessionId = typeof b.sessionId === "string" ? b.sessionId.slice(0, 100) : "anon";

    try {
      conversationId = await saveMessages(sessionId, conversationId, [
        { role: "user", content: messages[messages.length - 1].content },
        { role: "assistant", content: textOf(last), products },
      ]);
    } catch (e) {
      console.error("[db]", e);
    }

    return Response.json(
      { reply: textOf(last), products, conversationId },
      { headers: { "X-RateLimit-Limit": String(PER_IP.limit), "X-RateLimit-Remaining": String(perIp.remaining) } },
    );
  } catch (e) {
    // full detail only in the server log
    console.error("[chat]", e);
    const err = e as { status?: number; name?: string; headers?: { get?: (k: string) => string | null } };
    const status = Number(err?.status);

    if (status === 429 || status === 413) {
      const retry = Number(err.headers?.get?.("retry-after")) || 20;
      return fail(429, "The assistant is busy right now. Please try again in a moment.", {
        "Retry-After": String(retry),
      });
    }
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      return fail(504, "The assistant took too long to answer. Please try again.");
    }
    return fail(500, "Something went wrong. Please try again in a moment.");
  } finally {
    release();
  }
}