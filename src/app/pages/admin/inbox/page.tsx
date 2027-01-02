"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ImageSend from "./ImageSend";
import { Inter } from "next/font/google";

const inter = Inter({ subsets: ["latin"] });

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
  attachments?: { type: string; url: string }[] | null;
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

// remove the old quoted text below an email reply
function cleanBody(text: string | null) {
  const full = (text ?? "").replace(/\r\n/g, "\n");
  const cut = full.search(/^\s*(On\s[\s\S]{0,200}?wrote:|-{2,}\s*Original Message\s*-{2,}|>)/m);
  return (cut === -1 ? full : full.slice(0, cut)).trim() || full.trim();
}

function dayLabel(iso: string) {
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

// show a camera icon instead of the emoji in "📷 Photo"
function withIcon(text: string | null) {
  if (text !== "📷 Photo") return text;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, verticalAlign: "middle" }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" />
        <circle cx="12" cy="13" r="3" />
      </svg>
      Photo
    </span>
  );
}

function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <div style={{ width: 40, height: 40, borderRadius: "50%", background: color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 600, fontSize: 15, flexShrink: 0 }}>
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function Bubble({ out, faded, image, text, meta }: { out: boolean; faded?: boolean; image?: string; text: string; meta: React.ReactNode }) {
  return (
    <div className="msg" style={{ flexShrink: 0, alignSelf: out ? "flex-end" : "flex-start", maxWidth: "65%", opacity: faded ? 0.7 : 1 }}>
      <div style={{ background: out ? "var(--accent)" : "var(--bubble)", color: out ? "var(--onaccent)" : "var(--text)", boxShadow: "0 1px 2px rgba(0,0,0,0.12)", padding: "10px 14px", borderRadius: out ? "16px 16px 4px 16px" : "16px 16px 16px 4px", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
        {image && (
          <a href={image} target="_blank" rel="noreferrer">
            <img src={image} alt="Photo from customer" style={{ display: "block", width: 240, maxWidth: "100%", height: 220, objectFit: "contain", borderRadius: 10 }} />
          </a>
        )}
        {image && text === "📷 Photo" ? null : withIcon(text)}
      </div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3, display: "flex", gap: 5, alignItems: "center", justifyContent: out ? "flex-end" : "flex-start" }}>
        {meta}
      </div>
    </div>
  );
}

// ---------- browser storage (keep the same chat after reload) ----------
function load(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // ignore if storage is unavailable
  }
}

const CSS = `
.ibx{--bg:#ffffff;--soft:#f4f4f8;--text:#2d2b5a;--muted:#7c7a99;--line:#e7e6f0;--active:#eeedfb;--accent:#4f46e5;--onaccent:#ffffff;--bubble:#ffffff;
  position:fixed;inset:0;box-sizing:border-box;overflow:hidden;
  display:flex;flex-direction:column;background:var(--bg);color:var(--text);
  font-family:${inter.style.fontFamily},Arial,sans-serif;-webkit-font-smoothing:antialiased}
.ibx[data-theme="dark"]{--bg:#15141f;--soft:#0f0e17;--text:#eceaff;--muted:#9a98b8;--line:#2b2a3d;--active:#24223a;--accent:#7c74ff;--bubble:#1f1e2d;color-scheme:dark}
.ibx button,.ibx textarea{font-family:inherit;color:inherit}
.ibx button{cursor:pointer}
.ibx button:disabled{cursor:default;opacity:.55}
.ibx .btn{padding:7px 14px;border-radius:8px;border:1px solid var(--line);background:var(--bg);font-size:13px;display:inline-flex;align-items:center;gap:8px}
.ibx .pill{padding:4px 12px;border-radius:999px;border:1px solid var(--line);background:var(--bg);font-size:12px;text-transform:capitalize}
.ibx .pill.on{background:var(--accent);border-color:var(--accent);color:var(--onaccent)}
.ibx .row{display:flex;gap:12px;padding:12px 14px;border-bottom:1px solid var(--line);border-left:3px solid transparent;cursor:pointer}
.ibx .row:hover{background:var(--soft)}
.ibx .row.on{background:var(--active);border-left-color:var(--accent)}
.ibx .send{min-width:120px;justify-content:center;background:var(--accent);border:none;color:var(--onaccent);font-size:14px}
.ibx .spin{width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:ibx-spin .7s linear infinite;display:inline-block}
.ibx .sk{background:var(--line);border-radius:10px;animation:ibx-pulse 1.2s ease-in-out infinite}
.ibx .msg{animation:ibx-in .3s ease-out}
@keyframes ibx-in{from{opacity:0;transform:translateY(8px)}}
@keyframes ibx-spin{to{transform:rotate(360deg)}}
@keyframes ibx-pulse{50%{opacity:.4}}
@media (prefers-reduced-motion:reduce){.ibx .spin,.ibx .sk,.ibx .msg{animation:none}}
`;

