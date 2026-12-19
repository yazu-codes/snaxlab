import { NextResponse } from "next/server";
import { pairReader } from "@/lib/readers";

/** POST { code } → { token, name, canLink }. One-time; the code is consumed. */
export async function POST(req: Request) {
  const { code } = (await req.json().catch(() => ({}))) as { code?: string };
  const r = code ? await pairReader(code) : null;
  if (!r) return NextResponse.json({ error: "invalid_code" }, { status: 400 });
  return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
}
