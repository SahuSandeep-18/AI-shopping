import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { pollEmail } from "@/lib/email";

function authorized(req: NextRequest) {
  const secret = process.env.MAIL_POLL_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await pollEmail());
  } catch (e) {
    console.error("email poll error", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}