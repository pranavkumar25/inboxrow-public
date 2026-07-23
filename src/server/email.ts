/**
 * Transactional email via Loops (https://loops.so). Each email maps to a Loops
 * "transactional email" whose ID + data variables are configured in Loops and
 * referenced here by env var. If the API key or a specific transactional ID is
 * missing, we log and no-op rather than throw — so local dev / partial setup
 * never blocks signup or invites.
 *
 * Loops template data variables (create the templates with these exact keys):
 *   verification : name, url
 *   reset        : name, url
 *   invite       : inviterName, orgName, role, inviteLink
 */

const LOOPS_ENDPOINT = "https://app.loops.so/api/v1/transactional";

async function sendTransactional(
  transactionalId: string | undefined,
  email: string,
  dataVariables: Record<string, string>,
): Promise<void> {
  const apiKey = process.env.LOOPS_API_KEY;
  if (!apiKey) {
    console.warn("[email] LOOPS_API_KEY not set — skipping email to", email);
    return;
  }
  if (!transactionalId) {
    console.warn(
      "[email] no Loops transactional ID configured for this email — skipping to",
      email,
    );
    return;
  }

  try {
    const res = await fetch(LOOPS_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ transactionalId, email, dataVariables }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[email] Loops send failed (${res.status}): ${body}`);
    }
  } catch (err) {
    console.error("[email] Loops send threw:", err);
  }
}

export function sendVerificationEmail(to: string, name: string, url: string) {
  return sendTransactional(
    process.env.LOOPS_TRANSACTIONAL_VERIFICATION_ID,
    to,
    { name: name || to, url },
  );
}

export function sendResetPasswordEmail(to: string, name: string, url: string) {
  return sendTransactional(process.env.LOOPS_TRANSACTIONAL_RESET_ID, to, {
    name: name || to,
    url,
  });
}

export function sendInvitationEmail(opts: {
  to: string;
  inviterName: string;
  orgName: string;
  role: string;
  inviteLink: string;
}) {
  return sendTransactional(process.env.LOOPS_TRANSACTIONAL_INVITE_ID, opts.to, {
    inviterName: opts.inviterName,
    orgName: opts.orgName,
    role: opts.role,
    inviteLink: opts.inviteLink,
  });
}
