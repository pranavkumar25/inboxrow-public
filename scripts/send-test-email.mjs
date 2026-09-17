/**
 * Verifies the transactional-email setup: signs a service-account assertion,
 * impersonates a Workspace mailbox via domain-wide delegation, and (unless
 * --check) sends one real message through the Gmail API.
 *
 * Setup fails in two distinct places, so they can be tested separately:
 *   1. IMPERSONATION — can the service account mint a token for the mailbox?
 *      Governed by the domain-wide delegation grant. `--check` stops here.
 *   2. SEND-AS — is GOOGLE_MAILER_FROM an address that mailbox may send as?
 *      Governed by Gmail's "Send mail as" verification.
 *
 * Usage:
 *   npm run email:test -- --check                 # impersonation only, sends nothing
 *   npm run email:test -- --check user@domain.com # probe a specific mailbox
 *   npm run email:test -- you@example.com         # full send
 */
import { google } from "googleapis";

const SCOPE = "https://www.googleapis.com/auth/gmail.send";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const positional = args.filter((a) => !a.startsWith("--"));
const to = checkOnly ? null : positional[0];
const subjectOverride = checkOnly ? positional[0] : null;

if (!checkOnly && !to) {
  console.error(
    [
      "Usage:",
      "  npm run email:test -- --check                 (impersonation only)",
      "  npm run email:test -- --check user@domain.com (probe one mailbox)",
      "  npm run email:test -- you@example.com         (full send)",
    ].join("\n"),
  );
  process.exit(1);
}

const rawKey = process.env.GOOGLE_MAILER_KEY_JSON;
const from = process.env.GOOGLE_MAILER_FROM;
const fromName = process.env.GOOGLE_MAILER_FROM_NAME || "inboxrow";
const subject =
  subjectOverride || process.env.GOOGLE_MAILER_IMPERSONATE?.trim() || from;

if (!rawKey) {
  console.error("GOOGLE_MAILER_KEY_JSON is not set in .env.local.");
  process.exit(1);
}
if (!from && !subjectOverride) {
  console.error(
    "GOOGLE_MAILER_FROM is not set in .env.local (or pass a mailbox: --check user@domain.com).",
  );
  process.exit(1);
}

const trimmed = rawKey.trim();
let key;
try {
  key = JSON.parse(
    trimmed.startsWith("{")
      ? trimmed
      : Buffer.from(trimmed, "base64").toString("utf8"),
  );
} catch {
  console.error(
    "GOOGLE_MAILER_KEY_JSON is neither valid JSON nor valid base64-encoded JSON.",
  );
  process.exit(1);
}

if (!key.client_email || !key.private_key) {
  console.error(
    "That key is missing client_email / private_key — download the JSON key for the service account, not the OAuth client.",
  );
  process.exit(1);
}

console.log(`service account : ${key.client_email}`);
console.log(`client id       : ${key.client_id ?? "(absent from key file)"}`);
console.log(`impersonating   : ${subject}`);
if (!checkOnly) {
  console.log(
    `sending as      : ${from}${subject !== from ? "  (send-as alias)" : ""}`,
  );
  console.log(`sending to      : ${to}`);
}
console.log("");

const auth = new google.auth.JWT({
  email: key.client_email,
  key: key.private_key,
  scopes: [SCOPE],
  subject,
});

/** Printed when Google refuses to mint a token for `subject`. */
function explainImpersonationFailure(msg) {
  if (msg.includes("unauthorized_client")) {
    console.error(
      [
        "Domain-wide delegation isn't authorized for this scope.",
        "",
        "In Admin Console > Security > Access and data control > API controls",
        `> Domain-wide delegation, add client ID ${key.client_id ?? "(from the key file)"}`,
        `with exactly this scope:  ${SCOPE}`,
        "",
        "The scope string must match character for character. Changes can take",
        "a few minutes to propagate — wait and re-run before changing anything.",
      ].join("\n"),
    );
    return true;
  }
  if (msg.includes("invalid_grant")) {
    console.error(
      [
        `Google won't issue a token for ${subject}.`,
        "",
        "Usually: that mailbox doesn't exist, is suspended, or sits in a",
        "different domain than the one where you authorized delegation.",
        "It must be a real, licensed Workspace user with a mailbox — a group",
        "or a bare alias will not work as the impersonation target. Set",
        "GOOGLE_MAILER_IMPERSONATE to a real user and keep GOOGLE_MAILER_FROM",
        "as the alias you send as.",
      ].join("\n"),
    );
    return true;
  }
  return false;
}

// --check stops after proving impersonation works. Nothing is sent.
if (checkOnly) {
  try {
    await auth.authorize();
    console.log(`✓ Impersonation OK — minted a gmail.send token for ${subject}.`);
    console.log("  Delegation is correctly authorized. Nothing was sent.");
    console.log("");
    console.log("  Next, verify the send-as alias with a real message:");
    console.log("    npm run email:test -- you@example.com");
    process.exit(0);
  } catch (err) {
    const msg = String(err?.message ?? err);
    console.error(`✗ Could not impersonate ${subject}: ${msg}\n`);
    explainImpersonationFailure(msg);
    process.exit(1);
  }
}

const mime = [
  `From: "${fromName}" <${from}>`,
  `To: ${to}`,
  "Subject: inboxrow mailer test",
  "MIME-Version: 1.0",
  "Auto-Submitted: auto-generated",
  'Content-Type: text/plain; charset="UTF-8"',
  "",
  "If you're reading this, the inboxrow transactional mailer is working:",
  "the service account signed an assertion, impersonated the no-reply mailbox",
  "and Gmail accepted the message.",
  "",
  `Sent ${new Date().toISOString()}`,
].join("\r\n");

try {
  const res = await google.gmail({ version: "v1", auth }).users.messages.send({
    userId: "me",
    requestBody: { raw: Buffer.from(mime, "utf8").toString("base64url") },
  });
  console.log(`✓ Sent. Gmail message id: ${res.data.id}`);
  console.log(`  Check ${to} — and the Sent folder of ${from}.`);
} catch (err) {
  const msg = String(err?.message ?? err);
  console.error(`\n✗ Send failed: ${msg}\n`);

  // Delegation problems look the same here as in --check, so reuse that copy.
  if (!explainImpersonationFailure(msg)) {
    if (/from.{0,20}address|not verified|Invalid From|Delegation denied/i.test(msg)) {
      console.error(
        [
          `${subject} is not allowed to send as ${from}.`,
          "",
          "Impersonation worked, so delegation is fine — the send-as alias is",
          `the missing piece. Sign in as ${subject} → Gmail → Settings →`,
          `Accounts and Import → "Send mail as" → add ${from} and complete the`,
          "verification email Google sends. Then re-run.",
          "",
          "(If those two addresses should be the same, clear",
          "GOOGLE_MAILER_IMPERSONATE instead.)",
        ].join("\n"),
      );
    } else if (
      msg.includes("Gmail API has not been used") ||
      msg.includes("accessNotConfigured")
    ) {
      console.error(
        "Enable the Gmail API in the Google Cloud project that owns this service account, then re-run.",
      );
    }
  }
  process.exit(1);
}
