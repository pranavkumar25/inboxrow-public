import type { gmail_v1 } from "googleapis";
import type { GoogleSendingConnection } from "@prisma/client";
import { prisma } from "@/server/db";
import { recordIngestEvent } from "@/server/events";
import { TERMINAL_STATUSES } from "@/server/sendState";
import { headerValue, classifyInbound, foldVerdicts, type InboundVerdict } from "@/server/gmail/classify";
import { isNotFound } from "@/server/gmail/errors";

/**
 * Reply / bounce detection for one DIRECT mailbox, by polling Gmail history.
 *
 * Every dispatcher run (throttled to SYNC_INTERVAL_MS per mailbox) asks Gmail
 * "which messages were added since cursor X?", keeps only messages that landed
 * in a thread one of this sender's in-sequence contacts is in, reads their
 * headers (never bodies: gmail.metadata) and records REPLY / BOUNCE, which
 * auto-exits the contact exactly as the Apps Script path does.
 *
 * If the cursor has expired (Gmail returns 404; history is kept for about a
 * week, sometimes less) or there was more history than one run reads, it falls
 * back to checking the in-sequence threads directly, as the script's
 * checkReplies does, then restarts the cursor from the mailbox's current state.
 *
 * No Pub/Sub: at inboxrow's volumes a 2-minute poll catches replies faster than
 * the script's 15-minute trigger, with no topic, push endpoint or watch renewal
 * to run. Push can be layered on later without changing this logic.
 */

export const SYNC_INTERVAL_MS = 2 * 60 * 1000;
const HISTORY_PAGE_SIZE = 500;
const MAX_HISTORY_PAGES = 6;
const MAX_FALLBACK_THREADS = 200;
const CONCURRENCY = 8;

type Candidate = { id: string; email: string; threadId: string; campaignId: string };

export type SyncSummary = {
  mode: "skipped" | "baseline" | "history" | "fallback";
  replies: number;
  bounces: number;
};

/** Run `fn` over `items` with at most `limit` in flight. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** This sender's contacts still in a direct sequence, with a thread to watch. */
async function candidatesFor(conn: GoogleSendingConnection): Promise<Candidate[]> {
  const rows = await prisma.contact.findMany({
    where: {
      threadId: { not: null },
      NOT: { threadId: "" },
      status: { notIn: TERMINAL_STATUSES },
      campaign: {
        organizationId: conn.organizationId,
        createdById: conn.userId,
        transport: "GMAIL_API",
        status: { in: ["ACTIVE", "PAUSED"] },
      },
    },
    select: { id: true, email: true, threadId: true, campaignId: true },
    orderBy: { lastSentAt: "desc" },
    take: 5000,
  });
  return rows.map((r) => ({ ...r, threadId: r.threadId as string }));
}

/** The mailbox's current history id (the starting point for future syncs). */
export async function currentHistoryId(gmail: gmail_v1.Gmail): Promise<string | null> {
  const { data } = await gmail.users.getProfile({ userId: "me" });
  return data.historyId ? String(data.historyId) : null;
}

async function record(verdicts: Map<string, { candidate: Candidate; verdict: InboundVerdict }>) {
  let replies = 0;
  let bounces = 0;
  for (const { candidate, verdict } of verdicts.values()) {
    if (!verdict) continue;
    // Re-check: the contact may have exited (unsubscribe, an earlier sync)
    // since the candidate list was read. recordIngestEvent writes an Event row
    // unconditionally, so guard here to keep counts honest.
    const fresh = await prisma.contact.findUnique({
      where: { id: candidate.id },
      select: { status: true },
    });
    if (!fresh || TERMINAL_STATUSES.includes(fresh.status)) continue;
    await recordIngestEvent({
      campaignId: candidate.campaignId,
      contactId: candidate.id,
      type: verdict,
    });
    if (verdict === "REPLY") replies++;
    else bounces++;
  }
  return { replies, bounces };
}

/** Check each candidate's whole thread directly (the cursor-less fallback). */
async function fallbackThreadCheck(
  gmail: gmail_v1.Gmail,
  conn: GoogleSendingConnection,
  candidates: Candidate[],
) {
  const verdicts = new Map<string, { candidate: Candidate; verdict: InboundVerdict }>();
  await mapPool(candidates.slice(0, MAX_FALLBACK_THREADS), CONCURRENCY, async (c) => {
    try {
      const { data } = await gmail.users.threads.get({
        userId: "me",
        id: c.threadId,
        format: "metadata",
        metadataHeaders: ["From", "X-Failed-Recipients"],
      });
      const v = foldVerdicts(
        (data.messages ?? [])
          .filter((m) => !(m.labelIds ?? []).includes("SENT"))
          .map((m) =>
            classifyInbound({
              from: headerValue(m, "from"),
              failedRecipients: headerValue(m, "x-failed-recipients"),
              contactEmail: c.email,
              selfEmail: conn.googleEmail,
            }),
          ),
      );
      if (v) verdicts.set(c.id, { candidate: c, verdict: v });
    } catch {
      // Thread deleted or unreadable: nothing to learn from it.
    }
  });
  return record(verdicts);
}

