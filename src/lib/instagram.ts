// Instagram API with Unified Login
const BASE = "https://graph.facebook.com/v26.0";

export async function sendInstagram(to: string, text: string): Promise<string | null> {
  const token = process.env.INSTAGRAM_TOKEN;
  const accountId = process.env.INSTAGRAM_ACCOUNT_ID;
  if (!token || !accountId) throw new Error("Instagram env keys missing");

  const res = await fetch(`${BASE}/${accountId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { id: to }, message: { text } }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Instagram send failed (${res.status}): ${JSON.stringify(data?.error)}`);
  return data?.message_id ?? null;
}

// Sender's name for the inbox list. Returns null if Meta does not share it.
export async function instagramName(id: string): Promise<string | null> {
  const token = process.env.INSTAGRAM_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(`${BASE}/${encodeURIComponent(id)}?fields=name,username`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    return d.name || (d.username ? `@${d.username}` : null);
  } catch {
    return null;
  }
}