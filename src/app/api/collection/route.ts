import { connection } from "next/server";
import { defaultGrid } from "@/lib/agent/graph";

export async function GET() {
  await connection();
  try {
    const { products } = await defaultGrid();
    return Response.json({ products }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[collection]", e);
    return Response.json({ products: [] });
  }
}