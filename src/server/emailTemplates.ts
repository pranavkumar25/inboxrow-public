/**
 * Transactional email bodies, rendered as self-contained HTML + plain-text
 * pairs. These are the emails inboxrow sends about ITSELF (verify your address,
 * reset your password, you've been invited) — not campaign mail, which is
 * composed by users and assembled in campaignRender.ts.
 *
 * Email clients strip <style> blocks, ignore CSS custom properties and have
 * patchy flexbox support, so everything here is table layout + inline styles
 * with literal hex colors. The values below are the flattened equivalents of
 * the light-mode tokens in app/tokens.css — accent deliberately stays out of
 * buttons (the CTA is brand black), matching the in-app auth shell.
 */

const BRAND = {
  ink: "#101014", // brand black — headings, CTA background
  muted: "#6e6e72", // secondary copy
  faint: "#97979b", // footer / legal
  surface: "#ffffff", // card
  recess: "#f4f4f4", // page surround
  line: "#ebebeb", // hairline
  accent: "#35abff", // links only
} as const;

/** Escape text interpolated into HTML. Names and org names are user-supplied. */
function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type RenderedEmail = { subject: string; html: string; plain: string };

type ShellInput = {
  /** Inbox-preview line. Shown next to the subject, hidden in the body. */
  preheader: string;
  heading: string;
  /** Already-escaped HTML paragraphs. */
  bodyHtml: string;
  cta: { label: string; url: string };
  /** Shown under the CTA, above the footer rule. Already-escaped HTML. */
  noteHtml?: string;
};

/**
 * The shared card: logotype, heading, copy, one primary button, a copy-paste
 * fallback link (buttons get stripped by some corporate gateways) and a footer.
 */
function shell(input: ShellInput): string {
  const { preheader, heading, bodyHtml, cta, noteHtml } = input;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:${BRAND.recess};">
<div style="display:none;font-size:1px;color:${BRAND.recess};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${BRAND.recess};">
<tr>
<td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;width:100%;">

<tr>
<td style="padding:0 0 24px 4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;letter-spacing:-0.01em;color:${BRAND.ink};">
inboxrow
</td>
</tr>

<tr>
<td style="background-color:${BRAND.surface};border:1px solid ${BRAND.line};border-radius:12px;padding:36px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

<tr>
<td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;line-height:1.35;font-weight:600;letter-spacing:-0.015em;color:${BRAND.ink};padding:0 0 14px;">
${esc(heading)}
</td>
</tr>

<tr>
<td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};padding:0 0 28px;">
${bodyHtml}
</td>
</tr>

<tr>
<td style="padding:0 0 24px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="background-color:${BRAND.ink};border-radius:8px;">
<a href="${esc(cta.url)}" style="display:inline-block;padding:12px 22px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:500;line-height:1;color:#ffffff;text-decoration:none;">${esc(cta.label)}</a>
</td>
</tr>
</table>
</td>
</tr>

<tr>
<td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:${BRAND.faint};padding:0 0 4px;">
Or paste this link into your browser:
</td>
</tr>
<tr>
<td style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.5;word-break:break-all;padding:0 0 28px;">
<a href="${esc(cta.url)}" style="color:${BRAND.accent};text-decoration:none;">${esc(cta.url)}</a>
</td>
</tr>
${
  noteHtml
    ? `<tr>
<td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:${BRAND.faint};border-top:1px solid ${BRAND.line};padding:20px 0 0;">
${noteHtml}
</td>
</tr>`
    : ""
}
</table>
</td>
</tr>

<tr>
<td style="padding:20px 4px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:${BRAND.faint};">
Sent by inboxrow. This is an automated message about your account — you can't reply to it.
</td>
</tr>

</table>
</td>
</tr>
</table>
</body>
</html>`;
}

/** Collapse a plain-text body's indentation and trim the edges. */
function text(body: string): string {
  return body.trim().replace(/[ \t]+\n/g, "\n") + "\n";
}

export function verificationEmail(opts: {
  name: string;
  url: string;
}): RenderedEmail {
  const greeting = opts.name ? `Hi ${esc(opts.name)},` : "Hi,";
  return {
    subject: "Confirm your email address",
    html: shell({
      preheader: "Confirm your email address to finish setting up inboxrow.",
      heading: "Confirm your email address",
      bodyHtml: `<p style="margin:0 0 12px;">${greeting}</p>
