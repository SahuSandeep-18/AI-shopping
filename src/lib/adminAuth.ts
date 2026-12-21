import crypto from "crypto";

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export type AdminSession = { shop: string };

// Verifies a Shopify session token (JWT signed with the app's client secret)
export function verifyIdToken(token: string): AdminSession | null {
  const secret = process.env.SHOPIFY_APP_SECRET;
  const clientId = process.env.SHOPIFY_API_KEY ?? process.env.NEXT_PUBLIC_SHOPIFY_API_KEY;
  if (!secret) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;

  const expected = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest();
  const given = b64(sig);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

  try {
    const header = JSON.parse(b64(h).toString("utf8"));
    if (header.alg !== "HS256") return null;

    const c = JSON.parse(b64(p).toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    if (typeof c.exp !== "number" || c.exp < now - 5) return null;
    if (typeof c.nbf === "number" && c.nbf > now + 5) return null;
    if (clientId && c.aud !== clientId) return null;

    const dest = new URL(c.dest);
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(dest.hostname)) return null;
    if (!String(c.iss).startsWith(`https://${dest.hostname}`)) return null;

    const allowed = (process.env.ADMIN_SHOPS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length && !allowed.includes(dest.hostname.toLowerCase())) return null;

    return { shop: dest.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

export function requireAdmin(req: Request): AdminSession | null {
  // local testing only (ADMIN_DEV_BYPASS=true in .env). Never leave it on for a shared link or production.
  if (process.env.ADMIN_DEV_BYPASS === "true") return { shop: "dev-bypass" };

  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  return token ? verifyIdToken(token) : null;
}