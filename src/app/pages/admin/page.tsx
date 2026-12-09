"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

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

  // 🔒 SECURITY CHECK
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const shop = params.get("shop");
        const host = params.get("host");

        const isLocalhost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

        // Agar Shopify ke andar nahi hai, par localhost par hai (Tester ke liye)
        if (!shop && !host && isLocalhost) {
           setIsAuthorized(true);
           setLoading(false);
           return;
        }

        // Agar live domain par hai aur shop/host nahi hai, toh block karo
        if (!shop || !host) {
          setAuthError("Access Denied. You must open this app from Shopify Admin.");
          setLoading(false);
          return;
        }

        setIsAuthorized(true);
      } catch (err) {
        setAuthError("Authentication failed.");
      }
      setLoading(false);
    };

    checkAuth();
  }, []);

  const fetchData = async () => {
    if (!isAuthorized) return;
    setLoading(true);
    try {
      const res = await fetch("/api/admin");
      const json = await res.json();
      setData(json);
    } catch (err) { console.error(err); }
    setLoading(false);
  };

  useEffect(() => { if (isAuthorized) fetchData(); }, [isAuthorized]);

  const handleAddFaq = async () => {
    await fetch("/api/admin", { method: "POST", body: JSON.stringify({ action: "add", ...newFaq }) });
    setIsModalOpen(false);
    setNewFaq({ question: "", answer: "", category: "General" });
    fetchData();
  };

  const handleDeleteFaq = async (id: string) => {
    if(confirm("Are you sure you want to reject/delete this?")) {
      await fetch("/api/admin", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
      fetchData();
    }
  };

  const handleApproveFaq = async (id: string) => {
    await fetch("/api/admin", { method: "POST", body: JSON.stringify({ action: "update_status", id, status: "approved" }) });
    fetchData();
  };

  const handleUpdateFaq = async () => {
    await fetch("/api/admin", { method: "POST", body: JSON.stringify({ action: "update", id: editFaqId, ...editFaqData }) });
    setEditFaqId(null);
    fetchData();
  };

  // 🔒 SECURITY LOCK SCREEN
  if (!isAuthorized) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-gray-50 p-4 text-center">
        <div className="rounded-xl border border-red-200 bg-white p-8 shadow-sm max-w-md">
          <h1 className="mb-2 text-2xl font-bold text-red-600">Access Denied</h1>
          <p className="text-gray-600 mb-6">{authError || "You must open this app from your Shopify Admin dashboard."}</p>
          <a href="https://admin.shopify.com" className="rounded-lg bg-[#2D2B5A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1a1838]">Go to Shopify Admin</a>
        </div>
      </div>
    );
  }

  if (loading || !data) return <div className="flex h-screen items-center justify-center bg-gray-50 text-[#2D2B5A]"><p className="animate-pulse text-lg font-medium">Loading Dashboard...</p></div>;

  const pendingFaqs = data.recentFaqs.filter((f: any) => f.status === "pending");
  const approvedFaqs = data.recentFaqs.filter((f: any) => f.status === "approved");

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <header className="border-b border-gray-200 bg-white px-6 py-4 shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <h1 className="font-serif text-2xl font-semibold text-[#2D2B5A]">Ouros AI Dashboard</h1>
          <a href="https://admin.shopify.com" className="text-sm font-medium text-gray-500 hover:text-black">&larr; Back to Shopify</a>
        </div>
      </header>

      <main className="mx-auto mt-8 max-w-6xl px-6">
        {/* STATS CARDS */}
        <div className="mb-8 grid grid-cols-1 gap-6 sm:grid-cols-3">
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Total FAQs</p><p className="mt-2 text-3xl font-semibold text-[#2D2B5A]">{data.stats.totalFaqs}</p></div>
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Messages Today</p><p className="mt-2 text-3xl font-semibold text-[#534AB7]">{data.stats.todayMessages}</p></div>
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Pending Approvals</p><p className="mt-2 text-3xl font-semibold text-orange-500">{data.stats.pendingFaqs}</p></div>
        </div>

        {/* TABS */}
        <div className="mb-6 flex space-x-1 rounded-xl bg-gray-200/60 p-1 overflow-x-auto">
          {["overview", "approvals", "faqs", "wishlist", "events"].map((tab) => {
            const isApprovals = tab === "approvals";
            const hasPending = isApprovals && pendingFaqs.length > 0;
            return (
              <button key={tab} onClick={() => setActiveTab(tab as any)}
                className={`relative flex-1 whitespace-nowrap rounded-lg py-2.5 px-4 text-sm font-medium transition-all ${
                  activeTab === tab ? isApprovals ? "bg-orange-500 text-white shadow" : "bg-white text-[#2D2B5A] shadow" : "text-gray-500 hover:text-gray-700"
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
                {hasPending && (
                  <span className="absolute top-2 right-2 flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500"></span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === "overview" && (
          <div className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
            <h2 className="mb-4 text-xl font-semibold text-[#2D2B5A]">Welcome to your Dashboard</h2>
            <p className="text-gray-600">Manage your Chatbot, review AI answers, and analyze your store's data.</p>
          </div>
        )}

        {/* APPROVALS TAB */}
        {activeTab === "approvals" && (
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-200 px-6 py-4">
              <h2 className="text-lg font-semibold text-[#2D2B5A]">Pending Approvals</h2>
              <p className="text-sm text-gray-500">Review answers generated by AI.</p>
            </div>
            {pendingFaqs.length === 0 ? (
              <div className="p-10 text-center text-gray-500">No pending approvals. You are all caught up! 🎉</div>
            ) : (
              <table className="w-full text-left text-sm text-gray-600">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr><th className="px-6 py-3 font-medium">User Prompt</th><th className="px-6 py-3 font-medium">AI Answer</th><th className="px-6 py-3 font-medium text-center">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pendingFaqs.map((faq: any) => (
                    <tr key={faq.id} className="hover:bg-gray-50">
                      <td className="max-w-xs px-6 py-4 font-medium text-[#2D2B5A]">{faq.question}</td>
                      <td className="max-w-md px-6 py-4 text-gray-500 line-clamp-3">{faq.answer}</td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-center gap-2">
                          <button onClick={() => handleApproveFaq(faq.id)} className="rounded bg-green-100 px-3 py-1 text-xs font-semibold text-green-700 hover:bg-green-200 transition">Approve</button>
                          <button onClick={() => { setEditFaqId(faq.id); setEditFaqData({ question: faq.question, answer: faq.answer, category: faq.category }); }} className="rounded bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-200 transition">Edit</button>
                          <button onClick={() => handleDeleteFaq(faq.id)} className="rounded bg-red-100 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-200 transition">Reject</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* FAQS TAB */}
        {activeTab === "faqs" && (
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
              <h2 className="text-lg font-semibold text-[#2D2B5A]">Manage FAQs (Approved)</h2>
              <button onClick={() => setIsModalOpen(true)} className="rounded-lg bg-[#2D2B5A] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1a1838]">+ Add New FAQ</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-gray-600">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr><th className="px-6 py-3 font-medium">Question</th><th className="px-6 py-3 font-medium">Answer</th><th className="px-6 py-3 font-medium">Category</th><th className="px-6 py-3 font-medium text-center">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {approvedFaqs.map((faq: any) => (
                    <tr key={faq.id} className="hover:bg-gray-50">
                      <td className="max-w-xs truncate px-6 py-4 font-medium text-[#2D2B5A]">{faq.question}</td>
                      <td className="max-w-xs truncate px-6 py-4">{faq.answer}</td>
                      <td className="px-6 py-4"><span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">{faq.category}</span></td>
                      <td className="px-6 py-4 text-center"><button onClick={() => handleDeleteFaq(faq.id)} className="text-red-500 hover:text-red-700 font-medium text-xs">Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* WISHLIST TAB */}
        {activeTab === "wishlist" && (
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-200 px-6 py-4"><h2 className="text-lg font-semibold text-[#2D2B5A]">User Wishlists</h2></div>
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr><th className="px-6 py-3 font-medium">Product</th><th className="px-6 py-3 font-medium">Price</th><th className="px-6 py-3 font-medium">Session ID</th><th className="px-6 py-3 font-medium">Date Added</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.wishlist?.length === 0 ? <tr><td colSpan={4} className="px-6 py-10 text-center text-gray-400">No wishlist items found.</td></tr> : data.wishlist?.map((w: any) => (
                  <tr key={w.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 flex items-center gap-3">
                      {w.image ? <img src={w.image} alt="product" className="h-10 w-10 rounded object-cover border" /> : <div className="h-10 w-10 rounded bg-gray-200 flex items-center justify-center text-xs">IMG</div>}
                      <a href={w.url} target="_blank" rel="noreferrer" className="font-medium text-[#2D2B5A] truncate max-w-[200px] hover:underline">{w.product_title}</a>
                    </td>
                    <td className="px-6 py-4 font-semibold text-[#534AB7]">${w.price}</td>
                    <td className="px-6 py-4 font-mono text-xs">{w.session_id}</td>
                    <td className="px-6 py-4">{new Date(w.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* EVENTS TAB */}
        {activeTab === "events" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-4">
              <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Product Clicks</p><p className="mt-2 text-2xl font-semibold text-[#2D2B5A]">{data.funnel?.clicks || 0}</p></div>
              <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Options Opened</p><p className="mt-2 text-2xl font-semibold text-[#2D2B5A]">{data.funnel?.options_opened || 0}</p></div>
              <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Added to Cart</p><p className="mt-2 text-2xl font-semibold text-green-600">{data.funnel?.added_to_cart || 0}</p></div>
              <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm"><p className="text-sm font-medium text-gray-500">Checkouts</p><p className="mt-2 text-2xl font-semibold text-blue-600">{data.funnel?.checkout_clicks || 0}</p></div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-200 px-6 py-4"><h2 className="text-lg font-semibold text-[#2D2B5A]">Top Clicked Products</h2></div>
              <table className="w-full text-left text-sm text-gray-600">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="px-6 py-3 font-medium">Product Title</th><th className="px-6 py-3 font-medium">Total Clicks</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {data.topProducts?.length === 0 ? <tr><td colSpan={2} className="px-6 py-4 text-center">No events recorded yet.</td></tr> : data.topProducts?.map((p: any, i: number) => (
                    <tr key={i} className="hover:bg-gray-50"><td className="px-6 py-4 font-medium text-[#2D2B5A]">{p.product_title}</td><td className="px-6 py-4 font-semibold text-[#534AB7]">{p.clicks}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* MODALS (Add & Edit) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <h3 className="mb-4 text-xl font-semibold text-[#2D2B5A]">Add New FAQ</h3>
            <div className="space-y-4">
              <div><label className="mb-1 block text-sm font-medium text-gray-700">Question</label><input type="text" value={newFaq.question} onChange={(e) => setNewFaq({...newFaq, question: e.target.value})} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-[#2D2B5A] focus:outline-none" /></div>
              <div><label className="mb-1 block text-sm font-medium text-gray-700">Answer</label><textarea value={newFaq.answer} onChange={(e) => setNewFaq({...newFaq, answer: e.target.value})} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-[#2D2B5A] focus:outline-none" rows={4} /></div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Category</label>
                <select value={newFaq.category} onChange={(e) => setNewFaq({...newFaq, category: e.target.value})} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-[#2D2B5A] focus:outline-none">
                  <option value="General">General</option><option value="Antique Diamond Jewelry">Antique Diamond Jewelry</option><option value="Lab Grown Diamond">Lab Grown Diamond</option><option value="Engagement Rings">Engagement Rings</option><option value="Shipping & Returns">Shipping & Returns</option>
                </select>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setIsModalOpen(false)} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">Cancel</button>
              <button onClick={handleAddFaq} className="rounded-lg bg-[#2D2B5A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1a1838]">Save FAQ</button>
            </div>
          </div>
        </div>
      )}

      {editFaqId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <h3 className="mb-4 text-xl font-semibold text-[#2D2B5A]">Edit & Approve FAQ</h3>
            <div className="space-y-4">
              <div><label className="mb-1 block text-sm font-medium text-gray-700">User Prompt</label><input type="text" value={editFaqData.question} onChange={(e) => setEditFaqData({...editFaqData, question: e.target.value})} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-[#2D2B5A] focus:outline-none bg-gray-50" /></div>
              <div><label className="mb-1 block text-sm font-medium text-gray-700">AI Answer (Edit this)</label><textarea value={editFaqData.answer} onChange={(e) => setEditFaqData({...editFaqData, answer: e.target.value})} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-[#2D2B5A] focus:outline-none" rows={4} /></div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Category</label>
                <select value={editFaqData.category} onChange={(e) => setEditFaqData({...editFaqData, category: e.target.value})} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-[#2D2B5A] focus:outline-none">
                  <option value="General">General</option><option value="Antique Diamond Jewelry">Antique Diamond Jewelry</option><option value="Lab Grown Diamond">Lab Grown Diamond</option><option value="Engagement Rings">Engagement Rings</option><option value="Shipping & Returns">Shipping & Returns</option>
                </select>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setEditFaqId(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">Cancel</button>
              <button onClick={handleUpdateFaq} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700">Save & Approve</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}