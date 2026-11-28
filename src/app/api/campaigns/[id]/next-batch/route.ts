import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { verifyCampaignSecret } from "@/server/crypto";
import { trackingBaseUrl } from "@/server/config";
import { renderSend } from "@/server/campaignRender";
import { buildRawMime } from "@/server/mime";
import { maybeCompleteCampaign } from "@/server/events";
import {
  TERMINAL_STATUSES,
  accountDailyLimit,
  BATCH_SIZE,
  SEND_GAP_SECONDS,
  CLAIM_TTL_MS,
  DAILY_WINDOW_MS,
} from "@/server/sendState";
import { notifyCampaignProblem } from "@/server/notifications";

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
  const { id } = await params;
  const now = new Date();
  const empty = { gapSeconds: SEND_GAP_SECONDS, sends: [] };

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });

  // Auth is scoped to THIS campaign's own secret — a secret from another
  // campaign's Sheet can't be replayed here. Missing campaign and wrong secret
  // are both reported as 401 so ids can't be enumerated.
  if (
    !campaign ||
    !verifyCampaignSecret(campaign.ingestSecret, req.headers.get("x-ingest-secret"))
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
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

  // Rolling 24h window, not the UTC calendar day: Gmail/Apps Script quotas are a
  // rolling day, so counting since UTC-midnight would reset the cap mid-day and
  // let a sender ship up to ~2× the cap straddling the boundary.
  const windowStart = new Date(now.getTime() - DAILY_WINDOW_MS);
  const claimExpiry = new Date(now.getTime() - CLAIM_TTL_MS);
  // A live claim (a contact handed out but not yet reported SENT) is an
  // in-flight send that hasn't produced its SENT event yet. Count it against the
  // budget too, or overlapping polls during the send window can over-issue.
  const accountScope = campaign.createdById
    ? { createdById: campaign.createdById }
    : { id };
  const [campaignSent, accountSent, campaignInFlight, accountInFlight] =
    await Promise.all([
      prisma.event.count({
        where: { campaignId: id, type: "SENT", createdAt: { gte: windowStart } },
      }),
      prisma.event.count({
        where: {
          type: "SENT",
          // The per-Gmail-account daily cap: sum sends across every campaign owned
          // by the SAME sender (createdById = the Google account that sends), since
          // that mailbox's quota is shared across their campaigns. Different
          // members of the same org each have their own independent quota.
          campaign: accountScope,
          createdAt: { gte: windowStart },
        },
      }),
      prisma.contact.count({
        where: {
          campaignId: id,
          claimedAt: { gte: claimExpiry },
          status: { notIn: TERMINAL_STATUSES },
        },
      }),
      prisma.contact.count({
        where: {
          campaign: accountScope,
          claimedAt: { gte: claimExpiry },
          status: { notIn: TERMINAL_STATUSES },
        },
      }),
    ]);
  // `max` is how many sends the script can still fit in its current run (one
  // script serves all of a sender's campaigns, so a run's time is shared).
  // Never claim more than that, or the rest sit claimed until CLAIM_TTL.
  const maxParam = Number(new URL(req.url).searchParams.get("max"));
  const runLimit = Number.isFinite(maxParam) && maxParam > 0 ? Math.floor(maxParam) : BATCH_SIZE;
  const budget = Math.min(
    campaign.dailyCap - campaignSent - campaignInFlight,
    senderDailyLimit - accountSent - accountInFlight,
    BATCH_SIZE,
    runLimit,
  );
  if (budget <= 0) {
    // Only the ACCOUNT ceiling is worth an email. Hitting the campaign's own
    // dailyCap is the pacing the user configured on purpose, and alerting on it
    // would fire every single day of a deliberately slow campaign.
    const accountRemaining = senderDailyLimit - accountSent - accountInFlight;
    if (accountRemaining <= 0) {
      const waiting = await prisma.contact.count({
        where: {
          campaignId: id,
          status: { notIn: TERMINAL_STATUSES },
          OR: [{ nextSendAt: null }, { nextSendAt: { lte: now } }],
        },
      });
      // Only a campaign with work actually blocked is stalled; one that has
      // simply run out of due contacts is just idle.
      if (waiting > 0) {
        void notifyCampaignProblem(
          id,
          "QUOTA_REACHED",
          `${waiting} contact${waiting === 1 ? " is" : "s are"} waiting on the sender's daily Gmail limit of ${senderDailyLimit}.`,
        );
      }
    }
    return NextResponse.json(empty);
  }

  // Find due, unclaimed contacts (claim expires after CLAIM_TTL so a stalled
  // run never strands a contact).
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
  if (!due.length) {
    // Nothing due. If every contact has also left the sequence, the campaign is
    // finished — flip it to COMPLETED so cleanup can reclaim its script. This
    // runs every poll, so it closes any race the event-path completion misses.
    // (Contacts merely waiting on a follow-up delay are still non-terminal, so
    // this won't complete a campaign mid-sequence.)
    await maybeCompleteCampaign(id);
    return NextResponse.json(empty);
  }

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
  // The address the script's Gmail should send as: a verified send-as alias if
  // set, else the sender's own connected Gmail (empty ⇒ Gmail's default).
  const fromAddr = campaign.fromAlias ?? senderConn?.googleEmail ?? "";
  const sends = [];
  let completedAny = false;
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
      if (!next) completedAny = true;
      continue;
    }

    const rendered = renderSend(campaign, campaign.steps, c, {
      baseUrl: base,
      trackOpens: true,
      trackClicks: true,
    });
    if (rendered) {
      // Assemble the full message here. The script receives an opaque `raw` blob
      // and just hands it to Gmail — no subject, HTML, or threading logic on the
      // client. Follow-ups thread via the contact's captured root Message-ID.
      const raw = buildRawMime({
        to: rendered.email,
        subject: rendered.subject,
        html: rendered.html,
        plain: rendered.plain,
        fromAddr,
        fromName: campaign.fromName,
        inReplyTo: rendered.isFollowup ? c.messageId : null,
      });
      sends.push({
        contactId: rendered.contactId,
        email: rendered.email,
        stepOrder: rendered.stepOrder,
        isFollowup: rendered.isFollowup,
        threadId: rendered.threadId,
        raw,
      });
    } else {
      // Step no longer exists — don't strand the claim.
      await prisma.contact.update({
        where: { id: c.id },
        data: { claimedAt: null, status: "COMPLETED", nextSendAt: null },
      });
      completedAny = true;
    }
  }

  // If a contact finished via one of the edge paths above, the campaign may now
  // be fully done — flip it to COMPLETED so the cleanup cron can reclaim it.
  if (completedAny) await maybeCompleteCampaign(id);

  return NextResponse.json({ gapSeconds: SEND_GAP_SECONDS, sends });
}
