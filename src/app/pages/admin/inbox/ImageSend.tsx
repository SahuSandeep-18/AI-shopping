"use client";

import { useEffect, useRef, useState } from "react";

export type SentMessage = {
  id: string;
  direction: "in" | "out";
  body: string | null;
  attachments?: { type: string; url: string }[] | null;
  status: string;
  created_at: string;
};

type ShopifyGlobal = { shopify?: { idToken?: () => Promise<string> } };

async function getToken() {
  const s = (window as unknown as ShopifyGlobal).shopify;
  if (s?.idToken) return s.idToken();
  return new URLSearchParams(window.location.search).get("id_token");
}

// Attach button: pick a photo, preview it, add a caption and send
export default function ImageSend({ conversationId, onSent }: { conversationId: string; onSent: (m: SentMessage) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [caption, setCaption] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file) return setPreview("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function close() {
    setFile(null);
    setCaption("");
    setError("");
    if (input.current) input.current.value = "";
  }

  function pick(f: File | undefined) {
    if (!f) return;
    setError("");
    if (f.size > 5 * 1024 * 1024) setError("Image must be 5 MB or smaller.");
    setFile(f);
  }

  async function send() {
    if (!file || sending) return;
    setSending(true);
    setError("");
    try {
      const form = new FormData();
      form.set("image", file);
      form.set("caption", caption);
      const token = await getToken();
      const r = await fetch(`/api/inbox/conversations/${conversationId}/image`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error ?? `Send failed (${r.status}).`);
      onSent(d.message);
      if (d.message.status === "failed") setError("Image was not sent. Please try again.");
      else close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ position: "relative", display: "flex" }}>
      <input ref={input} type="file" accept="image/jpeg,image/png" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" className="btn" title="Send a photo" aria-label="Send a photo" onClick={() => input.current?.click()} style={{ fontSize: 18 }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M11.35 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v5.35" />
          <path d="M14 2v5a1 1 0 0 0 1 1h5" />
          <path d="M14 19h6" />
          <path d="M17 16v6" />
        </svg>
      </button>

      {file && (
        <div style={{ position: "absolute", bottom: "calc(100% + 10px)", left: 0, width: 280, zIndex: 20, padding: 12, borderRadius: 14, border: "1px solid var(--line)", background: "var(--bg)", boxShadow: "0 8px 30px rgba(0,0,0,0.2)" }}>
          {preview && <img src={preview} alt="Selected photo" style={{ display: "block", width: "100%", height: 180, objectFit: "contain", borderRadius: 8 }} />}
          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
            placeholder="Add a caption (optional)"
            maxLength={1000}
            style={{ width: "100%", boxSizing: "border-box", marginTop: 8, padding: 8, borderRadius: 8, border: "1px solid var(--line)", background: "transparent", color: "inherit", fontFamily: "inherit" }}
          />
          {error && <div style={{ fontSize: 12, color: "#ef4444", marginTop: 6 }}>{error}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
            <button type="button" className="btn" onClick={close} disabled={sending}>Cancel</button>
            <button type="button" className="btn send" onClick={send} disabled={sending || file.size > 5 * 1024 * 1024}>
              {sending && <span className="spin" />}
              {sending ? "Sending" : "Send photo"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}