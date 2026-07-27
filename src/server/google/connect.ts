import { google } from "googleapis";
import { prisma } from "@/server/db";
import { encrypt, sign } from "@/server/crypto";
import {
  getOrgOAuthClient,
  connectRedirectUri,
  SENDING_SCOPES,
} from "@/server/google/credentials";

/**
 * The Google SENDING connection flow — a custom OAuth grant separate from
 * BetterAuth login. It uses the org's OAuth client (BYO or centralized) and asks
 * for the sensitive Sheets/Drive/Apps Script scopes, then stores the member's
 * tokens (encrypted) in GoogleSendingConnection. Login and this are decoupled so
 * a plain email/password user can still connect Google for sending.
 */

/** Short-lived cookie binding the OAuth connect flow to the initiating browser. */
export const CONNECT_NONCE_COOKIE = "g_connect_nonce";

type StatePayload = { orgId: string; userId: string; nonce: string };

/** Tamper-proof `state`: base64url(JSON) + "." + HMAC, tying the callback to
 *  the org + member that started it, plus a per-flow nonce that must match a
 *  cookie set in the initiating browser (defeats account-linking CSRF). */
function encodeState(payload: StatePayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function decodeState(state: string | null): StatePayload | null {
  if (!state) return null;
  const [body, mac] = state.split(".");
  if (!body || !mac || sign(body) !== mac) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (
      typeof parsed?.orgId === "string" &&
      typeof parsed?.userId === "string" &&
      typeof parsed?.nonce === "string"
    ) {
      return { orgId: parsed.orgId, userId: parsed.userId, nonce: parsed.nonce };
    }
  } catch {
    // fall through
  }
  return null;
}

/** Build the Google consent URL to link a member's sending account. `nonce` is
 *  echoed in the signed state and must equal the cookie the caller also sets. */
export async function buildConnectUrl(
  orgId: string,
  userId: string,
  nonce: string,
): Promise<string> {
  const { clientId, clientSecret } = await getOrgOAuthClient(orgId);
  const oauth2 = new google.auth.OAuth2(
    clientId,
    clientSecret,
    connectRedirectUri(),
  );
  return oauth2.generateAuthUrl({
    access_type: "offline", // request a refresh token
    prompt: "consent", // force refresh_token issuance on re-consent
    include_granted_scopes: true,
    scope: SENDING_SCOPES,
    state: encodeState({ orgId, userId, nonce }),
  });
}

export type ConnectResult = { orgId: string; googleEmail: string };

/**
 * Exchange the callback code for tokens and persist the member's connection.
 *
 * `expected` binds the callback to the browser + session that started the flow:
 *   - cookieNonce must equal the nonce carried in the (server-signed) state, and
 *   - sessionUserId must equal the userId in the state.
 * Without this a signed consent URL for the ATTACKER's {orgId,userId} could be
 * sent to a victim, whose Google tokens would then be stored under the
 * attacker's connection — a Gmail-takeover account-linking CSRF.
 */
export async function handleConnectCallback(
  code: string,
  state: string | null,
  expected: { cookieNonce: string | null; sessionUserId: string | null },
): Promise<ConnectResult> {
  const decoded = decodeState(state);
  if (!decoded) throw new Error("Invalid or tampered OAuth state");
  const { orgId, userId, nonce } = decoded;

  if (!expected.cookieNonce || expected.cookieNonce !== nonce) {
    throw new Error("OAuth state nonce did not match the initiating browser");
  }
  if (!expected.sessionUserId || expected.sessionUserId !== userId) {
    throw new Error("OAuth callback session does not match the initiating user");
  }

  const { clientId, clientSecret } = await getOrgOAuthClient(orgId);
  const oauth2 = new google.auth.OAuth2(
    clientId,
    clientSecret,
    connectRedirectUri(),
  );
  const { tokens } = await oauth2.getToken(code);
  oauth2.setCredentials(tokens);

  // Identify the connected Google account.
  const { data: profile } = await google
    .oauth2({ version: "v2", auth: oauth2 })
    .userinfo.get();
  const googleEmail = profile.email ?? "";
  const googleSub = profile.id ?? "";

  const encAccess = tokens.access_token ? encrypt(tokens.access_token) : null;
  const encRefresh = tokens.refresh_token ? encrypt(tokens.refresh_token) : null;
  const expiresAt = tokens.expiry_date ? new Date(tokens.expiry_date) : null;
  const scope = tokens.scope ?? SENDING_SCOPES.join(" ");

  await prisma.googleSendingConnection.upsert({
    where: { organizationId_userId: { organizationId: orgId, userId } },
    create: {
      organizationId: orgId,
      userId,
      googleEmail,
      googleSub,
      accessToken: encAccess,
      // Google only returns a refresh_token on first consent; prompt=consent
      // above forces it, so create always has one.
      refreshToken: encRefresh,
      expiresAt,
      scope,
    },
    update: {
      googleEmail,
      googleSub,
      accessToken: encAccess,
      // Keep the existing refresh token if Google didn't send a new one.
      ...(encRefresh ? { refreshToken: encRefresh } : {}),
      expiresAt,
      scope,
    },
  });

  return { orgId, googleEmail };
}
