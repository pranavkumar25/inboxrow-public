import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { SEND_GAP_SECONDS, BATCH_SIZE } from "@/server/sendState";
import { claimSends } from "@/server/sendBatch";
import { senderFromSecret } from "@/server/google/sharedScript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The shared Apps Script's send poll, made by each sender's own trigger. One
 * call covers all of that sender's SHARED_SCRIPT campaigns (rotated so none
 * starves), using the same claimSends as every other transport. 401 with
 * `revoked` tells the script to remove its triggers (disconnected or switched).
 */
export async function GET(req: Request) {
  const conn = await senderFromSecret(req.headers.get("x-sender-secret"));
  if (!conn) return NextResponse.json({ error: "unauthorized", revoked: true }, { status: 401 });

  await prisma.googleSendingConnection.update({
    where: { id: conn.id },
    data: { lastSyncAt: new Date() },
  });

  const maxParam = Number(new URL(req.url).searchParams.get("max"));
  let left = Number.isFinite(maxParam) && maxParam > 0 ? Math.floor(maxParam) : BATCH_SIZE;

  const campaigns = await prisma.campaign.findMany({
    where: {
      organizationId: conn.organizationId,
      createdById: conn.userId,
      transport: "SHARED_SCRIPT",
      status: "ACTIVE",
    },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  const start = campaigns.length ? Math.floor(Date.now() / (5 * 60_000)) % campaigns.length : 0;
  const rotated = campaigns.slice(start).concat(campaigns.slice(0, start));

  const sends = [];
  for (const campaign of rotated) {
    if (left < 1) break;
    const batch = await claimSends(campaign, { max: left });
    left -= batch.length;
    for (const s of batch) {
      sends.push({
        campaignId: campaign.id,
        contactId: s.contactId,
        email: s.email,
        stepOrder: s.stepOrder,
        isFollowup: s.isFollowup,
        threadId: s.threadId,
        raw: s.raw,
      });
    }
  }
  return NextResponse.json({ gapSeconds: SEND_GAP_SECONDS, sends });
}
