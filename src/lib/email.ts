import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { ingestMessage } from "@/lib/inbox";
import nodemailer from "nodemailer";

export async function pollEmail(max = 20) {
  const host = process.env.MAIL_IMAP_HOST;
  const user = process.env.MAIL_USER;
  const pass = process.env.MAIL_PASS;
  if (!host || !user || !pass) throw new Error("Mail env vars missing");

  const out = { found: 0, ingested: 0, duplicates: 0, skipped: 0, failed: 0 };

  const client = new ImapFlow({
    host,
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: false,
  });

  await client.connect();
  try {
    // sirf label wala folder, personal INBOX nahi
    const lock = await client.getMailboxLock(process.env.MAIL_FOLDER || "AI-Inbox");
    try {
      const found = await client.search({ seen: false }, { uid: true });
      const uids = (found || []).slice(0, max);
      out.found = uids.length;

      for (const uid of uids) {
        try {
          const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
          if (!msg || !msg.source) continue;

          const p = await simpleParser(msg.source);
          const from = p.from?.value?.[0];
          const fromEmail = from?.address?.toLowerCase();

          // apni hi mail ya sender nahi: skip
          if (!fromEmail || fromEmail === user.toLowerCase()) {
            await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
            out.skipped++;
            continue;
          }

          const refs = Array.isArray(p.references) ? p.references : p.references ? [p.references] : [];
          const messageId = p.messageId ?? `email-${uid}-${Date.now()}`;
          const threadId = refs[0] ?? p.inReplyTo ?? messageId;
          const html = typeof p.html === "string" ? p.html.replace(/<[^>]+>/g, " ") : "";
          const body = (p.text || html).trim().slice(0, 10000) || "(no text)";

          const res = await ingestMessage({
            channel: "email",
            externalThreadId: threadId,
            externalMessageId: messageId,
            name: from?.name || undefined,
            email: fromEmail,
            subject: p.subject || undefined,
            body,
          });

          await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
          if (res.duplicate) out.duplicates++;
          else out.ingested++;
        } catch (e) {
          console.error("email poll: message failed", uid, e);
          out.failed++;
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return out;
}

export async function sendEmail(to: string, subject: string, text: string, inReplyTo?: string) {
  const host = process.env.MAIL_SMTP_HOST;
  const user = process.env.MAIL_USER;
  const pass = process.env.MAIL_PASS;
  if (!host || !user || !pass) throw new Error("Mail env vars missing");

  const transport = nodemailer.createTransport({ host, port: 465, secure: true, auth: { user, pass } });
  const info = await transport.sendMail({
    from: { name: process.env.MAIL_FROM_NAME || "Support", address: user },
    replyTo: user.replace("@", "+support@"), // customer ka jawab label mein aaye
    to,
    subject,
    text,
    inReplyTo,
    references: inReplyTo,
  });
  return info.messageId;
}