import { prisma } from "@/server/db";
import { decrypt } from "@/server/crypto";
import { trackingBaseUrl } from "@/server/config";

/**
 * Scopes the SENDING connection requests (sensitive tier). These let inboxrow
 * provision, per campaign, a standalone Apps Script in the connecting member's
 * own Drive. Gmail send/read are NOT here — the script authorizes those
 * separately under the sender's account, which is what keeps every send on
 * that member's own Gmail quota.
 *
 *   openid/email/profile  identify the connected Google account
 *   drive.file            delete the campaign script once it's done (per-file)
 *   script.projects       create/update the campaign's Apps Script
 *   script.deployments    deploy it as a web app for the in-app authorize popup
 */
export const SENDING_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/script.projects",
  "https://www.googleapis.com/auth/script.deployments",
];

/**
 * Scopes for the DIRECT (GMAIL_API) sending connection. No Drive or Apps Script
 * access at all: inboxrow's server sends and watches replies itself.
 *
 *   gmail.send      send mail as the user (sensitive; cannot read the mailbox)
 *   gmail.metadata  read headers and labels only, never bodies (restricted).
 *                   Needed for the sent Message-ID (threaded follow-ups) and
 *                   for spotting replies and bounces via Gmail history.
 */
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const GMAIL_METADATA_SCOPE = "https://www.googleapis.com/auth/gmail.metadata";
export const DIRECT_REQUIRED_SCOPES = [GMAIL_SEND_SCOPE, GMAIL_METADATA_SCOPE];
export const DIRECT_SCOPES = ["openid", "email", "profile", ...DIRECT_REQUIRED_SCOPES];

/**
 * Which OAuth client issued a connection's tokens:
 *   byo            the org's own Google Cloud client (Internal, exempt)
 *   central        inboxrow's main client (login + Apps Script provisioning)
 *   central_gmail  inboxrow's separate Gmail client for direct sending, in its
 *                  own Cloud project so its unverified status and user cap can
 *                  never affect sign-in or script provisioning
 */
export type ClientSource = "byo" | "central" | "central_gmail";

export type OAuthClientCreds = {
  clientId: string;
  clientSecret: string;
  source: ClientSource;
};

/** Raised when neither the org nor the environment provides an OAuth client. */
export class NoGoogleClientError extends Error {
  constructor(
    message = "No Google OAuth client configured for this organization. Add the org's Google credentials in Settings, or set GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET.",
  ) {
    super(message);
    this.name = "NoGoogleClientError";
  }
}

/**
 * The OAuth client this org uses for the Google SENDING connection:
 *  - BYO: the org pasted its own Google Cloud client id/secret (stored
 *    encrypted) — its app stays "Internal", so no Google verification.
 *  - Centralized: fall back to inboxrow's own client (env GOOGLE_CLIENT_ID/
 *    SECRET) when the org hasn't brought its own.
 */
export function resolveOAuthClient(org: {
  googleClientId: string | null;
  googleClientSecret: string | null;
}): OAuthClientCreds {
  if (org.googleClientId && org.googleClientSecret) {
    return {
      clientId: decrypt(org.googleClientId),
      clientSecret: decrypt(org.googleClientSecret),
      source: "byo",
    };
  }
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (clientId && clientSecret) {
    return { clientId, clientSecret, source: "central" };
  }
  throw new NoGoogleClientError();
}

/** inboxrow's dedicated Gmail client for direct sending, if configured. */
export function centralGmailClient(): OAuthClientCreds | null {
  const clientId = process.env.GOOGLE_GMAIL_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_GMAIL_CLIENT_SECRET;
  return clientId && clientSecret
    ? { clientId, clientSecret, source: "central_gmail" }
    : null;
}

/**
 * The OAuth client for a DIRECT sending connection: the org's BYO client when
 * it has one (Internal to their Workspace, so exempt from verification), else
 * inboxrow's dedicated Gmail client. Never the main central client, which must
 * not ask for restricted Gmail scopes.
 */
export function resolveDirectClient(org: {
  googleClientId: string | null;
  googleClientSecret: string | null;
}): OAuthClientCreds {
  if (org.googleClientId && org.googleClientSecret) {
    return resolveOAuthClient(org);
  }
  const central = centralGmailClient();
  if (central) return central;
  throw new NoGoogleClientError(
    "Direct Gmail sending isn't set up: add your organization's own Google client in Settings, or set GOOGLE_GMAIL_CLIENT_ID/GOOGLE_GMAIL_CLIENT_SECRET.",
  );
}

/**
 * The client that issued an existing connection's tokens, so refreshes keep
 * working even if the org's BYO setting changed after the member connected.
 * Rows from before `clientSource` existed fall back to the org's current client.
 */
export function clientForSource(
  org: { googleClientId: string | null; googleClientSecret: string | null },
  source: string | null,
): OAuthClientCreds {
  if (source === "central_gmail") {
    const central = centralGmailClient();
    if (!central) throw new NoGoogleClientError("GOOGLE_GMAIL_CLIENT_ID/SECRET are not set.");
    return central;
  }
  if (source === "central") {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new NoGoogleClientError();
    return { clientId, clientSecret, source: "central" };
  }
  return resolveOAuthClient(org);
}

/** Load an org and resolve its sending OAuth client, or throw NoGoogleClientError. */
export async function getOrgOAuthClient(orgId: string): Promise<OAuthClientCreds> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { googleClientId: true, googleClientSecret: true },
  });
  if (!org) throw new Error("Organization not found");
  return resolveOAuthClient(org);
}

/** Redirect URI Google calls back after a sending-connection consent. Must be
 *  registered on every OAuth client used (central + each org's BYO client). */
export function connectRedirectUri(): string {
  const base = (
    process.env.BETTER_AUTH_URL ||
    trackingBaseUrl() ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  return `${base}/api/google/connect/callback`;
}

/** True when the org can connect Google at all (has BYO or a central client). */
export async function orgHasOAuthClient(orgId: string): Promise<boolean> {
  try {
    await getOrgOAuthClient(orgId);
    return true;
  } catch {
    return false;
  }
}
