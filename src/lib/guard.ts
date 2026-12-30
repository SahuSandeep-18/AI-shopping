import crypto from "crypto";

// ---------- rate limit (sliding window, in memory) ----------
const hits = new Map<string, number[]>();

export function clientIp(req: Request) {
  const h = req.headers;
  // behind the Shopify proxy the real visitor is the first X-Forwarded-For entry
  return (
    h.get("x-forwarded-for")?.split(",")[0] ??
    h.get("cf-connecting-ip") ??
    h.get("x-real-ip") ??
    "unknown"
  ).trim();
}

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  }
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return { ok: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((windowMs - (now - arr[0])) / 1000)) };
  }
  arr.push(now);
  hits.set(key, arr);
  return { ok: true, remaining: limit - arr.length, retryAfter: 0 };
}

// ---------- concurrency limit: only a few model calls at once, the rest wait in a short queue ----------
const MAX_ACTIVE = Number(process.env.CHAT_MAX_CONCURRENT ?? 3);
const MAX_QUEUE = 10;
let active = 0;
const waiters: (() => void)[] = [];

function makeRelease() {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const next = waiters.shift();
    if (next) next(); // hand the slot to the next waiter
    else active--;
  };
}

export async function acquireSlot(waitMs = 15_000): Promise<(() => void) | null> {
  if (active < MAX_ACTIVE) {
    active++;
    return makeRelease();
  }
  if (waiters.length >= MAX_QUEUE) return null;
  const got = await new Promise<boolean>((resolve) => {
    const fn = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      const i = waiters.indexOf(fn);
      if (i >= 0) waiters.splice(i, 1);
      resolve(false);
    }, waitMs);
    waiters.push(fn);
  });
  return got ? makeRelease() : null;
}

// ---------- origin check ----------
export function originAllowed(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser clients are still rate limited
  try {
    const host = new URL(origin).hostname;
    const reqHost = new URL(req.url).hostname;
    const extra = (process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
      .filter(Boolean);
    return (
      host === reqHost ||
      host === "localhost" ||
      /(^|\.)(myshopify\.com|ourosjewels\.com|trycloudflare\.com)$/.test(host) ||
      extra.includes(host)
    );
  } catch {
    return false;
  }
}

// ---------- Shopify App Proxy signature ----------
export function proxySignatureOk(req: Request) {
  const secret = process.env.SHOPIFY_APP_SECRET;
  const required = process.env.REQUIRE_PROXY_SIGNATURE === "true";
  const url = new URL(req.url);
  const sig = url.searchParams.get("signature");
  if (!sig) return !required; // direct calls are only allowed when not required
  if (!secret) return !required;

  const params: Record<string, string[]> = {};
  for (const [k, v] of url.searchParams.entries()) {
    if (k === "signature") continue;
    (params[k] ??= []).push(v);
  }
  const message = Object.keys(params).sort().map((k) => `${k}=${params[k].join(",")}`).join("");
  const digest = crypto.createHmac("sha256", secret).update(message).digest("hex");
  const a = Buffer.from(digest);
  const b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}