import { prisma } from "@/server/db";
import { decrypt } from "@/server/crypto";
import { trackingBaseUrl } from "@/server/config";

/**
 * Scopes the SENDING connection requests (sensitive tier). These let inboxrow
 * provision, per campaign, a Sheet + bound Apps Script in the connecting
 * member's own Drive. Gmail send/read are NOT here — the bound Apps Script
 * authorizes those separately under the sender's account, which is what keeps
 * every send on that member's own Gmail quota.
 *
 *   openid/email/profile  identify the connected Google account
 *   drive.file            create the campaign spreadsheet (per-file, least priv.)
 *   spreadsheets          write contacts + config, read status back
 *   script.projects       create/update the bound Apps Script
 *   script.deployments    deploy it as a web app for the in-app authorize popup
 */
export const SENDING_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/script.projects",
  "https://www.googleapis.com/auth/script.deployments",
];

export type OAuthClientCreds = {
  clientId: string;
  clientSecret: string;
  /** "byo" when the org supplied its own client, "central" for inboxrow's. */
  source: "byo" | "central";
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