<p style="margin:0;">Confirm this address to finish setting up your inboxrow account.</p>`,
      cta: { label: "Confirm email address", url: opts.url },
      noteHtml: "If you didn't create an inboxrow account, you can ignore this email.",
    }),
    plain: text(`
${opts.name ? `Hi ${opts.name},` : "Hi,"}

Confirm this address to finish setting up your inboxrow account:

${opts.url}

If you didn't create an inboxrow account, you can ignore this email.
`),
  };
}

export function resetPasswordEmail(opts: {
  name: string;
  url: string;
}): RenderedEmail {
  const greeting = opts.name ? `Hi ${esc(opts.name)},` : "Hi,";
  return {
    subject: "Reset your inboxrow password",
    html: shell({
      preheader: "Choose a new password for your inboxrow account.",
      heading: "Reset your password",
      bodyHtml: `<p style="margin:0 0 12px;">${greeting}</p>
<p style="margin:0;">Use the link below to choose a new password for your inboxrow account.</p>`,
      cta: { label: "Reset password", url: opts.url },
      noteHtml:
        "If you didn't ask for a password reset, you can ignore this email — your password stays unchanged.",
    }),
    plain: text(`
${opts.name ? `Hi ${opts.name},` : "Hi,"}

Use the link below to choose a new password for your inboxrow account:

${opts.url}

If you didn't ask for a password reset, you can ignore this email — your
password stays unchanged.
`),
  };
}

export function invitationEmail(opts: {
  inviterName: string;
  orgName: string;
  role: string;
  inviteLink: string;
}): RenderedEmail {
  return {
    subject: `${opts.inviterName} invited you to ${opts.orgName} on inboxrow`,
    html: shell({
      preheader: `Join ${opts.orgName} on inboxrow as ${opts.role}.`,
      heading: `Join ${esc(opts.orgName)} on inboxrow`,
      bodyHtml: `<p style="margin:0;"><strong style="color:${BRAND.ink};font-weight:600;">${esc(opts.inviterName)}</strong> invited you to join <strong style="color:${BRAND.ink};font-weight:600;">${esc(opts.orgName)}</strong> as <strong style="color:${BRAND.ink};font-weight:600;">${esc(opts.role)}</strong>.</p>`,
      cta: { label: "Accept invitation", url: opts.inviteLink },
      noteHtml:
        "If you weren't expecting this invitation, you can safely ignore this email.",
    }),
    plain: text(`
${opts.inviterName} invited you to join ${opts.orgName} on inboxrow as ${opts.role}.

Accept the invitation:

${opts.inviteLink}

