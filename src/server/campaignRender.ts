/**
 * Server-side email rendering for the pull-model sender.
 *
 * The Apps Script no longer renders anything — it just sends what this module
 * produces. Everything a single send needs (final subject, HTML, plain-text,
 * thread) is computed here from the campaign + sequence + contact, so the DB
 * stays the single source of truth and per-recipient merge stays consistent.
 */
import type { Campaign, Contact, SequenceStep } from "@prisma/client";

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

function renderTemplate(tpl: string, data: Record<string, unknown>): string {
  return String(tpl).replace(MERGE, (_, key: string) =>
    data[key] != null ? String(data[key]) : "",
  );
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
    )}&u=${encodeURIComponent(contactId)}&url=${encodeURIComponent(url)}"`;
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
  )}" width="1" height="1" alt="" style="display:none">`;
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
  if (!isFollowup) {
    subjectTpl = campaign.subject;
    bodyTpl = campaign.bodyHtml;
  } else {
    const s = steps.find((x) => x.stepOrder === step);
    if (!s) return null; // step no longer exists — skip this contact
    subjectTpl = s.subject ?? ""; // empty subject = reply in the same thread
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
  };

  const subject = renderTemplate(subjectTpl, data);
  let html = renderTemplate(bodyTpl, data);
  if (opts.trackClicks && opts.baseUrl) {
    html = wrapLinks(html, opts.baseUrl, campaign.id, contact.id);
  }
  if (opts.trackOpens && opts.baseUrl) {
    html += openPixel(opts.baseUrl, campaign.id, contact.id, step);
  }
  if (campaign.unsubscribeHtml) html += String(campaign.unsubscribeHtml);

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
