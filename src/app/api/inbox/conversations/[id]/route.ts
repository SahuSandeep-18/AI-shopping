import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { sendEmail } from "@/lib/email";
import { sendWhatsApp } from "@/lib/whatsapp";
import { sendInstagram } from "@/lib/instagram";

type Ctx = { params: Promise<{ id: string }> };

const deny = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET: conversation + messages, and reset unread
export async function GET(req: NextRequest, { params }: Ctx) {
  if (!(requireAdmin(req))) return deny();
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });

  try {
    const c = await pool.query(
      `select c.id, c.channel, c.subject, c.status, c.unread_count, c.last_message_at,
              ct.name as contact_name, ct.email as contact_email,
              ct.phone as contact_phone, ct.instagram_id as contact_instagram_id
       from inbox_conversations c
       left join inbox_contacts ct on ct.id = c.contact_id
       where c.id = $1`,
      [id],
    );
    if (c.rowCount === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const m = await pool.query(
      `select id, direction, body, attachments, status, created_at
       from inbox_messages
       where conversation_id = $1
       order by created_at asc
       limit 500`,
      [id],
    );

    await pool.query("update inbox_conversations set unread_count = 0 where id = $1", [id]);

    return NextResponse.json({ conversation: c.rows[0], messages: m.rows });
  } catch (e) {
    console.error("inbox get error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// POST: send a reply and save it (status: sent, failed or queued)
export async function POST(req: NextRequest, { params }: Ctx) {
  if (!(requireAdmin(req))) return deny();
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });

  try {
    const data = await req.json().catch(() => null);
    const body = typeof data?.body === "string" ? data.body.trim() : "";
    if (!body || body.length > 4000) {
      return NextResponse.json({ error: "Body must be 1-4000 characters" }, { status: 400 });
    }

    const c = await pool.query(
      `select c.channel, c.subject, c.external_thread_id, ct.email,
              (select m.external_id from inbox_messages m
                where m.conversation_id = c.id and m.direction = 'in'
                order by m.created_at desc limit 1) as last_id
       from inbox_conversations c
       left join inbox_contacts ct on ct.id = c.contact_id
       where c.id = $1`,
      [id],
    );
    if (c.rowCount === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const { channel, subject, email, last_id, external_thread_id: root } = c.rows[0];
    let status = "queued";
    let externalId: string | null = null;

    try {
      if (channel === "email" && email) {
        const s: string = subject || "Your message";
        externalId = await sendEmail(
          email,
          /^re:/i.test(s) ? s : `Re: ${s}`,
          body,
          last_id?.startsWith("<") ? last_id : undefined,
          root?.startsWith("<") ? root : undefined,
        );
        status = "sent";
      } else if (channel === "whatsapp") {
        externalId = await sendWhatsApp(root, body);
        status = "sent";
      } else if (channel === "instagram") {
        externalId = await sendInstagram(root, body);
        status = "sent";
      }
    } catch (e) {
      console.error("inbox send error", e);
      status = "failed";
    }

    const r = await pool.query(
      `insert into inbox_messages (conversation_id, direction, body, status, external_id)
       values ($1, 'out', $2, $3, $4)
       returning id, direction, body, attachments, status, created_at`,
      [id, body, status, externalId],
    );
    await pool.query("update inbox_conversations set last_message_at = now() where id = $1", [id]);

    return NextResponse.json({ message: r.rows[0] });
  } catch (e) {
    console.error("inbox reply error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PATCH: open / close
export async function PATCH(req: NextRequest, { params }: Ctx) {
  if (!(requireAdmin(req))) return deny();
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });

  try {
    const data = await req.json().catch(() => null);
    const status = data?.status;
    if (status !== "open" && status !== "closed") {
      return NextResponse.json({ error: "status must be open or closed" }, { status: 400 });
    }
    const r = await pool.query(
      "update inbox_conversations set status = $1 where id = $2 returning id, status",
      [status, id],
    );
    if (r.rowCount === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ conversation: r.rows[0] });
  } catch (e) {
    console.error("inbox patch error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}