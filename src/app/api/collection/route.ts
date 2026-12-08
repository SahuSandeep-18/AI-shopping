import { connection } from "next/server";

const HANDLE = process.env.COLLECTION_HANDLE || "ready-to-ship";
const TTL = 5 * 60 * 1000;

let cache: { at: number; body: { products: unknown[] } } | null = null;
let inflight: Promise<{ products: unknown[] }> | null = null;

async function fetchPage(url: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      cache: "force-cache",
      next: { revalidate: TTL / 1000 },
      signal: AbortSignal.timeout(8_000),
      headers: { Accept: "application/json" },
    });
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number(res.headers.get("retry-after")) || 2, 5);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    return res;
  }
  throw new Error("rate limited");
}

async function fetchAll(url: (page: number) => string) {
  const all: any[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetchPage(url(page));
    if (!res.ok) {
      if (page === 1) throw new Error(`fetch failed (${res.status}) ${url(page)}`);
      break;
    }
    if (!(res.headers.get("content-type") ?? "").includes("json")) {
      throw new Error(`not JSON ${url(page)}`);
    }
    const data = (await res.json()) as { products: any[] };
    all.push(...data.products);
    if (data.products.length < 250) break;
  }
  return all;
}

async function build(domain: string) {
  let list: any[] = [];
  let isRts = true;

  try {
    list = await fetchAll((p) => `https://${domain}/collections/${HANDLE}/products.json?limit=250&page=${p}`);
  } catch (e) {
    console.error("[collection] collection failed:", e);
  }
  if (list.length === 0) {
    isRts = false;
    list = await fetchAll((p) => `https://${domain}/products.json?limit=250&page=${p}`);
  }

  const products = list.map((p) => {
    const variants = ((p.variants ?? []) as any[]).filter((v) => !isNaN(Number(v.price)));
    const best = variants.length
      ? variants.reduce((a, b) => (Number(b.price) < Number(a.price) ? b : a))
      : null;
    const price = best ? Number(best.price) : 0;
    const cmp = best?.compare_at_price ? Number(best.compare_at_price) : 0;
    const compareAt = cmp > price ? cmp : undefined;
    return {
      id: String(p.id),
      title: p.title as string,
      price,
      compareAt,
      discount: compareAt ? Math.round((1 - price / compareAt) * 100) : 0,
      image: (p.images?.[0]?.src as string) ?? "",
      image2: (p.images?.[1]?.src as string) ?? "",
      variantId: best ? String(best.id) : "",
      url: `https://${domain}/products/${p.handle}`,
      rts: isRts,
    };
  });
  return { products };
}

export async function GET() {
  await connection();
  const domain = process.env.SHOPIFY_STORE_DOMAIN;
  if (!domain) return Response.json({ products: [] });

  // fresh cache: no request to the store at all
  if (cache && Date.now() - cache.at < TTL) return Response.json(cache.body);

  // one store request at a time, everyone else waits for it
  if (!inflight) {
    inflight = build(domain)
      .then((body) => {
        if (body.products.length) cache = { at: Date.now(), body };
        return body;
      })
      .finally(() => {
        inflight = null;
      });
  }

  try {
    return Response.json(await inflight);
  } catch (e) {
    console.error("[collection] failed:", e);
    // store is blocking us: serve the last good copy if we have one
    if (cache) return Response.json(cache.body);
    return Response.json({ products: [] });
  }
}