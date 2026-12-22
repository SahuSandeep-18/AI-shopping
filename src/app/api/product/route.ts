import { productByHandle } from "@/lib/agent/graph";

export async function GET(req: Request) {
  const handle = new URL(req.url).searchParams.get("handle") ?? "";
  if (!/^[a-z0-9-]+$/i.test(handle)) {
    return Response.json({ error: "Invalid product" }, { status: 400 });
  }
  if (!process.env.SHOPIFY_STORE_DOMAIN) {
    return Response.json({ error: "Store not configured" }, { status: 500 });
  }

  try {
    const p = await productByHandle(handle);
    if (!p) return Response.json({ error: "Product not found" }, { status: 404 });

    const variants = p.variants.map((v) => ({
      id: v.id,
      options: v.o ?? [],
      price: v.price,
      compareAt: v.compareAt,
      available: v.available,
      image: v.image ?? "",
    }));

    const options = (p.options ?? []).map((name, i) => ({
      name,
      values: Array.from(new Set(variants.map((v) => v.options[i]).filter(Boolean))),
    }));

    return Response.json({ title: p.title, options, variants });
  } catch (e) {
    console.error("[api/product]", e);
    return Response.json({ error: "Could not load options" }, { status: 500 });
  }
}