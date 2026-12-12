import type { gmail_v1 } from "googleapis";
import type { GoogleSendingConnection } from "@prisma/client";
import { prisma } from "@/server/db";
import { recordIngestEvent } from "@/server/events";
import { claimSends, type CampaignForBatch, type PreparedSend } from "@/server/sendBatch";
import { SEND_GAP_SECONDS } from "@/server/sendState";
import { notifyCampaignProblem } from "@/server/notifications";
import { getDirectGmail } from "@/server/gmail/client";
import { sendPrepared, findSentByKey } from "@/server/gmail/send";
import { syncMailbox, mapPool, SYNC_INTERVAL_MS, type SyncSummary } from "@/server/gmail/sync";
import { classifyGmailError, GmailAuthError } from "@/server/gmail/errors";

/**
 * The server-side sender for DIRECT (GMAIL_API) campaigns. Called once a minute
 * by /api/cron/dispatch. For every sender with a live or paused direct
 * campaign it:
 *   1. takes a short lease on the mailbox (overlapping runs never share one),
 *   2. syncs replies and bounces first, so a reply that just landed stops the
 *      next follow-up,
 *   3. claims and sends due mail through claimSends, the same claim/cap/render
 *      logic the Apps Script path uses, one message at a time with the usual
 *      gap, until the run's time budget is spent.
 * Results go through recordIngestEvent, so sequences, notifications, realtime
 * and reports behave exactly as for script campaigns.
 */

const GAP_MS = SEND_GAP_SECONDS * 1000;
/** Rough time one send takes (send + Message-ID read), for sizing claims. */
const SEND_COST_MS = 2_500;
/**
 * Senders driven in parallel within one run. A sender spends most of its run
 * waiting out the gap between sends, so this is about DB connections and
 * Gmail calls in flight, not CPU. Past this many concurrent direct senders,
 * the start of the list rotates every minute so everyone gets turns; at that
 * scale, move the dispatcher to an always-on worker.
 */
const SENDER_CONCURRENCY = 25;
/** Extra lease time past the run deadline, covering a slow final call. */
const LEASE_SLACK_MS = 30_000;

