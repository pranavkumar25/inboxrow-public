import { Prisma, type ContactStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { broadcastCampaignChange } from "@/server/realtime";
import { recordAudienceEngagement } from "@/server/audience";
import { TERMINAL_STATUSES } from "@/server/sendState";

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
  await prisma.campaign.updateMany({
    where: { id: campaignId, authorizedAt: null },
    data: { authorizedAt: new Date() },
  });
  void broadcastCampaignChange(campaignId);
}

/** SENT / REPLY / FAILED events posted back by the Apps Script. */
export async function recordIngestEvent(body: {
  campaignId: string;
  contactId?: string | null;
  type: "SENT" | "REPLY" | "FAILED" | "BOUNCE";
  stepOrder?: number | null;
  threadId?: string | null;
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
    return;
  }

  // SENT — advance the sequence, unless the contact already exited (e.g. a
  // reply landed between claim and send-report).
  if (TERMINAL.includes(contact.status)) {
    await prisma.contact.update({ where: { id: contact.id }, data: release });
    return;
  }

  const sentStep = body.stepOrder ?? contact.currentStep;
  const nextStep = await prisma.sequenceStep.findFirst({
    where: { campaignId: body.campaignId, stepOrder: { gt: sentStep } },
    orderBy: { stepOrder: "asc" },
  });
  const threadId = body.threadId ?? contact.threadId;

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
        nextSendAt: null,
      },
    });
  }
}
