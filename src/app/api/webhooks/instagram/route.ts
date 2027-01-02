import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { ingestMessage } from "@/lib/inbox";
import { saveImage } from "@/lib/media";
import { instagramName } from "@/lib/instagram";

type IgEvent = {
  sender?: { id: string };
  message?: {
    mid: string;
    text?: string;
    is_echo?: boolean;
    attachments?: { type: string; payload?: { url?: string } }[];
  };
};

type IgPayload = {
  entry?: {
    messaging?: IgEvent[];
    changes?: { field?: string; value?: IgEvent }[];
  }[];
};

// Meta calls this once to verify the webhook URL
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const token = process.env.INSTAGRAM_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

function validSignature(raw: string, header: string | null) {
  if (!header) return false;
  const got = Buffer.from(header);
  // Meta may sign with the Instagram app secret or the main app secret
  return [process.env.INSTAGRAM_APP_SECRET, process.env.WHATSAPP_APP_SECRET].some((secret) => {
    if (!secret) return false;
    const want = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const data = JSON.parse(raw) as IgPayload;
    for (const entry of data.entry ?? []) {
      const events = [
        ...(entry.messaging ?? []),
        ...(entry.changes ?? []).filter((c) => c.field === "messages").map((c) => c.value),
      ];
      for (const ev of events) {
        const from = ev?.sender?.id;
        const m = ev?.message;
        if (!from || !m?.mid || m.is_echo) continue; // skip our own replies and read receipts
        const imageUrl = m.attachments?.find((a) => a.type === "image")?.payload?.url;
        await ingestMessage({
          channel: "instagram",
          externalThreadId: from,
          externalMessageId: m.mid,
          name: await instagramName(from),
          instagramId: from,
          body: m.text?.slice(0, 10000) ?? (imageUrl ? "\u{1F4F7} Photo" : "(attachment)"),
        });
        if (imageUrl) await saveImage(m.mid, async () => imageUrl);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("instagram webhook error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
