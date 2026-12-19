import { NextResponse } from "next/server";
import { readerHandler } from "@/lib/readers";
import { searchMembersByName } from "@/lib/services";

/** GET ?q=name → up to 10 members (for linking a new card). Needs link permission. */
export const GET = readerHandler(async (r, _b, req) => {
  if (!r.canLink) throw NextResponse.json({ error: "forbidden" }, { status: 403 });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const rows = await searchMembersByName(q);
  return rows.map(({ nfcUid, ...m }) => ({ ...m, hasNfc: Boolean(nfcUid) }));
});
