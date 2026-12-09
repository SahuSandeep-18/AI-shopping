import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const shop = url.searchParams.get("shop");
  
  if (!shop) return NextResponse.json({ error: "Missing shop" }, { status: 400 });

  // .env se keys uthayenge
  const clientId = process.env.SHOPIFY_API_KEY;
  const scopes = "write_app_proxy,read_products";
  
  // Cloudflare URL use karenge redirect ke liye
  const host = req.headers.get("host");
  const redirectUri = `https://${host}/api/auth/callback`;

  const installUrl = `https://${shop}/admin/oauth/authorize?client_id=${clientId}&scope=${scopes}&redirect_uri=${redirectUri}`;
  
  return NextResponse.redirect(installUrl);
}