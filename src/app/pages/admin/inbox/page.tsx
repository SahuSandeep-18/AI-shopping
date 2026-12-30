"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

// ---------- auth helpers (copy of the dashboard's approach) ----------
type ShopifyGlobal = { shopify?: { idToken?: () => Promise<string> } };

async function getToken(): Promise<string | null> {
  for (let i = 0; i < 20; i++) {
    const s = (window as unknown as ShopifyGlobal).shopify;
    if (s?.idToken) {
      try {
        return await s.idToken();
      } catch {
        // retry
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return new URLSearchParams(window.location.search).get("id_token");
}

async function authFetch(input: string, init: RequestInit = {}) {
  const token = await getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(input, { ...init, headers });
}

// ---------- types ----------
type Channel = "whatsapp" | "instagram" | "email" | "web";

type ConvDetail = {
  id: string;
  channel: Channel;
  subject: string | null;
  status: "open" | "closed";
  unread_count: number;
  last_message_at: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  contact_instagram_id: string | null;
};

type Conv = ConvDetail & {
  last_body: string | null;
  last_direction: "in" | "out" | null;
};

type Msg = {
  id: string;
  direction: "in" | "out";
  body: string | null;
  status: string;
  created_at: string;
};

const CHANNEL_FILTERS: ("all" | Channel)[] = ["all", "whatsapp", "instagram", "email", "web"];

const CHANNEL_COLOR: Record<Channel, string> = {
  whatsapp: "#25D366",
  instagram: "#C13584",
  email: "#4F6BED",
  web: "#6B7280",
};

function displayName(c: ConvDetail) {
  return c.contact_name || c.contact_email || c.contact_phone || c.contact_instagram_id || "Unknown";
}

function timeLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "2-digit", month: "short" });
}

