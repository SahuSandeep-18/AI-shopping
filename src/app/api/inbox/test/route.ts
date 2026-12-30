import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requireAdmin } from "@/lib/adminAuth";
import { ingestMessage, type IncomingMessage } from "@/lib/inbox";

const deny = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

type Sample = Omit<IncomingMessage, "externalThreadId" | "externalMessageId">;

const SAMPLES: Sample[] = [
  { channel: "whatsapp", name: "Priya Sharma", phone: "+919800000001", body: "Hi! Is the gold necklace from your latest collection available?" },
  { channel: "instagram", name: "rahul_style", instagramId: "ig_test_rahul", body: "Saw your reel. What is the price of the silver ring?" },
  { channel: "email", name: "Anita Verma", email: "anita@example.com", subject: "Order status", body: "Hello, I placed an order last week. Can you share the tracking details?" },
];

export async function POST(req: NextRequest) {
  if (!(requireAdmin(req))) return deny();

  try {
    const s = SAMPLES[Math.floor(Math.random() * SAMPLES.length)];
    const result = await ingestMessage({
      ...s,
      externalThreadId: `test-thread-${randomUUID()}`,
      externalMessageId: `test-msg-${randomUUID()}`,
    });
    return NextResponse.json(result);
  } catch (e) {
    console.error("inbox test error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}