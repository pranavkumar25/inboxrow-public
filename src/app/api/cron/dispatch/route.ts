import { NextResponse } from "next/server";
import { runDispatch } from "@/server/gmail/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The direct (GMAIL_API) sender's heartbeat: call this once a minute.
 *
 * Triggered by Vercel Cron (Pro plan, `* * * * *` in vercel.json) or, on any
 * plan, by Supabase pg_cron + pg_net (see SETUP.md). Auth matches the other
 * crons: `Authorization: Bearer <CRON_SECRET>` is the only accepted caller.
 *
 * Each run works for at most ~50s so it always finishes inside the 60s
 * function limit; leases on each mailbox make overlapping runs harmless.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await runDispatch({ budgetMs: 50_000 });
  return NextResponse.json(result);
}

// pg_net and some schedulers send POST; accept both.
export const POST = GET;
