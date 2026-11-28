import { Prisma, type ContactStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { broadcastCampaignChange } from "@/server/realtime";
import { recordAudienceEngagement } from "@/server/audience";
import { TERMINAL_STATUSES } from "@/server/sendState";
import { notifyCampaignCompleted, notifyCampaignProblem } from "@/server/notifications";

/** Reflect an event onto the audience row, never blocking the caller. */
function syncAudience(
  organizationId: string | undefined,
  email: string | undefined,
  type: "OPEN" | "CLICK" | "SENT" | "REPLY" | "FAILED" | "BOUNCE",
): Promise<void> {
  if (!organizationId || !email) return Promise.resolve();
  return recordAudienceEngagement({ organizationId, email, type }).catch(() => {});
}

const RANK: Record<string, number> = { QUEUED: 0, SENT: 1, OPENED: 2, CLICKED: 3 };
const TERMINAL: ContactStatus[] = TERMINAL_STATUSES;

/**
 * Flip a campaign to COMPLETED once every contact has left the sequence (all in
 * a terminal status). Only an ACTIVE campaign is auto-completed — PAUSED / DRAFT
 * are left alone, and an audience-less campaign is never completed. This is the
 * signal the resource-cleanup cron keys off to delete the sender's Google Sheet
 * + Apps Script after a grace period, so the sending engine doesn't linger in
 * their Drive once the work is done.
 */
export async function maybeCompleteCampaign(campaignId: string): Promise<void> {
  const remaining = await prisma.contact.count({
    where: { campaignId, status: { notIn: TERMINAL } },
  });
  if (remaining > 0) return;
  const total = await prisma.contact.count({ where: { campaignId } });
  if (total === 0) return; // never auto-complete a campaign with no audience yet
  const done = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "ACTIVE" },
    data: { status: "COMPLETED" },
  });
  // Guarded by updateMany's count, so only the call that actually flipped the
  // status notifies — concurrent completions can't double-send.
  if (done.count) {
    void broadcastCampaignChange(campaignId);
    void notifyCampaignCompleted(campaignId);
  }
}

/** Open/click hits from the tracking pixel + wrapped links. */
export async function recordTrackingEvent(opts: {
  campaignId: string;
  contactId: string;
  type: "OPEN" | "CLICK";
  stepOrder?: number | null;
  metadata?: Record<string, unknown>;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id: opts.contactId, campaignId: opts.campaignId },
    include: { campaign: { select: { organizationId: true } } },
  });
  if (!contact) return;

  await prisma.event.create({
    data: {
      campaignId: opts.campaignId,
      contactId: opts.contactId,
      type: opts.type,
      stepOrder: opts.stepOrder ?? null,
      metadata: opts.metadata
        ? (opts.metadata as Prisma.InputJsonValue)
        : undefined,
    },
  });

  // Ping any open dashboard to refresh instantly (fire-and-forget).
  void broadcastCampaignChange(opts.campaignId);
  await syncAudience(contact.campaign.organizationId, contact.email, opts.type);

  if (TERMINAL.includes(contact.status)) return;
  const target: ContactStatus = opts.type === "OPEN" ? "OPENED" : "CLICKED";
  if ((RANK[contact.status] ?? 0) < RANK[target]) {
    await prisma.contact.update({
      where: { id: contact.id },
      data: { status: target },
    });
  }
}

/**
 * The bound script's web-app authorizer (doGet) reports back once the sender has
 * granted Gmail access and the triggers are installed. Stamp the campaign so the
 * page flips from "Authorize sending" to "Sending live", and ping open dashboards.
 * Not an Event row — it's campaign-level, one-time, and outside the EventType enum.
 */
export async function recordAuthorized(campaignId: string) {
  // One script serves all of a sender's campaigns, so one consent authorizes
  // every campaign attached to it — even ones added after the web-app version
  // the sender opened was snapshotted.
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { scriptId: true },
  });
  const pending = await prisma.campaign.findMany({
    where: {
      authorizedAt: null,
      ...(campaign?.scriptId
        ? { scriptId: campaign.scriptId, resourcesDeletedAt: null }
        : { id: campaignId }),
    },
    select: { id: true },
  });
  const ids = [...new Set([campaignId, ...pending.map((c) => c.id)])];
  await prisma.campaign.updateMany({
    where: { id: { in: ids }, authorizedAt: null },
    data: { authorizedAt: new Date() },
  });
  for (const id of ids) void broadcastCampaignChange(id);
}

/**
 * Decide whether a FAILED/BOUNCE is worth emailing about.
 *
 * These arrive one per contact, so the raw stream is far too noisy to notify
 * on directly. Two gates: a floor (a couple of failures in a large campaign is
 * normal and self-correcting) and a rate (the signal that something is
 * systematically wrong — a dead alias, a bad list). The notification layer then
 * applies its own cooldown on top, so a campaign failing all day still produces
 * at most one email per cooldown window.
 */
const PROBLEM_MIN_COUNT = 5;
const PROBLEM_MIN_RATE = 0.2;

