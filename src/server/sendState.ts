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
 * Hard ceiling on sends per Google account per day, across ALL of a user's
 * campaigns. Set safely under Gmail's ~1,500/day Apps Script limit so a single
 * mailbox is never pushed to the edge (the July incident hit this). The
 * per-campaign `dailyCap` is applied on top of this.
 */
export const ACCOUNT_DAILY_LIMIT = 1200;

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

/** Start of the current UTC day — the window we count daily sends against. */
export function startOfUtcDay(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}
