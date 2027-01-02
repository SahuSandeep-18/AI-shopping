import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { ingestMessage } from "@/lib/inbox";
import { saveImage, whatsappImage } from "@/lib/media";

type WaPayload = {
  entry?: {
    changes?: {
      value?: {
        contacts?: { wa_id: string; profile?: { name?: string } }[];
        messages?: {
          id: string;
          from: string;
          type: string;
          text?: { body: string };
          image?: { id: string; caption?: string };
        }[];
      };
    }[];
  }[];
};

// Meta calls this once to verify the webhook URL
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

function validSignature(raw: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header) return false;
  const want = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const data = JSON.parse(raw) as WaPayload;
    for (const entry of data.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        for (const m of value?.messages ?? []) {
          const contact = value?.contacts?.find((c) => c.wa_id === m.from);
          await ingestMessage({
            channel: "whatsapp",
            externalThreadId: m.from,
            externalMessageId: m.id,
            name: contact?.profile?.name,
            phone: m.from,
            body: m.text?.body?.slice(0, 10000) ?? (m.image ? m.image.caption || "📷 Photo" : `(${m.type} message)`),
          });
          const imageId = m.image?.id;
          if (imageId) await saveImage(m.id, () => whatsappImage(imageId));
        }
      }
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("whatsapp webhook error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
