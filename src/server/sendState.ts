import type { ContactStatus } from "@prisma/client";

/**
 * Contact statuses that mean "out of the sequence" — excluded from every future
 * send and follow-up. REPLIED / BOUNCED / UNSUBSCRIBED / FAILED are the
 * auto-exit reasons; COMPLETED means the whole sequence ran.
 */
export const TERMINAL_STATUSES: ContactStatus[] = [
  "REPLIED",
  "BOUNCED",
  "UNSUBSCRIBED",
  "FAILED",
  "COMPLETED",
];

/** Reasons a contact was removed from follow-ups mid-sequence (for reporting). */
export const EXIT_STATUSES: ContactStatus[] = [
  "REPLIED",
  "BOUNCED",
  "UNSUBSCRIBED",
  "FAILED",
];

/**
 * Hard ceilings on sends per Google account per day, across ALL campaigns that
 * account owns. Apps Script's real limits differ by account type — ~1,500
 * recipients/day on Google Workspace but only ~100/day on consumer @gmail.com —
 * so each tier is set safely under its true edge (the July incident hit this).
 * The per-campaign `dailyCap` is applied on top.
 */
export const WORKSPACE_DAILY_LIMIT = 1200; // under Workspace's ~1,500/day
export const CONSUMER_DAILY_LIMIT = 90; // under consumer Gmail's ~100/day

/** True for personal Google accounts (@gmail.com / @googlemail.com). */
export function isConsumerGmail(email?: string | null): boolean {
  return /@(gmail|googlemail)\.com$/i.test((email ?? "").trim());
}

/** The daily ceiling for whichever account type is doing the sending. When the
 *  sender's address is unknown, assume consumer — the safe (lower) bound. */
export function accountDailyLimit(senderEmail?: string | null): number {
  if (!senderEmail) return CONSUMER_DAILY_LIMIT;
  return isConsumerGmail(senderEmail)
    ? CONSUMER_DAILY_LIMIT
    : WORKSPACE_DAILY_LIMIT;
}

/** Default pacing gap between individual sends (seconds). */
export const SEND_GAP_SECONDS = 10;

/** Max sends handed out in one next-batch poll. Keeps each run short + paced. */
export const BATCH_SIZE = 20;

/**
 * How long a claimed-but-unreported send stays locked. If a sender run dies or
 * stops on a transient error mid-batch, the contact frees up after this and is
 * re-offered — never lost, never double-sent within the window.
 */
export const CLAIM_TTL_MS = 10 * 60 * 1000;

/**
 * The rolling window daily send caps are counted against. Gmail / Apps Script
 * quotas replenish on a rolling ~24h basis, so a fixed UTC-midnight reset would
 * let a sender burst up to ~2× the cap across the boundary — count the last 24h
 * instead.
 */
export const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
