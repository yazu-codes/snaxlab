import { readerHandler } from "@/lib/readers";
import { describeMember, markCollected } from "@/lib/services";

/** POST { orderId, memberId } → marks today's meal collected, returns the updated card. */
export const POST = readerHandler(async (r, body) => {
  await markCollected(String(body.orderId ?? ""), { readerId: r.id });
  return describeMember(String(body.memberId ?? ""));
});
