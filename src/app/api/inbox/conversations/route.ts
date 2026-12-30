import { NextRequest, NextResponse, connection } from "next/server";
import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";

const deny = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const CHANNELS = ["whatsapp", "instagram", "email", "web"];
const STATUSES = ["open", "closed"];

export async function GET(req: NextRequest) {
  await connection();
  if (!requireAdmin(req)) return deny();

  try {
    const { searchParams } = new URL(req.url);
    const channel = searchParams.get("channel");
    const status = searchParams.get("status");

    const where: string[] = [];
    const params: string[] = [];
    if (channel && CHANNELS.includes(channel)) {
      params.push(channel);
      where.push(`c.channel = $${params.length}`);
    }
    if (status && STATUSES.includes(status)) {
      params.push(status);
      where.push(`c.status = $${params.length}`);
    }

    const sql = `
      select
        c.id, c.channel, c.subject, c.status, c.unread_count, c.last_message_at,
        ct.name as contact_name, ct.email as contact_email,
        ct.phone as contact_phone, ct.instagram_id as contact_instagram_id,
        (select m.body from inbox_messages m
           where m.conversation_id = c.id
           order by m.created_at desc limit 1) as last_body,
        (select m.direction from inbox_messages m
           where m.conversation_id = c.id
           order by m.created_at desc limit 1) as last_direction
      from inbox_conversations c
      left join inbox_contacts ct on ct.id = c.contact_id
      ${where.length ? "where " + where.join(" and ") : ""}
      order by c.last_message_at desc
      limit 100`;

    const r = await pool.query(sql, params);
    return NextResponse.json({ conversations: r.rows });
  } catch (e) {
    console.error("inbox list error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}