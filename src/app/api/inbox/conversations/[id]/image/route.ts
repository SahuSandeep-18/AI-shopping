import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { uploadImage } from "@/lib/media";
import { sendInstagram } from "@/lib/instagram";

type Ctx = { params: Promise<{ id: string }> };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 5 * 1024 * 1024; // WhatsApp image limit
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function metaPost(url: string, token: string | undefined, payload: object): Promise<any> {
  if (!token) throw new Error("Access token missing");
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Image send failed (${res.status}): ${JSON.stringify(data?.error)}`);
  return data;
}

// POST (multipart form: image, caption): send a photo on WhatsApp or Instagram
export async function POST(req: NextRequest, { params }: Ctx) {
  if (!requireAdmin(req)) return bad("Unauthorized", 401);
  const { id } = await params;
  if (!UUID_RE.test(id)) return bad("Bad id");

  try {
    const form = await req.formData().catch(() => null);
    const file = form?.get("image");
    const caption = String(form?.get("caption") ?? "").trim().slice(0, 1000);
    if (!(file instanceof Blob)) return bad("Image is required");
    if (file.size > MAX_BYTES) return bad("Image must be 5 MB or smaller");

    // check the real file content, not only the name
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const isJpg = head[0] === 0xff && head[1] === 0xd8;
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    if (!isJpg && !isPng) return bad("Only JPG or PNG images are allowed");

    const c = await pool.query("select channel, external_thread_id from inbox_conversations where id = $1", [id]);
    if (c.rowCount === 0) return bad("Not found", 404);
    const { channel, external_thread_id: to } = c.rows[0];
    if (channel !== "whatsapp" && channel !== "instagram") return bad("Images are not supported on this channel yet");

    const url = await uploadImage(file);
    let status = "failed";
    let externalId: string | null = null;

    try {
      if (channel === "whatsapp") {
        const data = await metaPost(
          `https://graph.facebook.com/v26.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
          process.env.WHATSAPP_TOKEN,
          { messaging_product: "whatsapp", to, type: "image", image: { link: url, ...(caption && { caption }) } },
        );
        externalId = data?.messages?.[0]?.id ?? null;
      } else {
        const data = await metaPost(
          `https://graph.facebook.com/v26.0/${process.env.INSTAGRAM_ACCOUNT_ID}/messages`,
          process.env.INSTAGRAM_TOKEN,
          { recipient: { id: to }, message: { attachment: { type: "image", payload: { url } } } },
        );
        externalId = data?.message_id ?? null;
      }
      status = "sent";
      // Instagram has no caption, so the text goes as a second message
      if (channel === "instagram" && caption) await sendInstagram(to, caption);
    } catch (e) {
      console.error("inbox image send error", e);
      status = "failed";
    }

    const r = await pool.query(
      `insert into inbox_messages (conversation_id, direction, body, status, external_id, attachments)
       values ($1, 'out', $2, $3, $4, $5::jsonb)
       returning id, direction, body, attachments, status, created_at`,
      [id, caption || "📷 Photo", status, externalId, JSON.stringify([{ type: "image", url }])],
    );
    await pool.query("update inbox_conversations set last_message_at = now() where id = $1", [id]);
    return NextResponse.json({ message: r.rows[0] });
  } catch (e) {
    console.error("inbox image reply error", e);
    return bad("Server error", 500);
  }
}