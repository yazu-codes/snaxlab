import { NextResponse } from "next/server";
import { readerHandler } from "@/lib/readers";
import { linkNfc } from "@/lib/services";

/** POST { memberId, uid } → links the tapped card to that member. Needs link permission. */
export const POST = readerHandler(async (r, body) => {
  if (!r.canLink) throw NextResponse.json({ error: "forbidden" }, { status: 403 });
  return linkNfc(String(body.memberId ?? ""), String(body.uid ?? ""));
});
