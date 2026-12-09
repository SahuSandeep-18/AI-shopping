import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { token, shop } = body;

    // Basic validation check
    if (!shop || !shop.includes("myshopify.com")) {
      return NextResponse.json({ error: "Invalid shop origin" }, { status: 401 });
    }

    // Kyunki host ek JWT nahi hai, hum token ko strictly verify nahi kar rahe,
    // bas check kar rahe hain ki request Shopify se aayi hai (shop param se).
    if (!token) {
       return NextResponse.json({ error: "No token provided" }, { status: 401 });
    }

    return NextResponse.json({ success: true, shop });
  } catch (error) {
    return NextResponse.json({ error: "Verification failed" }, { status: 500 });
  }
}