export type SenderOutcome = {
  connectionId: string | null;
  email: string | null;
  sent: number;
  failed: number;
  sync: SyncSummary | null;
  stopped: "deadline" | "done" | "transient" | "uncertain" | "broken" | "locked" | "missing" | "error";
  error?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tell the owner + admins that a direct campaign can't send until they act. */
async function notifyBroken(orgId: string, userId: string, reason: string) {
  const campaigns = await prisma.campaign.findMany({
    where: { organizationId: orgId, createdById: userId, transport: "GMAIL_API", status: "ACTIVE" },
    select: { id: true },
  });
  for (const c of campaigns) void notifyCampaignProblem(c.id, "CONNECTION_BROKEN", reason);
}

async function markBroken(conn: GoogleSendingConnection, reason: string) {
  await prisma.googleSendingConnection.update({
    where: { id: conn.id },
    data: { brokenAt: new Date(), brokenReason: reason.slice(0, 500) },
  });
  await notifyBroken(
    conn.organizationId,
    conn.userId,
    `Google stopped accepting inboxrow's access to ${conn.googleEmail}, so nothing is sending. Reconnect it in Settings → Google. (${reason.slice(0, 200)})`,
  );
}

/** Free claims this run took but won't send, so the next run can pick them up now. */
async function releaseClaims(sends: PreparedSend[]) {
  if (!sends.length) return;
  await prisma.contact.updateMany({
    where: { id: { in: sends.map((s) => s.contactId) } },
    data: { claimedAt: null },
  });
}

type DeliverResult = "sent" | "failed" | "transient" | "uncertain";

/** Deliver one prepared message, with the Sent-mail check for uncertain retries. */
async function deliver(
  gmail: gmail_v1.Gmail,
  campaignId: string,
  s: PreparedSend,
): Promise<DeliverResult> {
  const key = s.sendKey as string;
  const prior = await prisma.contact.findUnique({
    where: { id: s.contactId },
    select: { sendAttemptKey: true, sendAttemptAt: true },
  });

  // A previous attempt for this very step ended with no clear answer. If Gmail
  // did send it, record that instead of sending a duplicate.
  if (prior?.sendAttemptKey === key && prior.sendAttemptAt) {
    const found = await findSentByKey(gmail, key, prior.sendAttemptAt);
    if (found) {
      await recordIngestEvent({
        campaignId,
        contactId: s.contactId,
        type: "SENT",
        stepOrder: s.stepOrder,
        threadId: found.threadId,
        messageId: found.messageId,
      });
      await prisma.contact.update({
        where: { id: s.contactId },
        data: { sendAttemptKey: null, sendAttemptAt: null },
      });
      return "sent";
    }
  }

  await prisma.contact.update({
    where: { id: s.contactId },
    data: { sendAttemptKey: key, sendAttemptAt: new Date() },
  });

  try {
    const r = await sendPrepared(gmail, s);
    await recordIngestEvent({
      campaignId,
      contactId: s.contactId,
      type: "SENT",
      stepOrder: s.stepOrder,
      threadId: r.threadId,
      messageId: r.messageId,
    });
    await prisma.contact.update({
      where: { id: s.contactId },
      data: { sendAttemptKey: null, sendAttemptAt: null },
    });
    return "sent";
  } catch (err) {
    const c = classifyGmailError(err);
    if (c.kind === "uncertain") return "uncertain"; // keep the key for the retry check
    await prisma.contact.update({
      where: { id: s.contactId },
      data: { sendAttemptKey: null, sendAttemptAt: null },
    });
    if (c.kind === "auth") throw new GmailAuthError(c.message);
    if (c.kind === "transient") return "transient";
    await recordIngestEvent({
      campaignId,
      contactId: s.contactId,
      type: "FAILED",
      stepOrder: s.stepOrder,
      error: c.message.slice(0, 500),
    });
    return "failed";
  }
}

/** Rotate so every campaign gets first turn regularly, as the script does. */
function rotate<T>(list: T[]): T[] {
  if (list.length < 2) return list;
  const start = Math.floor(Date.now() / 60_000) % list.length;
  return list.slice(start).concat(list.slice(0, start));
}

async function sendLoop(
  gmail: gmail_v1.Gmail,
  conn: GoogleSendingConnection,
  deadline: number,
  outcome: SenderOutcome,
): Promise<void> {
  const campaigns: CampaignForBatch[] = await prisma.campaign.findMany({
    where: {
      organizationId: conn.organizationId,
      createdById: conn.userId,
      transport: "GMAIL_API",
      status: "ACTIVE",
    },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
    orderBy: { createdAt: "asc" },
  });

  let lastSendAt = conn.lastSendAt?.getTime() ?? 0;
  for (const campaign of rotate(campaigns)) {
    const firstWait = Math.max(0, lastSendAt + GAP_MS - Date.now());
    const max = Math.floor((deadline - Date.now() - firstWait) / (GAP_MS + SEND_COST_MS)) + 1;
    if (deadline - Date.now() < SEND_COST_MS || max < 1) {
      outcome.stopped = "deadline";
      return;
    }
    const sends = await claimSends(campaign, { max, withSendKeys: true });
    for (let i = 0; i < sends.length; i++) {
      const wait = Math.max(0, lastSendAt + GAP_MS - Date.now());
      if (Date.now() + wait + SEND_COST_MS > deadline) {
        await releaseClaims(sends.slice(i));
        outcome.stopped = "deadline";
        return;
      }
      if (wait) await sleep(wait);

      const result = await deliver(gmail, campaign.id, sends[i]);
      lastSendAt = Date.now();
      await prisma.googleSendingConnection.update({
        where: { id: conn.id },
        data: { lastSendAt: new Date(lastSendAt) },
      });
      if (result === "sent") outcome.sent++;
      else if (result === "failed") outcome.failed++;
      else {
        // Stop this mailbox for the run. A transient error frees the rest now;
        // an uncertain one keeps its own claim so the retry waits for Gmail to
        // settle before looking in Sent.
        await releaseClaims(sends.slice(i + (result === "uncertain" ? 1 : 0)));
        outcome.stopped = result;
        return;
      }
    }
  }
  outcome.stopped = "done";
}

/** Drive one sender's mailbox for this run. Never throws. */
async function runSender(orgId: string, userId: string, deadline: number): Promise<SenderOutcome> {
  const outcome: SenderOutcome = {
    connectionId: null,
    email: null,
    sent: 0,
    failed: 0,
    sync: null,
    stopped: "done",
  };
  const conn = await prisma.googleSendingConnection.findUnique({
    where: { organizationId_userId: { organizationId: orgId, userId } },
  });
  if (!conn || conn.transport !== "GMAIL_API") {
    outcome.stopped = "missing";
    await notifyBroken(
      orgId,
      userId,
      "This campaign sends directly through Gmail, but its sender no longer has a direct Gmail connection. Reconnect with Direct sending in Settings → Google.",
    );
    return outcome;
  }
  outcome.connectionId = conn.id;
  outcome.email = conn.googleEmail;
  if (conn.brokenAt) {
    outcome.stopped = "broken";
    return outcome;
  }

  const now = new Date();
  const lease = await prisma.googleSendingConnection.updateMany({
    where: {
      id: conn.id,
      OR: [{ dispatchLockedUntil: null }, { dispatchLockedUntil: { lt: now } }],
    },
    data: { dispatchLockedUntil: new Date(deadline + LEASE_SLACK_MS) },
  });
  if (lease.count !== 1) {
    outcome.stopped = "locked";
    return outcome;
  }

  try {
    const { gmail } = await getDirectGmail(conn);
    const syncDue =
      !conn.gmailHistoryId ||
      !conn.lastSyncAt ||
      conn.lastSyncAt.getTime() < Date.now() - SYNC_INTERVAL_MS;
    if (syncDue) outcome.sync = await syncMailbox(gmail, conn);
    await sendLoop(gmail, conn, deadline, outcome);
  } catch (err) {
    const c = err instanceof GmailAuthError ? { kind: "auth" as const, message: err.message } : classifyGmailError(err);
    if (c.kind === "auth") {
      outcome.stopped = "broken";
      await markBroken(conn, c.message).catch(() => {});
    } else {
      outcome.stopped = "error";
    }
    outcome.error = c.message.slice(0, 300);
  } finally {
    await prisma.googleSendingConnection
      .update({ where: { id: conn.id }, data: { dispatchLockedUntil: null } })
      .catch(() => {});
  }
  return outcome;
}

/** One dispatcher run across every direct sender. */
export async function runDispatch(opts: { budgetMs?: number } = {}) {
  const started = Date.now();
  const deadline = started + (opts.budgetMs ?? 50_000);

  // Paused campaigns still get reply/bounce sync; they just don't send.
  const senders = await prisma.campaign.findMany({
    where: {
      transport: "GMAIL_API",
      status: { in: ["ACTIVE", "PAUSED"] },
      createdById: { not: null },
    },
    select: { organizationId: true, createdById: true },
    distinct: ["organizationId", "createdById"],
  });

  // Rotate the starting sender each minute so, beyond SENDER_CONCURRENCY,
  // no mailbox is permanently last in line.
  const offset = senders.length
    ? (Math.floor(started / 60_000) * SENDER_CONCURRENCY) % senders.length
    : 0;
  const ordered = senders.slice(offset).concat(senders.slice(0, offset));

  const outcomes = await mapPool(ordered, SENDER_CONCURRENCY, async (s) => {
    try {
      return await runSender(s.organizationId, s.createdById as string, deadline);
    } catch (err) {
      return {
        connectionId: null,
        email: null,
        sent: 0,
        failed: 0,
        sync: null,
        stopped: "error",
        error: err instanceof Error ? err.message.slice(0, 300) : String(err),
      } satisfies SenderOutcome;
    }
  });

  return {
    senders: outcomes.length,
    sent: outcomes.reduce((n, o) => n + o.sent, 0),
    failed: outcomes.reduce((n, o) => n + o.failed, 0),
    ms: Date.now() - started,
    outcomes,
  };
}
