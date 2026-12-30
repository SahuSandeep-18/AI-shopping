import { AIMessage, HumanMessage, type BaseMessage } from "@langchain/core/messages";
import { getStoreConfig } from "@/config/store";
import { buildGraph } from "@/lib/agent/graph";
import { saveMessages } from "@/lib/db";
import { acquireSlot, clientIp, originAllowed, proxySignatureOk, rateLimit } from "@/lib/guard";
import { Pool } from "pg";

type ChatMessage = { role: "user" | "assistant"; content: string };

const MAX_MESSAGES = 30;
const MAX_CHARS = 2000;
const MAX_BODY = 40_000;
const PER_IP = { limit: 8, windowMs: 60_000 };
const GLOBAL = { limit: 90, windowMs: 60_000 };

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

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

function fail(status: number, error: string, extra: Record<string, string> = {}) {
  return Response.json({ error }, { status, headers: extra });
}

// 🛠️ HELPER: DB ke link se product detail fetch karna
async function fetchProductDetailsByUrl(url: string) {
  try {
    const match = url.match(/collections\/([^/?#]+)/) || url.match(/products\/([^/?#]+)/);
    if (!match) return null;
    const handle = match[1];
    const domain = process.env.SHOPIFY_STORE_DOMAIN;
    if (!domain) return null;

    const res = await fetch(`https://${domain}/products/${handle}.json?view=ajax`, { cache: "force-cache" });
    if (!res.ok) return null;
    
    const data = await res.json();
    const p = data.product;
    if (!p) return null;

    const variants = ((p.variants ?? []) as any[]).filter((v) => !isNaN(Number(v.price)));
    const best = variants.length ? variants.reduce((a, b) => (Number(b.price) < Number(a.price) ? b : a)) : null;
    const price = best ? Number(best.price) : 0;
    const cmp = best?.compare_at_price ? Number(best.compare_at_price) : 0;
    const compareAt = cmp > price ? cmp : undefined;

    return {
      id: String(p.id), title: p.title, price, compareAt,
      discount: compareAt ? Math.round((1 - price / compareAt) * 100) : 0,
      image: p.images?.[0]?.src ?? "", image2: p.images?.[1]?.src ?? "",
      variantId: best ? String(best.id) : "",
      url: `https://${domain}/products/${p.handle}`, rts: true
    };
  } catch { return null; }
}

function extractLinksFromAnswer(answer: string) {
  const links: { title: string; url: string }[] = [];
  const regex = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
  let match;
  while ((match = regex.exec(answer)) !== null) { links.push({ title: match[1], url: match[2] }); }
  return links;
}

// 🔍 SMART DB SEARCH
async function getAnswerFromDB(userQuery: string, currentCollection?: string) {
  try {
    let matchedFaq = null;
    if (currentCollection) {
      const collRes = await pool.query(
        `SELECT question, answer FROM faqs WHERE status = 'approved' AND collection = $1 AND to_tsvector('english', question) @@ websearch_to_tsquery('english', $2) ORDER BY ts_rank(to_tsvector('english', question), websearch_to_tsquery('english', $2)) DESC LIMIT 1`,
        [currentCollection, userQuery]
      );
      if (collRes.rows.length > 0) matchedFaq = collRes.rows[0];
    }
    if (!matchedFaq) {
      const ftsRes = await pool.query(
        `SELECT question, answer FROM faqs WHERE status = 'approved' AND to_tsvector('english', question) @@ websearch_to_tsquery('english', $1) ORDER BY ts_rank(to_tsvector('english', question), websearch_to_tsquery('english', $1)) DESC LIMIT 1`,
        [userQuery]
      );
      if (ftsRes.rows.length > 0) matchedFaq = ftsRes.rows[0];
    }
    if (!matchedFaq) {
      const fuzzyRes = await pool.query(
        `SELECT question, answer, similarity(question, $1) AS sim FROM faqs WHERE status = 'approved' AND similarity(question, $1) > 0.5 ORDER BY sim DESC LIMIT 1`,
        [userQuery]
      );
      if (fuzzyRes.rows.length > 0) matchedFaq = fuzzyRes.rows[0];
    }
    return matchedFaq;
  } catch { return null; }
}

// 🔥 MAIN FIX: Hardcoded Collection Mapping
async function searchProductsByKeywords(query: string) {
  try {
    const domain = process.env.SHOPIFY_STORE_DOMAIN;
    if (!domain) return [];
    const q = query.toLowerCase();
    
    const COLLECTION_MAP: Record<string, string> = {
      "rubies": "ruby-gemstone", "ruby": "ruby-gemstone", "emerald": "emerald-gemstone-jewelry",
      "emeralds": "emerald-gemstone-jewelry", "sapphire": "sapphire-gemstone", "sapphires": "sapphire-gemstone",
      "diamond": "diamond-engagement-ring", "diamonds": "diamond-engagement-ring", "ring": "diamond-engagement-ring",
      "rings": "diamond-engagement-ring", "earring": "diamond-earrings", "earrings": "diamond-earrings",
      "bracelet": "chain-bracelet-for-women", "bracelets": "chain-bracelet-for-women",
      "necklace": "diamond-tennis-necklace", "necklaces": "diamond-tennis-necklace",
      "wedding": "lab-diamond-wedding-rings", "band": "lab-diamond-wedding-rings", "bands": "lab-diamond-wedding-rings"
    };

    let handleToFetch = null;
    for (const [key, handle] of Object.entries(COLLECTION_MAP)) { if (q.includes(key)) { handleToFetch = handle; break; } }

    let products: any[] = [];
    if (handleToFetch) {
      const res = await fetch(`https://${domain}/collections/${handleToFetch}/products.json?limit=10&view=ajax`, { cache: "force-cache" });
      if (res.ok) { const data = await res.json(); products = data.products ?? []; }
    }

    if (products.length === 0) {
      const res = await fetch(`https://${domain}/search/suggest.json?q=${q}&resources[type]=product&resources[limit]=10`, { cache: "force-cache" });
      if (res.ok) { const data = await res.json(); products = data.resources?.results?.products ?? []; }
    }

    return products.map((p: any) => {
      const price = p.price ? Number(p.price) : (p.variants?.[0]?.price ? Number(p.variants[0].price) : 0);
      const image = p.featured_image?.url || p.images?.[0]?.src || "";
      return { id: String(p.id), title: p.title, price, image, url: `https://${domain}/products/${p.handle}`, rts: true };
    });
  } catch { return []; }
}

export async function POST(req: Request) {
  if (!originAllowed(req)) return fail(403, "Request not allowed.");
  if (!proxySignatureOk(req)) return fail(403, "Request not allowed.");

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return fail(413, "Message is too long.");

  const ip = clientIp(req);
  const perIp = rateLimit(`ip:${ip}`, PER_IP.limit, PER_IP.windowMs);
  const all = rateLimit("global", GLOBAL.limit, GLOBAL.windowMs);
  const blocked = !perIp.ok ? perIp : !all.ok ? all : null;
  if (blocked) return fail(429, "You are sending messages too quickly. Please wait a moment.", { "Retry-After": String(blocked.retryAfter) });

  let body: any;
  try { body = await req.json(); } catch { return fail(400, "Invalid request."); }
  const messages = parseMessages(body);
  if (!messages) return fail(400, "Invalid request.");

  const release = await acquireSlot();
  if (!release) return fail(503, "We are busy right now. Please try again.", { "Retry-After": "10" });

  try {
    const lastUserMessage = messages[messages.length - 1].content;
    const currentCollection = body.currentCollection || undefined;
    let finalReply = "";
    let products: any[] = [];
    let matchedInDB = false;

    const matchedFaq = await getAnswerFromDB(lastUserMessage, currentCollection);

    if (matchedFaq) {
      matchedInDB = true;
      finalReply = matchedFaq.answer;
      const productSearch = await searchProductsByKeywords(lastUserMessage);
      if (productSearch.length > 0) {
        products = productSearch;
      } else {
        const links = extractLinksFromAnswer(matchedFaq.answer);
        if (links.length > 0) {
          const fetched = await Promise.all(links.slice(0, 10).map((l: any) => fetchProductDetailsByUrl(l.url)));
          products = fetched.filter((p): p is any => p !== null);
        }
      }
    } else {
      const graph = buildGraph(getStoreConfig());
      const result = await graph.invoke(
        { messages: messages.slice(-10).map((m) => (m.role === "user" ? new HumanMessage(m.content) : new AIMessage(m.content))) },
        { recursionLimit: 8 },
      );
      const last = result.messages[result.messages.length - 1];
      finalReply = textOf(last);

      const lastUser = result.messages.map((m) => m.getType()).lastIndexOf("human");
      const toolMsg = result.messages.slice(lastUser + 1).reverse().find(
          (m) => m.getType() === "tool" && ["search_products", "browse_store"].includes((m as { name?: string }).name ?? "")
      );
      const artifact = (toolMsg as { artifact?: unknown } | undefined)?.artifact;
      products = Array.isArray(artifact) ? artifact : [];
    }

    // 🟢 STEP 3: Pending Approval Save Logic (Fixed)
    if (!matchedInDB) {
      try {
        if (
          lastUserMessage.length >= 6 &&
          /[a-zA-Z]/.test(lastUserMessage) &&
          finalReply.length > 40 &&
          !/try again|sorry about that|temporarily busy/i.test(finalReply)
        ) {
           const existing = await pool.query(`SELECT id FROM faqs WHERE LOWER(question) = LOWER($1) AND status = 'pending'`, [lastUserMessage]);
           if (existing.rows.length === 0) {
               await pool.query(
                 `INSERT INTO faqs (question, answer, original_answer, category, status) 
                  VALUES ($1, $2, $3, $4, 'pending')`,
                 [lastUserMessage, finalReply, finalReply, "General"]
               );
               console.log("[Chat] Saved to pending: ", lastUserMessage);
           }
        }
      } catch (dbErr) {
        console.error("[Chat] Failed to save pending FAQ:", dbErr);
      }
    }

    // 🟢 STEP 4: Save Chat & Return Response
    let conversationId: string | null = typeof body.conversationId === "string" ? body.conversationId.slice(0, 40) : null;
    const sessionId = typeof body.sessionId === "string" ? body.sessionId.slice(0, 100) : "anon";

    try {
      conversationId = await saveMessages(sessionId, conversationId, [
        { role: "user", content: lastUserMessage },
        { role: "assistant", content: finalReply, products: products.slice(0, 3) },
      ]);
    } catch (e) {}

    return Response.json(
      { reply: finalReply, products: products, conversationId },
      { headers: { "X-RateLimit-Limit": String(PER_IP.limit), "X-RateLimit-Remaining": String(perIp.remaining) } },
    );
  } catch (e) {
    console.error("[chat error]", e);
    return fail(500, "Something went wrong. Please try again in a moment.");
  } finally { release(); }
}