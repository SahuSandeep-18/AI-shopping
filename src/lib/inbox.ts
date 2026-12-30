import { pool } from "@/lib/db";

export type Channel = "whatsapp" | "instagram" | "email" | "web";

export type IncomingMessage = {
  channel: Channel;
  externalThreadId: string;
  externalMessageId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  instagramId?: string | null;
  subject?: string | null;
  body: string;
};

// Contact dhundhne ke liye kaun si column use karni hai (fixed list, user input nahi)
function pickIdentity(m: IncomingMessage): { column: string; value: string } | null {
  if (m.email) return { column: "email", value: m.email.toLowerCase() };
  if (m.phone) return { column: "phone", value: m.phone };
  if (m.instagramId) return { column: "instagram_id", value: m.instagramId };
  return null;
}

// Kisi bhi channel ka incoming message yahan se DB mein jata hai
export async function ingestMessage(m: IncomingMessage) {
  const client = await pool.connect();
  try {
    await client.query("begin");

    let conv = await client.query(
      "select id from inbox_conversations where channel = $1 and external_thread_id = $2",
      [m.channel, m.externalThreadId]
    );

    if (conv.rowCount === 0) {
      let contactId: string | null = null;
      const ident = pickIdentity(m);

      if (ident) {
        const found = await client.query(
          `select id from inbox_contacts where ${ident.column} = $1 limit 1`,
          [ident.value]
        );
        if (found.rowCount) contactId = found.rows[0].id;
      }

      if (!contactId) {
        const created = await client.query(
          `insert into inbox_contacts (name, email, phone, instagram_id)
           values ($1, $2, $3, $4) returning id`,
          [m.name ?? null, m.email?.toLowerCase() ?? null, m.phone ?? null, m.instagramId ?? null]
        );
        contactId = created.rows[0].id;
      }

      conv = await client.query(
        `insert into inbox_conversations (contact_id, channel, external_thread_id, subject)
         values ($1, $2, $3, $4)
         on conflict (channel, external_thread_id)
         do update set last_message_at = inbox_conversations.last_message_at
         returning id`,
        [contactId, m.channel, m.externalThreadId, m.subject ?? null]
      );
    }

    const conversationId: string = conv.rows[0].id;

    // external_id unique hai: webhook dobara aaye to duplicate save nahi hoga
    const msg = await client.query(
      `insert into inbox_messages (conversation_id, direction, body, external_id, status)
       values ($1, 'in', $2, $3, 'received')
       on conflict (external_id) do nothing
       returning id`,
      [conversationId, m.body, m.externalMessageId ?? null]
    );

    if (msg.rowCount === 0) {
      await client.query("rollback");
      return { duplicate: true as const };
    }

    await client.query(
      `update inbox_conversations
          set last_message_at = now(),
              unread_count = unread_count + 1,
              status = 'open',
              subject = coalesce(subject, $2)
        where id = $1`,
      [conversationId, m.subject ?? null]
    );

    await client.query("commit");
    return { duplicate: false as const, conversationId, messageId: msg.rows[0].id as string };
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}