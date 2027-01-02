import { createHash } from "crypto";
import { pool } from "@/lib/db";

// Upload an image (file data or a public URL) to Cloudinary and return its https link
export async function uploadImage(file: Blob | string): Promise<string> {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) throw new Error("Cloudinary env keys missing");

  const folder = "inbox";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHash("sha1").update(`folder=${folder}&timestamp=${timestamp}${secret}`).digest("hex");

  const form = new FormData();
  form.set("file", file);
  form.set("folder", folder);
  form.set("timestamp", timestamp);
  form.set("api_key", key);
  form.set("signature", signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Cloudinary upload failed (${res.status}): ${data?.error?.message}`);
  return data.secure_url;
}

// WhatsApp sends only a media id, so download the file with our token
export async function whatsappImage(mediaId: string): Promise<Blob> {
  const headers = { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` };
  const info = await fetch(`https://graph.facebook.com/v26.0/${encodeURIComponent(mediaId)}`, { headers });
  if (!info.ok) throw new Error(`WhatsApp media lookup failed (${info.status})`);
  const { url } = await info.json();
  const file = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!file.ok) throw new Error(`WhatsApp media download failed (${file.status})`);
  return file.blob();
}

// Attach the image to an already saved message. A failure here never loses the message.
export async function saveImage(externalId: string, getFile: () => Promise<Blob | string>) {
  try {
    const row = await pool.query(
      "select id from inbox_messages where external_id = $1 and (attachments is null or attachments = '[]'::jsonb)",
      [externalId],
    );
    if (row.rowCount === 0) return; // already saved (Meta can send the same event twice)
    const url = await uploadImage(await getFile());
    await pool.query("update inbox_messages set attachments = $2::jsonb where id = $1", [
      row.rows[0].id,
      JSON.stringify([{ type: "image", url }]),
    ]);
  } catch (e) {
    console.error("inbox image error", e);
  }
}