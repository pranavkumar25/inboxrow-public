import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { deleteCampaignResources } from "@/server/google/cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Days a completed campaign stays attached to its sender's script before the
 * cron retires it. The grace window lets `checkReplies` still catch late
 * replies/bounces first.
 */
const GRACE_DAYS = Number(process.env.RESOURCE_CLEANUP_GRACE_DAYS ?? "7");

/**
 * Scheduled cleanup (Vercel Cron, daily): retire campaigns that finished at
 * least GRACE_DAYS ago — detach them from the sender's shared script (which is
 * kept for their next campaign), or delete a legacy campaign's Sheet. A campaign
 * flips to COMPLETED automatically once every contact is terminal (see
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
