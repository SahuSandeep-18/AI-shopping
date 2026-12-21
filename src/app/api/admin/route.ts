import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";

const deny = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET(req: Request) {
  if (!requireAdmin(req)) return deny();

  try {
    const totalFaqs = await pool.query(`SELECT count(*) FROM faqs`);
    const todayMessages = await pool
      .query(`SELECT count(*) FROM messages WHERE DATE(created_at) = CURRENT_DATE`)
      .catch(() => ({ rows: [{ count: 0 }] }));
    const pendingFaqs = await pool.query(`SELECT count(*) FROM faqs WHERE status = 'pending'`);

    // all pending (up to 200) + latest 300 approved
    const recentFaqs = await pool.query(`
      (SELECT * FROM faqs WHERE status = 'pending' ORDER BY id DESC LIMIT 200)
      UNION ALL
      (SELECT * FROM faqs WHERE status = 'approved' ORDER BY id DESC LIMIT 300)
    `);

    const wishlist = await pool
      .query(
        `SELECT id, session_id, product_id, product_title, price, image, url, created_at
         FROM wishlist_items ORDER BY created_at DESC LIMIT 50`,
      )
      .catch(() => ({ rows: [] }));

    const funnel = await pool
      .query(`
        SELECT COUNT(*) FILTER (WHERE type = 'product_click') AS clicks,
               COUNT(*) FILTER (WHERE type = 'options_open') AS options_opened,
               COUNT(*) FILTER (WHERE type = 'cart_add') AS added_to_cart,
               COUNT(*) FILTER (WHERE type = 'checkout_click') AS checkout_clicks
        FROM events`)
      .catch(() => ({ rows: [{ clicks: 0, options_opened: 0, added_to_cart: 0, checkout_clicks: 0 }] }));

    const topProducts = await pool
      .query(`
        SELECT product_title, COUNT(*) AS clicks FROM events
        WHERE type = 'product_click' GROUP BY product_title ORDER BY clicks DESC LIMIT 5`)
      .catch(() => ({ rows: [] }));

    return NextResponse.json({
      stats: {
        totalFaqs: totalFaqs.rows[0].count,
        todayMessages: todayMessages.rows[0].count,
        pendingFaqs: pendingFaqs.rows[0].count,
      },
      recentFaqs: recentFaqs.rows,
      wishlist: wishlist.rows,
      funnel: funnel.rows[0],
      topProducts: topProducts.rows,
    });
  } catch (e) {
    console.error("[admin GET]", e);
    return NextResponse.json({ error: "Failed to fetch data" }, { status: 500 });
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: Request) {
  if (!requireAdmin(req)) return deny();

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const action = str(body?.action, 20);
  const id = String(body?.id ?? "");
  const question = str(body?.question, 250);
  const answer = str(body?.answer, 3000);
  const category = str(body?.category, 80) || "General";
  const status = str(body?.status, 20);

  const needsId = ["delete", "update_status", "update"].includes(action);
  if (needsId && !/^\d+$/.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  try {
    if (action === "add") {
      if (question.length < 8 || answer.length < 10) {
        return NextResponse.json({ error: "Question or answer is too short" }, { status: 400 });
      }
      await pool.query(`INSERT INTO faqs (question, answer, category, status) VALUES ($1, $2, $3, 'approved')`, [
        question,
        answer,
        category,
      ]);
    } else if (action === "delete") {
      await pool.query(`DELETE FROM faqs WHERE id = $1`, [id]);
    } else if (action === "update_status") {
      if (!["approved", "pending"].includes(status)) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }
      await pool.query(`UPDATE faqs SET status = $1 WHERE id = $2`, [status, id]);
    } else if (action === "update") {
      if (question.length < 8 || answer.length < 10) {
        return NextResponse.json({ error: "Question or answer is too short" }, { status: 400 });
      }
      await pool.query(`UPDATE faqs SET question = $1, answer = $2, category = $3, status = 'approved' WHERE id = $4`, [
        question,
        answer,
        category,
        id,
      ]);
    } else {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  } catch (e: any) {
    if (e?.code === "23505") return NextResponse.json({ error: "This question already exists" }, { status: 409 });
    console.error("[admin POST]", e);
    return NextResponse.json({ error: "Action failed" }, { status: 500 });
  }
}