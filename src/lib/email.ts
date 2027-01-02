import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { ingestMessage } from "@/lib/inbox";
import { saveImage } from "@/lib/media";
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
          // first real photo (very small images are usually signature logos)
          const image = p.attachments.find((a) => /^image\/(jpeg|png|gif|webp)$/.test(a.contentType) && a.size > 15000);
          const body = (p.text || html).trim().slice(0, 10000) || (image ? "📷 Photo" : "(no text)");

          const res = await ingestMessage({
            channel: "email",
            externalThreadId: threadId,
            externalMessageId: messageId,
            name: from?.name || undefined,
            email: fromEmail,
            subject: p.subject || undefined,
            body,
          });

          if (image) {
            await saveImage(messageId, async () => new Blob([new Uint8Array(image.content)], { type: image.contentType }));
          }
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

async function gmailAccessToken() {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID ?? "",
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? "",
      refresh_token: process.env.GMAIL_REFRESH_TOKEN ?? "",
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Gmail token error: ${data.error} ${data.error_description ?? ""}`);
  return data.access_token as string;
}

export async function sendEmail(to: string, subject: string, text: string, inReplyTo?: string, rootId?: string) {
  const user = process.env.MAIL_USER;
  if (!user) throw new Error("MAIL_USER missing");

  // nodemailer sirf mail banata hai, bhejti Gmail API hai
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
  const info = await composer.sendMail({
    from: { name: process.env.MAIL_FROM_NAME || "Support", address: user },
    replyTo: user.replace("@", "+support@"),
    to,
    subject,
    text,
    inReplyTo,
    references: [...new Set([rootId, inReplyTo].filter((x): x is string => !!x))],
  });

  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await gmailAccessToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw: (info.message as Buffer).toString("base64url") }),
  });
  if (!res.ok) throw new Error(`Gmail send error ${res.status}: ${await res.text()}`);
  return info.messageId;
}