import { NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function GET() {
  try {
    const totalFaqs = await pool.query(`SELECT count(*) FROM faqs`);
    const todayMessages = await pool.query(`SELECT count(*) FROM messages WHERE DATE(created_at) = CURRENT_DATE`).catch(() => ({ rows: [{ count: 0 }] }));
    const pendingFaqs = await pool.query(`SELECT count(*) FROM faqs WHERE status = 'pending'`);
    
    // Dashboard ke liye saare pending aur latest 100 approved rows fetch karo
    const recentFaqs = await pool.query(`
      SELECT * FROM faqs 
      WHERE status = 'pending' 
      UNION ALL
      SELECT * FROM faqs 
      WHERE status = 'approved' 
      ORDER BY id DESC 
      LIMIT 150
    `);
    
    const wishlist = await pool.query(`
      SELECT id, session_id, product_id, product_title, price, image, url, created_at 
      FROM wishlist_items ORDER BY created_at DESC LIMIT 50
    `).catch(() => ({ rows: [] }));

    const funnel = await pool.query(`
      SELECT COUNT(*) FILTER (WHERE type = 'product_click') AS clicks, COUNT(*) FILTER (WHERE type = 'options_open') AS options_opened,
      COUNT(*) FILTER (WHERE type = 'cart_add') AS added_to_cart, COUNT(*) FILTER (WHERE type = 'checkout_click') AS checkout_clicks FROM events
    `).catch(() => ({ rows: [{ clicks: 0, options_opened: 0, added_to_cart: 0, checkout_clicks: 0 }] }));

    const topProducts = await pool.query(`
      SELECT product_title, COUNT(*) AS clicks FROM events WHERE type = 'product_click' GROUP BY product_title ORDER BY clicks DESC LIMIT 5
    `).catch(() => ({ rows: [] }));

    return NextResponse.json({
      stats: { totalFaqs: totalFaqs.rows[0].count, todayMessages: todayMessages.rows[0].count, pendingFaqs: pendingFaqs.rows[0].count },
      recentFaqs: recentFaqs.rows, wishlist: wishlist.rows, funnel: funnel.rows[0], topProducts: topProducts.rows
    });
  } catch (error) { return NextResponse.json({ error: "Failed to fetch data" }, { status: 500 }); }
}

export async function POST(req: Request) {
  const body = await req.json();
  const { action, id, question, answer, category, status } = body;

  try {
    if (action === "add") {
      await pool.query(`INSERT INTO faqs (question, answer, category, status) VALUES ($1, $2, $3, 'approved')`, [question, answer, category]);
    } else if (action === "delete") {
      await pool.query(`DELETE FROM faqs WHERE id=$1`, [id]);
    } else if (action === "update_status") {
      await pool.query(`UPDATE faqs SET status=$1 WHERE id=$2`, [status, id]);
    } else if (action === "update") {
      // Edit and Approve logic
      await pool.query(
        `UPDATE faqs SET question=$1, answer=$2, category=$3, status='approved' WHERE id=$4`,
        [question, answer, category, id]
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) { return NextResponse.json({ error: "Action failed" }, { status: 500 }); }
}