function ListSkeleton() {
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} style={{ display: "flex", gap: 12, padding: "12px 14px" }}>
          <div className="sk" style={{ width: 40, height: 40, borderRadius: "50%" }} />
          <div style={{ flex: 1 }}>
            <div className="sk" style={{ height: 12, width: "55%", marginBottom: 8 }} />
            <div className="sk" style={{ height: 10, width: "85%" }} />
          </div>
        </div>
      ))}
    </>
  );
}

function ChatSkeleton() {
  return (
    <>
      {[45, 30, 55, 35].map((w, i) => (
        <div key={i} className="sk" style={{ height: 44, width: `${w}%`, flexShrink: 0, alignSelf: i % 2 ? "flex-end" : "flex-start" }} />
      ))}
    </>
  );
}

// ---------- page ----------
export default function InboxPage() {
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [convs, setConvs] = useState<Conv[]>([]);
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [status, setStatus] = useState<"open" | "closed">("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConvDetail | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<{ convId: string; body: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<string | null>(null);
  const listSeq = useRef(0);
  const scrolledFor = useRef<string | null>(null);
  selectedRef.current = selectedId;

  const reply = selectedId ? drafts[selectedId] ?? "" : "";
  const setReply = (id: string, text: string) => setDrafts((d) => ({ ...d, [id]: text }));
  const sending = pending !== null;

  // first load: restore theme, filters and selected chat
  useEffect(() => {
    const t = load("inbox.theme");
    setTheme(t === "dark" || t === "light" ? t : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const c = load("inbox.channel") as "all" | Channel | null;
    if (c && CHANNEL_FILTERS.includes(c)) setChannel(c);
    if (load("inbox.status") === "closed") setStatus("closed");
    setSelectedId(load("inbox.selected"));
    setReady(true);
  }, []);

  const loadList = useCallback(async () => {
    const seq = ++listSeq.current;
    try {
      const qs = new URLSearchParams({ status });
      if (channel !== "all") qs.set("channel", channel);
      const r = await authFetch(`/api/inbox/conversations?${qs.toString()}`);
      if (seq !== listSeq.current) return;
      if (r.status === 401 || r.status === 403) return setDenied(true);
      if (!r.ok) return setError(`Server error (${r.status}).`);
      const d = await r.json();
      if (seq !== listSeq.current) return;
      setConvs(d.conversations ?? []);
      setError("");
    } catch {
      if (seq === listSeq.current) setError("Network error.");
    } finally {
      if (seq === listSeq.current) setLoaded(true);
    }
  }, [channel, status]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const r = await authFetch(`/api/inbox/conversations/${id}`);
      if (id !== selectedRef.current) return;
      if (r.status === 401 || r.status === 403) return setDenied(true);
      if (r.status === 404 || r.status === 400) {
        save("inbox.selected", null);
        return setSelectedId(null);
      }
      if (!r.ok) return;
      const d = await r.json();
      if (id !== selectedRef.current) return;
      setDetail(d.conversation);
      setMessages(d.messages ?? []);
    } catch {
      // the next poll will retry
    }
  }, []);

  // refresh the list every 10s
  useEffect(() => {
    if (!ready) return;
    loadList();
    const t = setInterval(loadList, 10000);
    return () => clearInterval(t);
  }, [ready, loadList]);

  // refresh the open chat every 10s
  useEffect(() => {
    if (!ready || !selectedId) return;
    loadDetail(selectedId);
    const t = setInterval(() => loadDetail(selectedId), 10000);
    return () => clearInterval(t);
  }, [ready, selectedId, loadDetail]);

  // jump to the bottom on open, scroll smoothly for new messages
  useEffect(() => {
    if (!messages.length && !pending) return;
    // scroll only the message area, never the whole page
    const box = chatRef.current;
    box?.scrollTo({ top: box.scrollHeight, behavior: scrolledFor.current === selectedId ? "smooth" : "auto" });
    scrolledFor.current = selectedId;
  }, [messages.length, pending, selectedId]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    save("inbox.theme", next);
  }

  function changeChannel(c: "all" | Channel) {
    if (c === channel) return;
    setLoaded(false);
    setConvs([]);
    setChannel(c);
    save("inbox.channel", c);
  }

  function changeStatus(s: "open" | "closed") {
    if (s === status) return;
    setLoaded(false);
    setConvs([]);
    setStatus(s);
    save("inbox.status", s);
  }

  function selectConversation(id: string) {
    if (id === selectedId) return;
    scrolledFor.current = null;
    setDetail(null);
    setMessages([]);
    setSendError("");
    setSelectedId(id);
    save("inbox.selected", id);
  }

  async function sendReply() {
    const id = selectedId;
    const body = reply.trim();
    if (!body || !id || sending) return;
    setPending({ convId: id, body });
    setReply(id, "");
    setSendError("");
    try {
      const r = await authFetch(`/api/inbox/conversations/${id}`, { method: "POST", body: JSON.stringify({ body }) });
      if (!r.ok) throw new Error(`Reply failed (${r.status}).`);
      const d = await r.json();
      if (id === selectedRef.current) {
        setMessages((prev) => (prev.some((m) => m.id === d.message.id) ? prev : [...prev, d.message]));
      }
      if (d.message.status === "failed") {
        setReply(id, body); // keep the text so it can be sent again
        if (id === selectedRef.current) setSendError("Message was not sent. Please try again.");
      }
      loadList();
    } catch (e) {
      setReply(id, body); // put the text back in the box
      setSendError(e instanceof Error && e.message.startsWith("Reply") ? e.message : "Network error. Reply was not sent.");
    } finally {
      setPending(null);
    }
  }

  async function setConvStatus(next: "open" | "closed") {
    if (!selectedId || changing) return;
    setChanging(true);
    try {
      const r = await authFetch(`/api/inbox/conversations/${selectedId}`, { method: "PATCH", body: JSON.stringify({ status: next }) });
      if (r.ok) {
        await loadDetail(selectedId);
        await loadList();
      } else setError(`Status change failed (${r.status}).`);
    } catch {
      setError("Network error.");
    } finally {
      setChanging(false);
    }
  }

  if (denied) {
    return (
      <div className="ibx" data-theme={theme} style={{ alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24 }}>
        <style>{CSS}</style>
        <h1 style={{ fontSize: 28, marginBottom: 8 }}>Access Denied</h1>
        <p style={{ color: "var(--muted)" }}>Please open this page from your Shopify admin.</p>
      </div>
    );
  }

  const muted = { color: "var(--muted)" };

  return (
    <div className="ibx" data-theme={theme}>
      <style>{CSS}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
        <Link href="/pages/admin" style={{ fontSize: 13, color: "var(--accent)", textDecoration: "none" }}>
          ← Back to Dashboard
        </Link>
        <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0, flex: 1 }}>Inbox</h1>
        {error && <span style={{ fontSize: 12, color: "#ef4444" }}>{error}</span>}
        <button className="btn" onClick={toggleTheme}>{theme === "dark" ? "☀️ Light" : "🌙 Dark"}</button>
      </div>

      <div style={{ flex: 1, display: "flex", minHeight: 0, borderBottom: "1px solid var(--line)" }}>
        <div style={{ width: 360, borderRight: "1px solid var(--line)", display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div style={{ padding: 10, display: "flex", flexWrap: "wrap", gap: 6, borderBottom: "1px solid var(--line)" }}>
            {CHANNEL_FILTERS.map((c) => (
              <button key={c} className={`pill${channel === c ? " on" : ""}`} onClick={() => changeChannel(c)}>{c}</button>
            ))}
            <span style={{ width: "100%", height: 0 }} />
            {(["open", "closed"] as const).map((s) => (
              <button key={s} className={`pill${status === s ? " on" : ""}`} onClick={() => changeStatus(s)}>{s}</button>
            ))}
          </div>

          <div style={{ flex: 1, overflowY: "auto" }}>
            {!loaded && <ListSkeleton />}
            {loaded && convs.length === 0 && <p style={{ padding: 16, fontSize: 13, ...muted }}>No conversations.</p>}
            {convs.map((c) => (
              <div key={c.id} className={`row${c.id === selectedId ? " on" : ""}`} onClick={() => selectConversation(c.id)}>
                <Avatar name={displayName(c)} color={CHANNEL_COLOR[c.channel]} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: 14, fontWeight: 600, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName(c)}</strong>
                    <span style={{ fontSize: 11, ...muted }}>{timeLabel(c.last_message_at)}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3 }}>
                    <span style={{ fontSize: 12, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...muted }}>
                      {c.last_direction === "out" ? <>You: {withIcon(c.last_body)}</> : withIcon(cleanBody(c.last_body))}
                    </span>
                    {c.unread_count > 0 && c.id !== selectedId && (
                      <span style={{ background: "#ef4444", color: "#fff", borderRadius: 999, fontSize: 11, padding: "1px 7px" }}>{c.unread_count}</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: CHANNEL_COLOR[c.channel], marginTop: 2, textTransform: "capitalize" }}>
                    {c.channel}
                    {c.subject ? ` · ${c.subject}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }}>
          {!selectedId && (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, background: "var(--soft)", ...muted }}>
              {ready ? "Select a conversation" : <span className="spin" />}
            </div>
          )}

          {selectedId && (
            <>
              <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", gap: 12, minHeight: 41 }}>
                {detail ? (
                  <>
                    <Avatar name={displayName(detail)} color={CHANNEL_COLOR[detail.channel]} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{displayName(detail)}</div>
                      <div style={{ fontSize: 12, ...muted }}>
                        <span style={{ color: CHANNEL_COLOR[detail.channel], textTransform: "capitalize" }}>{detail.channel}</span>
                        {detail.contact_email ? ` · ${detail.contact_email}` : ""}
                        {detail.contact_phone ? ` · ${detail.contact_phone}` : ""}
                        {detail.subject ? ` · ${detail.subject}` : ""}
                      </div>
                    </div>
                    <button className="btn" disabled={changing} onClick={() => setConvStatus(detail.status === "open" ? "closed" : "open")}>
                      {changing && <span className="spin" />}
                      {detail.status === "open" ? "Close" : "Reopen"}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="sk" style={{ width: 40, height: 40, borderRadius: "50%" }} />
                    <div className="sk" style={{ width: 200, height: 14 }} />
                  </>
                )}
              </div>

              <div ref={chatRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "16px 24px", display: "flex", flexDirection: "column", gap: 10, background: "var(--soft)" }}>
                {!detail && <ChatSkeleton />}
                {messages.map((m, i) => {
                  const newDay = i === 0 || dayLabel(messages[i - 1].created_at) !== dayLabel(m.created_at);
                  return (
                    <Fragment key={m.id}>
                      {newDay && (
                        <div style={{ alignSelf: "center", fontSize: 11, background: "var(--line)", borderRadius: 999, padding: "3px 10px", ...muted }}>
                          {dayLabel(m.created_at)}
                        </div>
                      )}
                      <Bubble
                        out={m.direction === "out"}
                        image={m.attachments?.[0]?.url}
                        text={m.direction === "out" ? m.body ?? "" : cleanBody(m.body)}
                        meta={
                          <>
                            {new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {m.direction === "out" &&
                              (m.status === "failed" ? <span style={{ color: "#ef4444", fontWeight: 600 }}>· ⚠ Not sent</span> : ` · ${m.status}`)}
                          </>
                        }
                      />
                    </Fragment>
                  );
                })}
                {pending && pending.convId === selectedId && (
                  <Bubble out faded text={pending.body} meta={<><span className="spin" style={{ width: 10, height: 10 }} /> Sending…</>} />
                )}
              </div>

              <div style={{ padding: 12, borderTop: "1px solid var(--line)" }}>
                {detail?.channel === "email" && (
                  <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
                    Note: Your reply may land in the customer&apos;s spam folder. If needed, ask them to check it.
                  </div>
                )}
                {sendError && <div style={{ fontSize: 12, color: "#ef4444", marginBottom: 6 }}>{sendError}</div>}
                <div style={{ display: "flex", gap: 8 }}>
                  {(detail?.channel === "whatsapp" || detail?.channel === "instagram") && (
                    <ImageSend
                      key={selectedId}
                      conversationId={selectedId}
                      onSent={(msg) => {
                        if (detail.id === selectedRef.current) setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
                        loadList();
                      }}
                    />
                  )}
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(selectedId, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        sendReply();
                      }
                    }}
                    placeholder="Type a reply… (Enter = send, Shift+Enter = new line)"
                    rows={2}
                    maxLength={4000}
                    style={{ flex: 1, resize: "none", padding: 10, borderRadius: 8, border: "1px solid var(--line)", background: "var(--bg)", fontSize: 14 }}
                  />
                  <button className="btn send" onClick={sendReply} disabled={sending || !reply.trim()}>
                    {sending && <span className="spin" />}
                    {sending ? "Sending" : "Send"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}