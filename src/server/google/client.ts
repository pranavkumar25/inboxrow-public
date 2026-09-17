import { google, type Auth } from "googleapis";
import { prisma } from "@/server/db";
import { encrypt, decrypt } from "@/server/crypto";
import { getOrgOAuthClient, connectRedirectUri } from "@/server/google/credentials";
import { notifyCampaignProblem } from "@/server/notifications";

/** Raised when the member who owns a campaign hasn't linked a Google account. */
export class GoogleNotConnectedError extends Error {
  constructor(
    message = "This member hasn't connected a Google account for sending yet.",
  ) {
    super(message);
    this.name = "GoogleNotConnectedError";
  }
}

/**
 * Build an OAuth2 client for one member's SENDING connection within an org.
 *
 * Credentials come from the org's OAuth client (BYO or centralized, see
 * credentials.ts); tokens come from that member's GoogleSendingConnection row
 * (stored AES-256-GCM encrypted). Rotated tokens are re-encrypted and written
 * back so we never re-prompt. Because the bound Apps Script runs as this member
 * and sends from their Gmail, every campaign provisioned with this client sends
 * on that member's own daily quota.
 */
export async function getSendingClient(
  orgId: string,
  userId: string,
): Promise<Auth.OAuth2Client> {
  const { clientId, clientSecret } = await getOrgOAuthClient(orgId);

  const conn = await prisma.googleSendingConnection.findUnique({
    where: { organizationId_userId: { organizationId: orgId, userId } },
  });
  if (!conn?.refreshToken && !conn?.accessToken) {
    throw new GoogleNotConnectedError();
  }

  const oauth2 = new google.auth.OAuth2(
    clientId,
    clientSecret,
    connectRedirectUri(),
  );
  oauth2.setCredentials({
    access_token: conn.accessToken ? decrypt(conn.accessToken) : undefined,
    refresh_token: conn.refreshToken ? decrypt(conn.refreshToken) : undefined,
    expiry_date: conn.expiresAt ? conn.expiresAt.getTime() : undefined,
  });

  const persistTokens = (tokens: Auth.Credentials) =>
    prisma.googleSendingConnection.update({
      where: { id: conn.id },
      data: {
        ...(tokens.access_token
          ? { accessToken: encrypt(tokens.access_token) }
          : {}),
        ...(tokens.refresh_token
          ? { refreshToken: encrypt(tokens.refresh_token) }
          : {}),
        ...(tokens.expiry_date
          ? { expiresAt: new Date(tokens.expiry_date) }
          : {}),
      },
    });

  // Best-effort backup for any refresh the library does mid-call. It's fire-and-
  // forget by nature (an event handler), so guard it — an un-awaited throw here
  // would surface as an unhandled rejection on serverless.
  oauth2.on("tokens", (tokens) => {
    void persistTokens(tokens).catch(() => {});
  });

  // Proactively refresh + AWAIT the write when the access token is missing or
  // about to expire. On serverless (Vercel) the function can freeze/return
  // before the fire-and-forget `tokens` handler's write lands, permanently
  // losing a rotated refresh token and forcing re-consent — so do it inline.
  const expiresAtMs = conn.expiresAt?.getTime() ?? 0;
  const needsRefresh = !conn.accessToken || expiresAtMs < Date.now() + 60_000;
  if (needsRefresh && conn.refreshToken) {
    try {
      const { credentials } = await oauth2.refreshAccessToken();
      oauth2.setCredentials(credentials);
      await persistTokens(credentials);
    } catch {
      // Fall through with the stored credentials; the caller's first Google API
      // call will surface a hard auth error if the refresh token is truly dead.
    }
  }

  return oauth2;
}

/**
 * Resolve the sending client for a campaign from its owning member
 * (campaign.createdById). Throws if the campaign has no assigned sender or that
 * member hasn't connected Google.
 */
export async function getSendingClientForCampaign(
  campaignId: string,
): Promise<Auth.OAuth2Client> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { organizationId: true, createdById: true },
  });
  if (!campaign) throw new Error("Campaign not found");
  if (!campaign.createdById) {
    throw new GoogleNotConnectedError(
      "This campaign has no assigned sender. Assign a member (with a connected Google account) before provisioning.",
    );
  }
  try {
    return await getSendingClient(campaign.organizationId, campaign.createdById);
  } catch (err) {
    // A dead or revoked Google grant stops this campaign until someone
    // re-links the account, and nothing else surfaces that. Notify, then
    // rethrow so the caller's own error handling is unchanged.
    if (err instanceof GoogleNotConnectedError) {
      void notifyCampaignProblem(campaignId, "CONNECTION_BROKEN", err.message);
    }
    throw err;
  }
}

export const driveClient = (auth: Auth.OAuth2Client) =>
  google.drive({ version: "v3", auth });

export const sheetsClient = (auth: Auth.OAuth2Client) =>
  google.sheets({ version: "v4", auth });

export const scriptClient = (auth: Auth.OAuth2Client) =>
  google.script({ version: "v1", auth });