/**
 * Sync one mailbox. Callers handle auth errors (they propagate as Gaxios
 * errors / GmailAuthError and the dispatcher marks the mailbox broken).
 */
export async function syncMailbox(
  gmail: gmail_v1.Gmail,
  conn: GoogleSendingConnection,
): Promise<SyncSummary> {
  const candidates = await candidatesFor(conn);
  const now = new Date();

  // No cursor yet: start one from "now". Anything already in the mailbox
  // predates our sends, except for contacts migrated mid-sequence, which the
  // fallback check covers once.
  if (!conn.gmailHistoryId) {
    const fresh = await currentHistoryId(gmail);
    const r = candidates.length ? await fallbackThreadCheck(gmail, conn, candidates) : { replies: 0, bounces: 0 };
    await prisma.googleSendingConnection.update({
      where: { id: conn.id },
      data: { gmailHistoryId: fresh, lastSyncAt: now },
    });
    return { mode: "baseline", ...r };
  }

  if (!candidates.length) {
    // Nothing to watch. Leave the cursor where it is; if it ages out before
    // the next send, the 404 path below re-baselines it.
    await prisma.googleSendingConnection.update({
      where: { id: conn.id },
      data: { lastSyncAt: now },
    });
    return { mode: "skipped", replies: 0, bounces: 0 };
  }

  const byThread = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const list = byThread.get(c.threadId) ?? [];
    list.push(c);
    byThread.set(c.threadId, list);
  }

  const added = new Map<string, string>(); // gmail message id -> thread id
  let latest: string | null = conn.gmailHistoryId;
  let truncated = false;
  try {
    let pageToken: string | undefined;
    for (let page = 0; ; page++) {
      if (page >= MAX_HISTORY_PAGES) {
        truncated = true;
        break;
      }
      const { data } = await gmail.users.history.list({
        userId: "me",
        startHistoryId: conn.gmailHistoryId,
        historyTypes: ["messageAdded"],
        maxResults: HISTORY_PAGE_SIZE,
        pageToken,
      });
      for (const h of data.history ?? []) {
        for (const ma of h.messagesAdded ?? []) {
          const m = ma.message;
          if (!m?.id || !m.threadId) continue;
          const labels = m.labelIds ?? [];
          if (labels.includes("SENT") || labels.includes("DRAFT")) continue;
          if (byThread.has(m.threadId)) added.set(m.id, m.threadId);
        }
      }
      if (data.historyId) latest = String(data.historyId);
      pageToken = data.nextPageToken ?? undefined;
      if (!pageToken) break;
    }
  } catch (err) {
    if (!isNotFound(err)) throw err;
    truncated = true; // cursor expired
  }

  if (truncated) {
    const fresh = await currentHistoryId(gmail);
    const r = await fallbackThreadCheck(gmail, conn, candidates);
    await prisma.googleSendingConnection.update({
      where: { id: conn.id },
      data: { gmailHistoryId: fresh, lastSyncAt: now },
    });
    return { mode: "fallback", ...r };
  }

  const perContact = new Map<string, { candidate: Candidate; verdicts: InboundVerdict[] }>();
  await mapPool([...added.entries()], CONCURRENCY, async ([id, threadId]) => {
    let msg: gmail_v1.Schema$Message;
    try {
      ({ data: msg } = await gmail.users.messages.get({
        userId: "me",
        id,
        format: "metadata",
        metadataHeaders: ["From", "X-Failed-Recipients"],
      }));
    } catch {
      return; // deleted between history and fetch
    }
    for (const c of byThread.get(threadId) ?? []) {
      const v = classifyInbound({
        from: headerValue(msg, "from"),
        failedRecipients: headerValue(msg, "x-failed-recipients"),
        contactEmail: c.email,
        selfEmail: conn.googleEmail,
      });
      const entry = perContact.get(c.id) ?? { candidate: c, verdicts: [] };
      entry.verdicts.push(v);
      perContact.set(c.id, entry);
    }
  });

  const verdicts = new Map<string, { candidate: Candidate; verdict: InboundVerdict }>();
  for (const [id, e] of perContact) verdicts.set(id, { candidate: e.candidate, verdict: foldVerdicts(e.verdicts) });
  const r = await record(verdicts);

  await prisma.googleSendingConnection.update({
    where: { id: conn.id },
    data: { gmailHistoryId: latest, lastSyncAt: now },
  });
  return { mode: "history", ...r };
}
