import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const shop = url.searchParams.get("shop");
  const host = req.headers.get("host");

  // Yahan asli app me aapko access token save karna hota hai (HMAC verify karke)
  // Abhi ke liye hum direct admin page pe bhej denge
  
  return NextResponse.redirect(`https://${host}/admin?shop=${shop}`);
}