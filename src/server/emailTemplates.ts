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
