"use client";

import { useEffect, useState } from "react";

declare global {
  interface Window {
    shopify?: { idToken?: () => Promise<string> };
  }
}

// Loads Shopify App Bridge so we can get a signed session token
function loadAppBridge(): Promise<void> {
  return new Promise((resolve) => {
    if (window.shopify?.idToken) return resolve();

    const key = process.env.NEXT_PUBLIC_SHOPIFY_API_KEY;
    if (key && !document.querySelector('meta[name="shopify-api-key"]')) {
      const m = document.createElement("meta");
      m.name = "shopify-api-key";
      m.content = key;
      document.head.appendChild(m);
    }

    if (document.querySelector("script[data-app-bridge], script[src*='app-bridge.js']")) return resolve();
    const s = document.createElement("script");
    s.src = "https://cdn.shopify.com/shopifycloud/app-bridge.js";
    s.dataset.appBridge = "1";
    s.onload = () => resolve();
    s.onerror = () => resolve();
    document.head.appendChild(s);
  });
}

async function getToken(): Promise<string | null> {
  await loadAppBridge();
  for (let i = 0; i < 20; i++) {
    // App Bridge needs a moment to start
    if (window.shopify?.idToken) {
      try {
        return await window.shopify.idToken();
      } catch {
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  // fallback: Shopify adds id_token to the URL on the first load
  return new URLSearchParams(window.location.search).get("id_token");
}

async function authFetch(input: string, init: RequestInit = {}) {
  const token = await getToken();
  return fetch(input, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

export default function AdminDashboard() {
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"overview" | "approvals" | "faqs" | "wishlist" | "events">("overview");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newFaq, setNewFaq] = useState({ question: "", answer: "", category: "General" });
  const [editFaqId, setEditFaqId] = useState<string | null>(null);
  const [editFaqData, setEditFaqData] = useState({ question: "", answer: "", category: "" });

  // Loads the dashboard data. The server checks the Shopify session token.
  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin");
      if (res.status === 401 || res.status === 403) {
        setIsAuthorized(false);
        setAuthError("Session token rejected (" + res.status + ").");
      } else if (!res.ok) {
        setIsAuthorized(false);
        setAuthError("Server error (" + res.status + ").");
      } else {
        setData(await res.json());
        setIsAuthorized(true);
      }
    } catch (err) {
      console.error(err);
      setIsAuthorized(false);
      setAuthError("Authentication failed.");
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);