// ---------- page ----------
export default function InboxPage() {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [status, setStatus] = useState<"open" | "closed">("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConvDetail | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ status });
      if (channel !== "all") qs.set("channel", channel);
      const r = await authFetch(`/api/inbox/conversations?${qs.toString()}`);
      if (r.status === 401 || r.status === 403) {
        setDenied(true);
        return;
      }
      if (!r.ok) {
        setError(`Server error (${r.status}).`);
        return;
      }
      const d = await r.json();
      setConvs(d.conversations ?? []);
      setError("");
    } catch {
      setError("Network error.");
    } finally {
      setLoaded(true);
    }
  }, [channel, status]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const r = await authFetch(`/api/inbox/conversations/${id}`);
      if (r.status === 401 || r.status === 403) {
        setDenied(true);
        return;
      }
      if (!r.ok) return;
      const d = await r.json();
      setDetail(d.conversation);
      setMessages(d.messages ?? []);
    } catch {
      // ignore, next poll will retry
    }
  }, []);

  // poll conversation list every 10s
  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 10000);
    return () => clearInterval(t);
  }, [loadList]);

  // load + poll the open conversation
  useEffect(() => {
    if (!selectedId) return;
    loadDetail(selectedId);
    const t = setInterval(() => loadDetail(selectedId), 10000);
    return () => clearInterval(t);
  }, [selectedId, loadDetail]);

  // scroll to newest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedId]);

  function selectConversation(id: string) {
    if (id === selectedId) return;
    setDetail(null);
    setMessages([]);
    setReply("");
    setSelectedId(id);
  }

  async function sendReply() {
    const body = reply.trim();
    if (!body || !selectedId || sending) return;
    setSending(true);
    try {
      const r = await authFetch(`/api/inbox/conversations/${selectedId}`, {
        method: "POST",
        body: JSON.stringify({ body }),
      });
      if (r.ok) {
        const d = await r.json();
        setMessages((prev) => [...prev, d.message]);
        setReply("");
        loadList();
      } else {
        setError(`Reply failed (${r.status}).`);
      }
    } catch {
      setError("Network error.");
    } finally {
      setSending(false);
    }
  }

  async function setConvStatus(next: "open" | "closed") {
    if (!selectedId) return;
    const r = await authFetch(`/api/inbox/conversations/${selectedId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    });
    if (r.ok) {
      await loadDetail(selectedId);
      loadList();
    }
  }

  async function addTestMessage() {
    const r = await authFetch("/api/inbox/test", { method: "POST" });
    if (!r.ok) {
      setError(`Test message failed (${r.status}).`);
      return;
    }
    if (status !== "open") setStatus("open");
    else loadList();
  }

  // ---------- access denied ----------
  if (denied) {
    return (
      <div style={{ display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 28, marginBottom: 8 }}>Access Denied</h1>
          <p style={{ color: "#6B7280" }}>Please open this page from your Shopify admin.</p>
        </div>
      </div>
    );
  }

  // ---------- UI ----------
  const pill = (active: boolean): React.CSSProperties => ({
    padding: "4px 10px",
    borderRadius: 999,
    border: "1px solid #D1D5DB",
    background: active ? "#111827" : "#fff",
    color: active ? "#fff" : "#111827",
    fontSize: 12,
    cursor: "pointer",
    textTransform: "capitalize",
  });

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", fontFamily: "system-ui, sans-serif", background: "#F9FAFB", color: "#111827" }}>
      {/* header */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #E5E7EB" }}>
        <Link href="/pages/admin" style={{ fontSize: 13, color: "#4F6BED", textDecoration: "none" }}>
          ← Back to Dashboard
        </Link>
        <h1 style={{ fontSize: 18, margin: 0, flex: 1 }}>Inbox</h1>
        {error && <span style={{ fontSize: 12, color: "#B91C1C" }}>{error}</span>}
        <button
          onClick={addTestMessage}
          style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #D1D5DB", background: "#fff", cursor: "pointer", fontSize: 13 }}
        >
          + Test message
        </button>
      </div>

      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* left: list */}
        <div style={{ width: 360, borderRight: "1px solid #E5E7EB", background: "#fff", display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div style={{ padding: 10, display: "flex", flexWrap: "wrap", gap: 6, borderBottom: "1px solid #F3F4F6" }}>
            {CHANNEL_FILTERS.map((c) => (
              <button key={c} onClick={() => setChannel(c)} style={pill(channel === c)}>
                {c}
              </button>
            ))}
            <span style={{ width: "100%", height: 0 }} />
            {(["open", "closed"] as const).map((s) => (
              <button key={s} onClick={() => setStatus(s)} style={pill(status === s)}>
                {s}
              </button>
            ))}
          </div>

          <div style={{ flex: 1, overflowY: "auto" }}>
            {!loaded && <p style={{ padding: 16, color: "#6B7280", fontSize: 13 }}>Loading…</p>}
            {loaded && convs.length === 0 && (
              <p style={{ padding: 16, color: "#6B7280", fontSize: 13 }}>No conversations.</p>
            )}
            {convs.map((c) => (
              <div
                key={c.id}
                onClick={() => selectConversation(c.id)}
                style={{
                  padding: "10px 14px",
                  borderBottom: "1px solid #F3F4F6",
                  cursor: "pointer",
                  background: c.id === selectedId ? "#EEF2FF" : "#fff",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: CHANNEL_COLOR[c.channel], flexShrink: 0 }} />
                  <strong style={{ fontSize: 14, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {displayName(c)}
                  </strong>
                  <span style={{ fontSize: 11, color: "#6B7280" }}>{timeLabel(c.last_message_at)}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3 }}>
                  <span style={{ fontSize: 12, color: "#6B7280", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.last_direction === "out" ? "You: " : ""}
                    {c.last_body ?? ""}
                  </span>
                  {c.unread_count > 0 && (
                    <span style={{ background: "#EF4444", color: "#fff", borderRadius: 999, fontSize: 11, padding: "1px 7px" }}>
                      {c.unread_count}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: CHANNEL_COLOR[c.channel], marginTop: 2, textTransform: "capitalize" }}>
                  {c.channel}
                  {c.subject ? ` · ${c.subject}` : ""}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* right: chat */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
          {!selectedId && (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#6B7280", fontSize: 14 }}>
              Select a conversation
            </div>
          )}

          {selectedId && (
            <>
              <div style={{ padding: "10px 16px", background: "#fff", borderBottom: "1px solid #E5E7EB", display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{detail ? displayName(detail) : "…"}</div>
                  {detail && (
                    <div style={{ fontSize: 12, color: "#6B7280" }}>
                      <span style={{ color: CHANNEL_COLOR[detail.channel], textTransform: "capitalize" }}>{detail.channel}</span>
                      {detail.contact_email ? ` · ${detail.contact_email}` : ""}
                      {detail.contact_phone ? ` · ${detail.contact_phone}` : ""}
                      {detail.subject ? ` · ${detail.subject}` : ""}
                    </div>
                  )}
                </div>
                {detail && (
                  <button
                    onClick={() => setConvStatus(detail.status === "open" ? "closed" : "open")}
                    style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #D1D5DB", background: "#fff", cursor: "pointer", fontSize: 13 }}
                  >
                    {detail.status === "open" ? "Close" : "Reopen"}
                  </button>
                )}
              </div>

              <div style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                {messages.map((m) => (
                  <div key={m.id} style={{ alignSelf: m.direction === "out" ? "flex-end" : "flex-start", maxWidth: "70%" }}>
                    <div
                      style={{
                        background: m.direction === "out" ? "#4F6BED" : "#fff",
                        color: m.direction === "out" ? "#fff" : "#111827",
                        border: m.direction === "out" ? "none" : "1px solid #E5E7EB",
                        padding: "8px 12px",
                        borderRadius: 12,
                        fontSize: 14,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {m.body}
                    </div>
                    <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 2, textAlign: m.direction === "out" ? "right" : "left" }}>
                      {timeLabel(m.created_at)}
                      {m.direction === "out" ? ` · ${m.status}` : ""}
                    </div>
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>

              <div style={{ padding: 12, background: "#fff", borderTop: "1px solid #E5E7EB" }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendReply();
                      }
                    }}
                    placeholder="Type a reply… (Enter = send, Shift+Enter = new line)"
                    rows={2}
                    maxLength={4000}
                    style={{ flex: 1, resize: "none", padding: 8, borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 14, fontFamily: "inherit" }}
                  />
                  <button
                    onClick={sendReply}
                    disabled={sending || !reply.trim()}
                    style={{
                      padding: "0 18px",
                      borderRadius: 8,
                      border: "none",
                      background: sending || !reply.trim() ? "#9CA3AF" : "#4F6BED",
                      color: "#fff",
                      cursor: sending || !reply.trim() ? "default" : "pointer",
                      fontSize: 14,
                    }}
                  >
                    Send
                  </button>
                </div>
                <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 4 }}>
                  Abhi replies sirf save hote hain (status: queued). Channel par bhejna Phase 2 mein aayega.
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}