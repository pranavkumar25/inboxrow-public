import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { deleteCampaignResources } from "@/server/google/cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Days a completed campaign's Google Sheet + Apps Script are kept before the
 * cron deletes them. The grace window lets the script's `checkReplies` trigger
 * still catch late replies/bounces before the engine is removed.
 */
const GRACE_DAYS = Number(process.env.RESOURCE_CLEANUP_GRACE_DAYS ?? "7");

/**
 * Scheduled cleanup (Vercel Cron, daily): delete the Google artifacts of
 * campaigns that finished at least GRACE_DAYS ago, so the sending engine doesn't
 * linger in the sender's Drive where they could open it. A campaign flips to
 * COMPLETED automatically once every contact is terminal (see
 * maybeCompleteCampaign), and `updatedAt` marks that moment.
 *
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the CRON_SECRET
 * env var is set — that's the only accepted caller.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const cutoff = new Date(Date.now() - GRACE_DAYS * 86_400_000);
  const due = await prisma.campaign.findMany({
    where: {
      status: "COMPLETED",
      resourcesDeletedAt: null,
      updatedAt: { lt: cutoff },
      OR: [{ spreadsheetId: { not: null } }, { scriptId: { not: null } }],
    },
    select: { id: true },
    take: 25,
  });

  let deleted = 0;
  let failed = 0;
  for (const c of due) {
    try {
      await deleteCampaignResources(c.id);
      deleted++;
    } catch (err) {
      // A per-campaign failure never fails the batch — it retries next run.
      failed++;
      console.error(`[cleanup-resources] campaign ${c.id} failed`, err);
    }
  }

  return NextResponse.json({ scanned: due.length, deleted, failed });
}
