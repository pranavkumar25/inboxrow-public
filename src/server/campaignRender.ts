/**
 * Server-side email rendering for the pull-model sender.
 *
 * The Apps Script no longer renders anything — it just sends what this module
 * produces. Everything a single send needs (final subject, HTML, plain-text,
 * thread) is computed here from the campaign + sequence + contact, so the DB
 * stays the single source of truth and per-recipient merge stays consistent.
 */
import type { Campaign, Contact, SequenceStep } from "@prisma/client";
import { sign } from "@/server/crypto";

/** One ready-to-send email handed to the Apps Script. */
export type RenderedSend = {
  contactId: string;
  email: string;
  subject: string;
  html: string;
  plain: string;
  stepOrder: number;
  threadId: string;
  isFollowup: boolean;
};

const MERGE = /\{\{\s*([\w.]+)\s*\}\}/g;

/** Escape a merge VALUE for safe insertion into HTML. The template itself is
 *  trusted author HTML; only the substituted contact data is escaped, so a
 *  poisoned CSV cell can't inject markup/links into every rendered email. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTemplate(tpl: string, data: Record<string, unknown>): string {
  return String(tpl).replace(MERGE, (_, key: string) =>
    data[key] != null ? escapeHtml(String(data[key])) : "",
  );
}

/** Tracking-link signatures bind (campaign, contact, and — for clicks — the
 *  exact destination) so opens/clicks can't be forged and the click redirect
 *  can't be swapped to an attacker URL (open-redirect abuse of our domain). */
function clickSig(campaignId: string, contactId: string, url: string): string {
  return sign(`click:${campaignId}:${contactId}:${url}`);
}
function openSig(campaignId: string, contactId: string, step: number): string {
  return sign(`open:${campaignId}:${contactId}:${step}`);
}

function wrapLinks(
  html: string,
  base: string,
  campaignId: string,
  contactId: string,
): string {
  return html.replace(/href="(https?:\/\/[^"]+)"/g, (_, url: string) => {
    return `href="${base}/api/track/click?c=${encodeURIComponent(
      campaignId,
    )}&u=${encodeURIComponent(contactId)}&url=${encodeURIComponent(
      url,
    )}&sig=${clickSig(campaignId, contactId, url)}"`;
  });
}

function openPixel(
  base: string,
  campaignId: string,
  contactId: string,
  stepOrder: number,
): string {
  return `<img src="${base}/api/track/open?c=${encodeURIComponent(
    campaignId,
  )}&u=${encodeURIComponent(contactId)}&s=${encodeURIComponent(
    String(stepOrder),
  )}&sig=${openSig(campaignId, contactId, stepOrder)}" width="1" height="1" alt="" style="display:none">`;
}

/** Signed one-click unsubscribe URL, exposed to templates as {{unsubscribeUrl}}. */
function unsubscribeUrl(base: string, campaignId: string, contactId: string): string {
  return `${base}/api/unsubscribe?c=${encodeURIComponent(
    campaignId,
  )}&u=${encodeURIComponent(contactId)}&sig=${sign(
    `unsub:${campaignId}:${contactId}`,
  )}`;
}

function stripHtml(html: string): string {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}

export type RenderOptions = {
  baseUrl: string;
  trackOpens: boolean;
  trackClicks: boolean;
};

/**
 * Build the send for a contact at its current step. Returns null if the step
 * doesn't exist (e.g. a follow-up step was deleted) so the caller can skip it.
 * Step 0 is the campaign's initial email; steps 1..N come from SequenceStep.
 */
export function renderSend(
  campaign: Pick<Campaign, "id" | "subject" | "bodyHtml" | "unsubscribeHtml">,
  steps: Pick<SequenceStep, "stepOrder" | "subject" | "bodyHtml">[],
  contact: Pick<
    Contact,
    | "id"
    | "email"
    | "firstName"
    | "lastName"
    | "company"
    | "fields"
    | "currentStep"
    | "threadId"
  >,
  opts: RenderOptions,
): RenderedSend | null {
  const step = contact.currentStep;
  const isFollowup = step > 0;

  let subjectTpl: string;
  let bodyTpl: string;
  // A follow-up with no subject of its own replies within the thread reusing the
  // original subject as "Re: …" — the server now builds that (it used to be the
  // script reading the thread's last message).
  let deriveReSubject = false;
  if (!isFollowup) {
    subjectTpl = campaign.subject;
    bodyTpl = campaign.bodyHtml;
  } else {
    const s = steps.find((x) => x.stepOrder === step);
    if (!s) return null; // step no longer exists — skip this contact
    const hasOwnSubject = s.subject != null && s.subject !== "";
    subjectTpl = hasOwnSubject ? s.subject! : campaign.subject;
    deriveReSubject = !hasOwnSubject;
    bodyTpl = s.bodyHtml ?? "";
  }

  const fields =
    contact.fields && typeof contact.fields === "object"
      ? (contact.fields as Record<string, unknown>)
      : {};
  const data: Record<string, unknown> = {
    email: contact.email,
    firstName: contact.firstName ?? "",
    lastName: contact.lastName ?? "",
    company: contact.company ?? "",
    ...fields,
    // A signed, self-scoped unsubscribe link the footer can embed via
    // {{unsubscribeUrl}}. Set last so a CSV column can't override it.
    unsubscribeUrl: opts.baseUrl
      ? unsubscribeUrl(opts.baseUrl, campaign.id, contact.id)
      : "",
  };

  let subject = renderTemplate(subjectTpl, data);
  if (deriveReSubject && !/^\s*re:/i.test(subject)) subject = `Re: ${subject}`;
  let html = renderTemplate(bodyTpl, data);
  if (opts.trackClicks && opts.baseUrl) {
    html = wrapLinks(html, opts.baseUrl, campaign.id, contact.id);
  }
  if (opts.trackOpens && opts.baseUrl) {
    html += openPixel(opts.baseUrl, campaign.id, contact.id, step);
  }
  // Footer runs through the template engine too, so {{unsubscribeUrl}} resolves.
  if (campaign.unsubscribeHtml) {
    html += renderTemplate(String(campaign.unsubscribeHtml), data);
  }

  return {
    contactId: contact.id,
    email: contact.email,
    subject,
    html,
    plain: stripHtml(html),
    stepOrder: step,
    threadId: contact.threadId ?? "",
    isFollowup,
  };
}
