/**
 * Transactional email — verification, password reset and org invites — sent
 * through the Gmail API from a dedicated Google Workspace mailbox
 * (e.g. no-reply@inboxrow.com).
 *
 * Auth is a Google Cloud SERVICE ACCOUNT with domain-wide delegation: the
 * Workspace admin authorizes its client ID for `gmail.send` once, and the
 * server then mints short-lived tokens that impersonate the no-reply mailbox.
 * There is no refresh token to rotate and no consent screen to re-visit, which
 * is what makes it safe on serverless — see SETUP.md for the one-time setup.
 *
 * This is deliberately SEPARATE from campaign sending (server/google/*), which
 * sends from each user's own Gmail on their own quota. Both end up at Gmail,
 * but they use different identities, different credentials and different
 * quotas, and a failure in one must never affect the other.
 *
 * Failure policy: every send logs and resolves rather than throwing. A dead
 * mailer must not take down signup or invites — BetterAuth awaits these, and a
 * throw here would surface to the user as a failed registration.
 */
import { google, type Auth } from "googleapis";
import { buildRawMime } from "@/server/mime";
import {
  verificationEmail,
  resetPasswordEmail,
  invitationEmail,
  type RenderedEmail,
} from "@/server/emailTemplates";

/** Least privilege: send only. It cannot read, search or delete any mail. */
const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

type MailerConfig = {
  client: Auth.JWT;
  fromAddr: string;
  fromName: string;
};

/**
 * The mailbox whose identity the service account assumes. This is separate from
 * the From address on purpose: impersonation requires a real, licensed Workspace
 * user, but that user can send as any address verified on it under
 * Gmail > Settings > Accounts > "Send mail as". So a no-reply@ alias on an
 * existing account works without paying for a dedicated seat. Defaults to the
 * From address, which is the right thing when no-reply@ IS its own mailbox.
 */
function impersonatedMailbox(fromAddr: string): string {
  return process.env.GOOGLE_MAILER_IMPERSONATE?.trim() || fromAddr;
}

/**
 * Resolved once per warm instance. The JWT client caches its access token
 * internally, so repeated sends on the same instance reuse one token rather
 * than re-signing an assertion per message. `null` = not configured.
 */
let cached: MailerConfig | null | undefined;

/**
 * Accepts the service-account JSON either verbatim or base64-encoded. Base64 is
 * the better shape for a Vercel env var — the raw JSON's newlines and quotes
 * survive copy-paste far less reliably.
 */
function parseServiceAccountKey(value: string): {
  client_email?: string;
  private_key?: string;
} | null {
  const trimmed = value.trim();
  const json = trimmed.startsWith("{")
    ? trimmed
    : Buffer.from(trimmed, "base64").toString("utf8");
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function getMailer(): MailerConfig | null {
  if (cached !== undefined) return cached;

  const rawKey = process.env.GOOGLE_MAILER_KEY_JSON;
  const fromAddr = process.env.GOOGLE_MAILER_FROM;

  if (!rawKey || !fromAddr) {
    console.warn(
      "[email] GOOGLE_MAILER_KEY_JSON / GOOGLE_MAILER_FROM not set — transactional email is disabled.",
    );
    cached = null;
    return cached;
  }

  const key = parseServiceAccountKey(rawKey);
  if (!key?.client_email || !key?.private_key) {
    console.error(
      "[email] GOOGLE_MAILER_KEY_JSON is not a valid service-account key (need client_email + private_key) — transactional email is disabled.",
    );
    cached = null;
    return cached;
  }

  cached = {
    client: new google.auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: [GMAIL_SEND_SCOPE],
      // Domain-wide delegation: act as this mailbox, not as the service account
      // (which has no mailbox of its own and cannot send).
      subject: impersonatedMailbox(fromAddr),
    }),
    fromAddr,
    fromName: process.env.GOOGLE_MAILER_FROM_NAME || "inboxrow",
  };
  return cached;
}

async function send(
  to: string,
  email: RenderedEmail,
  opts: { unsubscribeUrl?: string } = {},
): Promise<void> {
  const mailer = getMailer();
  if (!mailer) {
    console.warn("[email] mailer not configured — skipping email to", to);
    return;
  }

  try {
    // Tells well-behaved autoresponders not to reply to an account notice.
    const headers = ["Auto-Submitted: auto-generated"];
    // Notification mail (unlike verification/reset) is something a person can
    // reasonably want to stop. Advertising that in the headers is what keeps
    // Gmail treating it as wanted mail instead of bulk.
    if (opts.unsubscribeUrl) {
      headers.push(`List-Unsubscribe: <${opts.unsubscribeUrl}>`);
    }

    const raw = buildRawMime({
      to,
      subject: email.subject,
      html: email.html,
      plain: email.plain,
      fromAddr: mailer.fromAddr,
      fromName: mailer.fromName,
      extraHeaders: headers,
    });

    await google
      .gmail({ version: "v1", auth: mailer.client })
      .users.messages.send({ userId: "me", requestBody: { raw } });
  } catch (err) {
    // Surface enough to diagnose the failures that actually happen:
    // 403 unauthorized_client (delegation not authorized for the scope),
    // 400 invalid_grant (impersonated mailbox missing/suspended), and
    // 403 "From address not verified" (GOOGLE_MAILER_FROM isn't a send-as
    // alias on GOOGLE_MAILER_IMPERSONATE).
    const detail =
      err instanceof Error ? err.message : String(err);
    console.error(`[email] Gmail send to ${to} failed: ${detail}`);
  }
}

export function sendVerificationEmail(to: string, name: string, url: string) {
  return send(to, verificationEmail({ name, url }));
}

export function sendResetPasswordEmail(to: string, name: string, url: string) {
  return send(to, resetPasswordEmail({ name, url }));
}

/**
 * Campaign notifications (launched, completed, stalled). Separate entry point
 * from the account emails above because these carry List-Unsubscribe pointing
 * at the recipient's notification settings — they are wanted mail, but mail a
 * person is entitled to switch off.
 */
export function sendCampaignNotification(to: string, email: RenderedEmail) {
  const base = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  return send(to, email, {
    unsubscribeUrl: base ? `${base}/settings/notifications` : undefined,
  });
}

export function sendInvitationEmail(opts: {
  to: string;
  inviterName: string;
  orgName: string;
  role: string;
  inviteLink: string;
}) {
  return send(
    opts.to,
    invitationEmail({
      inviterName: opts.inviterName,
      orgName: opts.orgName,
      role: opts.role,
      inviteLink: opts.inviteLink,
    }),
  );
}
