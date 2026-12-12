import { google, type Auth, type gmail_v1 } from "googleapis";
import type { GoogleSendingConnection } from "@prisma/client";
import { prisma } from "@/server/db";
import { encrypt, decrypt } from "@/server/crypto";
import { clientForSource, connectRedirectUri } from "@/server/google/credentials";
import { classifyGmailError, GmailAuthError } from "@/server/gmail/errors";

/**
 * Gmail API client for one DIRECT (GMAIL_API) sending connection.
 *
 * Uses the OAuth client that originally issued the tokens (connection
 * .clientSource), refreshes the access token up front and AWAITS the encrypted
 * write-back (on serverless a fire-and-forget write can be lost, and with it a
 * rotated refresh token). A refresh Google rejects outright throws
 * GmailAuthError so the dispatcher can pause the mailbox.
 */
export async function getDirectGmail(
  conn: GoogleSendingConnection,
): Promise<{ gmail: gmail_v1.Gmail; auth: Auth.OAuth2Client }> {
  if (!conn.refreshToken) {
    throw new GmailAuthError("No refresh token stored for this mailbox. Reconnect it in Settings.");
  }
  const org = await prisma.organization.findUnique({
    where: { id: conn.organizationId },
    select: { googleClientId: true, googleClientSecret: true },
  });
  if (!org) throw new Error("Organization not found");
  const { clientId, clientSecret } = clientForSource(org, conn.clientSource);

  const auth = new google.auth.OAuth2(clientId, clientSecret, connectRedirectUri());
  auth.setCredentials({
    access_token: conn.accessToken ? decrypt(conn.accessToken) : undefined,
    refresh_token: decrypt(conn.refreshToken),
    expiry_date: conn.expiresAt ? conn.expiresAt.getTime() : undefined,
  });

  const persist = (tokens: Auth.Credentials) =>
    prisma.googleSendingConnection.update({
      where: { id: conn.id },
      data: {
        ...(tokens.access_token ? { accessToken: encrypt(tokens.access_token) } : {}),
        ...(tokens.refresh_token ? { refreshToken: encrypt(tokens.refresh_token) } : {}),
        ...(tokens.expiry_date ? { expiresAt: new Date(tokens.expiry_date) } : {}),
      },
    });
  auth.on("tokens", (tokens) => {
    void persist(tokens).catch(() => {});
  });

  const expiresAtMs = conn.expiresAt?.getTime() ?? 0;
  if (!conn.accessToken || expiresAtMs < Date.now() + 120_000) {
    try {
      const { credentials } = await auth.refreshAccessToken();
      auth.setCredentials(credentials);
      await persist(credentials);
    } catch (err) {
      const c = classifyGmailError(err);
      if (c.kind === "auth") throw new GmailAuthError(c.message);
      throw err;
    }
  }

  return { gmail: google.gmail({ version: "v1", auth }), auth };
}

/** Best-effort revoke of a stored grant at Google (used on disconnect). */
export async function revokeConnectionGrant(conn: GoogleSendingConnection): Promise<void> {
  const token = conn.refreshToken
    ? decrypt(conn.refreshToken)
    : conn.accessToken
      ? decrypt(conn.accessToken)
      : null;
  if (!token) return;
  try {
    const org = await prisma.organization.findUnique({
      where: { id: conn.organizationId },
      select: { googleClientId: true, googleClientSecret: true },
    });
    if (!org) return;
    const { clientId, clientSecret } = clientForSource(org, conn.clientSource);
    const auth = new google.auth.OAuth2(clientId, clientSecret);
    await auth.revokeToken(token);
  } catch {
    // Already revoked, or Google unreachable: deleting our copy still stops us.
  }
}
