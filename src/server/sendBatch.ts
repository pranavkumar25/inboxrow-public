import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { sign } from "@/server/crypto";
import { trackingBaseUrl } from "@/server/config";
import { renderSend } from "@/server/campaignRender";
import { buildRawMime } from "@/server/mime";
import { maybeCompleteCampaign } from "@/server/events";
import {
  TERMINAL_STATUSES,
  accountDailyLimit,
  BATCH_SIZE,
  CLAIM_TTL_MS,
  DAILY_WINDOW_MS,
} from "@/server/sendState";
import { notifyCampaignProblem } from "@/server/notifications";

/**
 * Claiming and rendering the next sends for a campaign, shared by both
 * transports:
 *   - APPS_SCRIPT: the sender's script polls /api/campaigns/[id]/next-batch,
 *   - GMAIL_API: the server dispatcher (src/server/gmail/dispatch.ts).
 * Either way the DB decides what goes out (status, send window, per-campaign
 * and per-account daily caps, follow-up schedule) and every message is fully
 * assembled here. The transport only delivers it and reports back through
 * recordIngestEvent.
 */

export type CampaignForBatch = Prisma.CampaignGetPayload<{
  include: { steps: true };
}>;

export type PreparedSend = {
  contactId: string;
  email: string;
  stepOrder: number;
  isFollowup: boolean;
  threadId: string | null;
  /** Complete base64url RFC 2822 message for Gmail's `raw` field. */
  raw: string;
  /** Direct sends only: the opaque X-Inboxrow-Send value written into `raw`. */
  sendKey?: string;
};

/** Header carrying a direct send's idempotency key (see Contact.sendAttemptKey). */
export const SEND_KEY_HEADER = "X-Inboxrow-Send";

/**
 * Stable, opaque idempotency key for one contact's one step. Stable so a retry
 * after an uncertain send looks for the same value in Sent mail; an HMAC so the
 * header never exposes internal ids to the recipient.
 */
export function sendKeyFor(contactId: string, stepOrder: number): string {
  return sign(`send:${contactId}:${stepOrder}`).slice(0, 32);
}

/** Local wall-clock hour (0-23) in a campaign's timezone. */
export function localHour(tz: string, now: Date): number {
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

/** True when `now` falls inside the campaign's local send window. */
export function inSendWindow(
  campaign: Pick<CampaignForBatch, "timezone" | "sendWindowStart" | "sendWindowEnd">,
  now: Date,
): boolean {
  const hour = localHour(campaign.timezone, now);
  return hour >= campaign.sendWindowStart && hour < campaign.sendWindowEnd;
}

/**
 * Claim and render up to `max` due sends for one campaign.
 *
 * Only ACTIVE campaigns inside their send window, within the per-campaign AND
 * per-account daily caps, and only contacts still in the sequence. Returned
 * contacts are CLAIMED so a concurrent poll (or a stray script) can't be handed
 * the same send twice; the claim is released by the result event, or expires
 * after CLAIM_TTL_MS.
 */
export async function claimSends(
  campaign: CampaignForBatch,
  opts: { max?: number; now?: Date; withSendKeys?: boolean } = {},
): Promise<PreparedSend[]> {
  const now = opts.now ?? new Date();
  const id = campaign.id;

  // Gate: only send for ACTIVE campaigns, inside the local send window.
  if (campaign.status !== "ACTIVE") return [];
  if (!inSendWindow(campaign, now)) return [];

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
          // that mailbox's quota is shared across their campaigns, whichever
          // transport each one uses. Different members of the same org each have
          // their own independent quota.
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
  const runLimit =
    opts.max != null && Number.isFinite(opts.max) && opts.max > 0
      ? Math.floor(opts.max)
      : BATCH_SIZE;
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
    return [];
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
    return [];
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
  // The address Gmail should send as: a verified send-as alias if set, else the
  // sender's own connected Gmail (empty ⇒ Gmail's default).
  const fromAddr = campaign.fromAlias ?? senderConn?.googleEmail ?? "";
  const sends: PreparedSend[] = [];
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
      const sendKey = opts.withSendKeys
        ? sendKeyFor(rendered.contactId, rendered.stepOrder)
        : undefined;
      // Assemble the full message here. The transport receives an opaque `raw`
      // blob and just hands it to Gmail — no subject, HTML, or threading logic
      // outside the server. Follow-ups thread via the contact's root Message-ID.
      const raw = buildRawMime({
        to: rendered.email,
        subject: rendered.subject,
        html: rendered.html,
        plain: rendered.plain,
        fromAddr,
        fromName: campaign.fromName,
        inReplyTo: rendered.isFollowup ? c.messageId : null,
        extraHeaders: sendKey ? [`${SEND_KEY_HEADER}: ${sendKey}`] : undefined,
      });
      sends.push({
        contactId: rendered.contactId,
        email: rendered.email,
        stepOrder: rendered.stepOrder,
        isFollowup: rendered.isFollowup,
        threadId: rendered.threadId ?? null,
        raw,
        ...(sendKey ? { sendKey } : {}),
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

  return sends;
}
