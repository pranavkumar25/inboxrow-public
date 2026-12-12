/**
 * Pure helpers for reading Gmail metadata, shared by the reply/bounce sync and
 * the Sent-mail idempotency check. No I/O, so they can be checked in isolation.
 */

type HeaderBag = { payload?: { headers?: Array<{ name?: string | null; value?: string | null }> | null } | null };

/** Value of one header on a metadata-format message ("" when absent). */
export function headerValue(message: HeaderBag | null | undefined, name: string): string {
  const want = name.toLowerCase();
  for (const h of message?.payload?.headers ?? []) {
    if (String(h?.name ?? "").toLowerCase() === want) return String(h?.value ?? "");
  }
  return "";
}

/** Bare lowercase addresses found in a header value like `"Ann" <ann@x.com>, b@y.com`. */
export function addressesIn(value: string): string[] {
  const out: string[] = [];
  const re = /[A-Za-z0-9._%+'!#$&*/=?^`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  for (const m of value.matchAll(re)) out.push(m[0].toLowerCase());
  return out;
}

export type InboundVerdict = "REPLY" | "BOUNCE" | null;

/**
 * Decide what one inbound message in a contact's thread means.
 *
 * Same rules the Apps Script uses, plus X-Failed-Recipients:
 *   - from mailer-daemon / postmaster, or a DSN naming the contact → BOUNCE
 *   - from the contact's own address → REPLY (auto-replies count, as before)
 *   - anything else (the sender's own mail, a colleague) → nothing
 */
export function classifyInbound(input: {
  from: string;
  failedRecipients?: string;
  contactEmail: string;
  selfEmail?: string | null;
}): InboundVerdict {
  const from = input.from.toLowerCase();
  const contact = input.contactEmail.trim().toLowerCase();
  const self = (input.selfEmail ?? "").trim().toLowerCase();
  const fromAddrs = addressesIn(from);

  if (self && fromAddrs.includes(self)) return null;

  const failed = addressesIn(input.failedRecipients ?? "");
  if (contact && failed.includes(contact)) return "BOUNCE";
  if (from.includes("mailer-daemon") || from.includes("postmaster")) return "BOUNCE";

  if (contact && (fromAddrs.includes(contact) || from.includes(contact))) return "REPLY";
  return null;
}

/** Fold several verdicts for one contact: a reply wins over a bounce. */
export function foldVerdicts(verdicts: InboundVerdict[]): InboundVerdict {
  if (verdicts.includes("REPLY")) return "REPLY";
  if (verdicts.includes("BOUNCE")) return "BOUNCE";
  return null;
}
