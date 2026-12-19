import { NextResponse } from "next/server";
import { runJobs } from "@/lib/jobs";

/** Alternative trigger for the scheduled jobs: GET /api/cron with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ log: await runJobs() });
}
