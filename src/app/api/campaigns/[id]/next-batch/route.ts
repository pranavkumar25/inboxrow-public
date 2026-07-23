import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { verifyIngestSecret } from "@/server/crypto";
import { trackingBaseUrl } from "@/server/config";
import { renderSend } from "@/server/campaignRender";
import {
  TERMINAL_STATUSES,
  accountDailyLimit,
  BATCH_SIZE,
  SEND_GAP_SECONDS,
  CLAIM_TTL_MS,
  startOfUtcDay,
} from "@/server/sendState";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Local wall-clock hour (0-23) in a campaign's timezone. */
function localHour(tz: string, now: Date): number {
  try {
    const s = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now);
    return parseInt(s, 10);
  } catch {
    return now.getUTCHours();
  }
}

/**
 * The Apps Script polls this every few minutes and asks: "what should I send
 * right now?" The DB decides — only ACTIVE campaigns, inside their send window,
 * within the per-campaign AND per-account daily caps, and only contacts still
 * in the sequence. Returned contacts are CLAIMED so a re-poll (or a stray
 * script) can't be handed the same send twice. Everything is rendered here;
 * the script just sends it, paced one at a time.
 */
export async function GET(req: Request, { params }: Ctx) {
  if (!verifyIngestSecret(req.headers.get("x-ingest-secret"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const now = new Date();
  const empty = { gapSeconds: SEND_GAP_SECONDS, sends: [] };

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });
  if (!campaign) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  // Gate: only send for ACTIVE campaigns, inside the local send window.
  if (campaign.status !== "ACTIVE") return NextResponse.json(empty);
  const hour = localHour(campaign.timezone, now);
  if (hour < campaign.sendWindowStart || hour >= campaign.sendWindowEnd) {
    return NextResponse.json(empty);
  }

  // Daily budget: whichever cap bites first — this campaign's, the whole
  // account's shared Gmail limit, or one batch. The account limit depends on
  // the SENDER's account type: ~1,500/day on Workspace but only ~100/day on
  // consumer @gmail.com, so resolve the owner's connected address first.
  const senderConn = campaign.createdById
    ? await prisma.googleSendingConnection.findUnique({
        where: {
          organizationId_userId: {
            organizationId: campaign.organizationId,
            userId: campaign.createdById,
          },
        },
        select: { googleEmail: true },
      })
    : null;
  const senderDailyLimit = accountDailyLimit(senderConn?.googleEmail);

  const dayStart = startOfUtcDay(now);
  const [campaignSentToday, accountSentToday] = await Promise.all([
    prisma.event.count({
      where: { campaignId: id, type: "SENT", createdAt: { gte: dayStart } },
    }),
    prisma.event.count({
      where: {
        type: "SENT",
        // The per-Gmail-account daily cap: sum sends across every campaign owned
        // by the SAME sender (createdById = the Google account that sends), since
        // that mailbox's quota is shared across their campaigns. Different
        // members of the same org each have their own independent quota.
        campaign: campaign.createdById
          ? { createdById: campaign.createdById }
          : { id },
        createdAt: { gte: dayStart },
      },
    }),
  ]);
  const budget = Math.min(
    campaign.dailyCap - campaignSentToday,
    senderDailyLimit - accountSentToday,
    BATCH_SIZE,
  );
  if (budget <= 0) return NextResponse.json(empty);

  // Find due, unclaimed contacts (claim expires after CLAIM_TTL so a stalled
  // run never strands a contact).
  const claimExpiry = new Date(now.getTime() - CLAIM_TTL_MS);
  const due = await prisma.contact.findMany({
    where: {
      campaignId: id,
      status: { notIn: TERMINAL_STATUSES },
      AND: [
        { OR: [{ nextSendAt: null }, { nextSendAt: { lte: now } }] },
        { OR: [{ claimedAt: null }, { claimedAt: { lt: claimExpiry } }] },
      ],
    },
    orderBy: [
      { nextSendAt: { sort: "asc", nulls: "first" } },
      { createdAt: "asc" },
    ],
    take: budget,
  });
  if (!due.length) return NextResponse.json(empty);

  // Claim them, then re-read exactly the rows this request stamped (claimedAt
  // === now) so concurrent polls can't ship the same contact twice.
  await prisma.contact.updateMany({
    where: {
      id: { in: due.map((c) => c.id) },
      OR: [{ claimedAt: null }, { claimedAt: { lt: claimExpiry } }],
    },
    data: { claimedAt: now },
  });
  const claimed = await prisma.contact.findMany({
    where: { id: { in: due.map((c) => c.id) }, claimedAt: now },
  });

  const base = trackingBaseUrl();
  const sends = [];
  for (const c of claimed) {
    const step =
      c.currentStep > 0
        ? campaign.steps.find((s) => s.stepOrder === c.currentStep)
        : null;

    // NO_OPEN follow-ups are skipped for contacts who already engaged — send
    // them straight to the next step instead. (NO_REPLY is handled by auto-exit:
    // repliers are already terminal and never reach here.)
    if (
      step?.condition === "NO_OPEN" &&
      (c.status === "OPENED" || c.status === "CLICKED")
    ) {
      const next = campaign.steps.find((s) => s.stepOrder > c.currentStep);
      await prisma.contact.update({
        where: { id: c.id },
        data: next
          ? {
              claimedAt: null,
              currentStep: next.stepOrder,
              nextSendAt: new Date(now.getTime() + (next.delayDays || 0) * 86_400_000),
            }
          : { claimedAt: null, status: "COMPLETED", nextSendAt: null },
      });
      continue;
    }

    const rendered = renderSend(campaign, campaign.steps, c, {
      baseUrl: base,
      trackOpens: true,
      trackClicks: true,
    });
    if (rendered) sends.push(rendered);
    else {
      // Step no longer exists — don't strand the claim.
      await prisma.contact.update({
        where: { id: c.id },
        data: { claimedAt: null, status: "COMPLETED", nextSendAt: null },
      });
    }
  }

  return NextResponse.json({ gapSeconds: SEND_GAP_SECONDS, sends });
}