async function maybeNotifyDeliveryProblem(
  campaignId: string,
  type: "FAILED" | "BOUNCE",
  error?: string | null,
): Promise<void> {
  try {
    const [problems, sent] = await Promise.all([
      prisma.event.count({ where: { campaignId, type } }),
      prisma.event.count({ where: { campaignId, type: "SENT" } }),
    ]);
    if (problems < PROBLEM_MIN_COUNT) return;

    // Rate is against attempts (sent + problems), so an all-failing campaign
    // that never records a SENT still trips the threshold instead of dividing
    // by zero and never alerting.
    const attempts = sent + problems;
    if (attempts === 0 || problems / attempts < PROBLEM_MIN_RATE) return;

    const pct = Math.round((problems / attempts) * 100);
    const noun = type === "BOUNCE" ? "bounced" : "failed to send";
    const detail =
      `${problems} of ${attempts} messages ${noun} (${pct}%).` +
      (error ? ` Most recent error: ${error}` : "");

    await notifyCampaignProblem(
      campaignId,
      type === "BOUNCE" ? "BOUNCES_HIGH" : "SENDS_FAILING",
      detail,
    );
  } catch {
    // Never let a notification decision break event recording.
  }
}

/** SENT / REPLY / FAILED events posted back by the Apps Script. */
export async function recordIngestEvent(body: {
  campaignId: string;
  contactId?: string | null;
  type: "SENT" | "REPLY" | "FAILED" | "BOUNCE";
  stepOrder?: number | null;
  threadId?: string | null;
  // RFC Message-ID of the initial send, reported by the script so the server can
  // build threaded follow-ups (In-Reply-To / References) without the script
  // having to assemble any MIME itself.
  messageId?: string | null;
  error?: string | null;
}) {
  await prisma.event.create({
    data: {
      campaignId: body.campaignId,
      contactId: body.contactId ?? null,
      type: body.type,
      stepOrder: body.stepOrder ?? null,
      metadata: body.error ? { error: body.error } : undefined,
    },
  });

  // Ping any open dashboard to refresh instantly (fire-and-forget).
  void broadcastCampaignChange(body.campaignId);

  if (body.type === "FAILED" || body.type === "BOUNCE") {
    void maybeNotifyDeliveryProblem(body.campaignId, body.type, body.error);
  }

  if (!body.contactId) return;
  const contact = await prisma.contact.findFirst({
    where: { id: body.contactId, campaignId: body.campaignId },
    include: { campaign: { select: { organizationId: true } } },
  });
  if (!contact) return;

  await syncAudience(contact.campaign.organizationId, contact.email, body.type);

  // Every result releases the in-flight send claim.
  const release = { claimedAt: null };

  // Reply / bounce / failure → auto-exit the follow-up sequence (terminal).
  const exitStatus: Record<string, ContactStatus> = {
    REPLY: "REPLIED",
    BOUNCE: "BOUNCED",
    FAILED: "FAILED",
  };
  if (body.type in exitStatus) {
    await prisma.contact.update({
      where: { id: contact.id },
      data: { ...release, status: exitStatus[body.type] },
    });
    await maybeCompleteCampaign(body.campaignId);
    return;
  }

  // SENT — advance the sequence, unless the contact already exited (e.g. a
  // reply landed between claim and send-report).
  if (TERMINAL.includes(contact.status)) {
    await prisma.contact.update({ where: { id: contact.id }, data: release });
    return;
  }

  const sentStep = body.stepOrder ?? contact.currentStep;

  // Idempotency: a retried/duplicate SENT for a step the contact has already
  // advanced PAST would otherwise skip the follow-up they're currently waiting
  // on. If we've already moved beyond this step, just release the claim.
  if (body.stepOrder != null && body.stepOrder < contact.currentStep) {
    await prisma.contact.update({ where: { id: contact.id }, data: release });
    return;
  }

  const nextStep = await prisma.sequenceStep.findFirst({
    where: { campaignId: body.campaignId, stepOrder: { gt: sentStep } },
    orderBy: { stepOrder: "asc" },
  });
  const threadId = body.threadId ?? contact.threadId;
  // Persist the initial send's Message-ID once, so every later follow-up threads
  // on the recipient's side (In-Reply-To / References) — built server-side.
  const messageId = contact.messageId ?? body.messageId ?? null;

  if (nextStep) {
    // Follow-up becomes due after its delay — this is the DB-owned schedule.
    const nextSendAt = new Date(Date.now() + (nextStep.delayDays || 0) * 86_400_000);
    await prisma.contact.update({
      where: { id: contact.id },
      data: {
        ...release,
        status: "SENT",
        lastSentAt: new Date(),
        threadId,
        messageId,
        currentStep: nextStep.stepOrder,
        nextSendAt,
      },
    });
  } else {
    // No steps left — the contact finished the whole sequence.
    await prisma.contact.update({
      where: { id: contact.id },
      data: {
        ...release,
        status: "COMPLETED",
        lastSentAt: new Date(),
        threadId,
        messageId,
        nextSendAt: null,
      },
    });
    await maybeCompleteCampaign(body.campaignId);
  }
}