If you weren't expecting this invitation, you can safely ignore this email.
`),
  };
}

/**
 * Campaign notification bodies. One template, parameterised by kind, because
 * they share a shape: what happened, to which campaign, what to do about it.
 *
 * `tone` drives a small status chip — a launch and a stalled sender should not
 * look identical when someone is scanning their inbox on a phone.
 */
type NotificationCopy = {
  subject: (campaign: string) => string;
  heading: string;
  body: string;
  /** What the reader should do. Empty when there is nothing to do. */
  action: string;
  cta: string;
  tone: "good" | "warn";
};

const NOTIFICATION_COPY: Record<string, NotificationCopy> = {
  LAUNCHED: {
    subject: (c) => `${c} is live`,
    heading: "Campaign launched",
    body: "The sending engine is provisioned and the first messages are on their way.",
    action: "",
    cta: "View campaign",
    tone: "good",
  },
  COMPLETED: {
    subject: (c) => `${c} has finished`,
    heading: "Campaign completed",
    body: "Every contact has finished the sequence — sent, replied, bounced or unsubscribed. No further mail will go out.",
    action: "",
    cta: "View results",
    tone: "good",
  },
  PROVISION_FAILED: {
    subject: (c) => `${c} could not be set up`,
    heading: "Provisioning failed",
    body: "Setting up the sending engine failed, so the campaign was returned to draft. Nothing was sent.",
    action: "Open the campaign and provision it again. If it keeps failing, check that the sender's Google account is still connected.",
    cta: "Retry provisioning",
    tone: "warn",
  },
  NEEDS_AUTHORIZATION: {
    subject: (c) => `${c} is waiting for you to authorize sending`,
    heading: "Sending needs authorization",
    body: "The campaign is provisioned but the sender hasn't completed the one-time Gmail consent yet, so nothing is sending.",
    action: "Open the campaign and click Authorize sending. It takes a few seconds and only has to be done once per sender.",
    cta: "Authorize sending",
    tone: "warn",
  },
  SENDS_FAILING: {
    subject: (c) => `Sends are failing on ${c}`,
    heading: "Sends are failing",
    body: "Gmail rejected one or more messages from this campaign.",
    action: "Check the campaign's activity for the specific errors. Common causes are an invalid send-as alias or a malformed recipient address.",
    cta: "View activity",
    tone: "warn",
  },
  BOUNCES_HIGH: {
    subject: (c) => `${c} has a high bounce rate`,
    heading: "Bounce rate is high",
    body: "An unusual share of this campaign's messages are bouncing, which puts your sending domain's reputation at risk.",
    action: "Pause the campaign and clean the list. Repeated bounces are the fastest way to get a domain filtered into spam.",
    cta: "Review campaign",
    tone: "warn",
  },
  QUOTA_REACHED: {
    subject: (c) => `${c} paused — daily sending limit reached`,
    heading: "Daily sending limit reached",
    body: "The sender's Google account has hit its daily send ceiling, so this campaign has stopped for now.",
    action: "Nothing to do — sending resumes automatically as the quota replenishes over the next 24 hours. To move faster, lower the campaign's daily cap or assign a different sender.",
    cta: "View campaign",
    tone: "warn",
  },
  CONNECTION_BROKEN: {
    subject: (c) => `${c} stopped — reconnect Google`,
    heading: "Google connection needs reconnecting",
    body: "The sender's Google authorization is no longer valid, so this campaign cannot send.",
    action: "Reconnect the Google account under Settings > Google. The campaign resumes on its own once the connection is restored.",
    cta: "Reconnect Google",
    tone: "warn",
  },
};

export function campaignNotificationEmail(opts: {
  kind: string;
  recipientName: string;
  campaignName: string;
  campaignUrl: string;
  detail?: string;
}): RenderedEmail {
  const copy = NOTIFICATION_COPY[opts.kind];
  if (!copy) {
    // Unknown kind — degrade to something sendable rather than throwing inside
    // a fire-and-forget notification path.
    return {
      subject: `Update on ${opts.campaignName}`,
      html: shell({
        preheader: `Update on ${opts.campaignName}.`,
        heading: `Update on ${esc(opts.campaignName)}`,
        bodyHtml: `<p style="margin:0;">${esc(opts.detail || "There is an update on this campaign.")}</p>`,
        cta: { label: "View campaign", url: opts.campaignUrl },
      }),
      plain: text(`${opts.detail || "There is an update on this campaign."}\n\n${opts.campaignUrl}`),
    };
  }

  const greeting = opts.recipientName ? `Hi ${esc(opts.recipientName)},` : "Hi,";
  const chipColor = copy.tone === "good" ? BRAND.ink : "#9a6400";
  const chipBg = copy.tone === "good" ? BRAND.recess : "#fff6e5";

  const parts = [
    `<p style="margin:0 0 12px;">${greeting}</p>`,
    `<p style="margin:0 0 14px;">${copy.body}</p>`,
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;">
<tr><td style="background-color:${chipBg};border-radius:6px;padding:10px 14px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:${chipColor};">
<strong style="font-weight:600;">${esc(opts.campaignName)}</strong>${opts.detail ? `<br>${esc(opts.detail)}` : ""}
</td></tr></table>`,
  ];
  if (copy.action) {
    parts.push(`<p style="margin:0;">${esc(copy.action)}</p>`);
  }

  const plainLines = [
    opts.recipientName ? `Hi ${opts.recipientName},` : "Hi,",
    "",
    copy.body,
    "",
    `Campaign: ${opts.campaignName}`,
  ];
  if (opts.detail) plainLines.push(opts.detail);
  if (copy.action) plainLines.push("", copy.action);
  plainLines.push("", opts.campaignUrl);

  return {
    subject: copy.subject(opts.campaignName),
    html: shell({
      preheader: copy.body,
      heading: copy.heading,
      bodyHtml: parts.join("\n"),
      cta: { label: copy.cta, url: opts.campaignUrl },
      noteHtml:
        'You are getting this because you own this campaign or administer this organization. Change what you receive under Settings &rsaquo; Notifications.',
    }),
    plain: text(plainLines.join("\n")),
  };
}
