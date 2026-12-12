import { google } from "googleapis";
import { prisma } from "@/server/db";
import { encrypt, sign } from "@/server/crypto";
import {
  resolveOAuthClient,
  resolveDirectClient,
  connectRedirectUri,
  SENDING_SCOPES,
  DIRECT_SCOPES,
  DIRECT_REQUIRED_SCOPES,
  type OAuthClientCreds,
} from "@/server/google/credentials";
import { isConsumerGmail } from "@/server/sendState";

/**
 * The Google SENDING connection flow — a custom OAuth grant separate from
 * BetterAuth login. It uses the org's OAuth client (BYO or centralized) and asks
 * for the sensitive Sheets/Drive/Apps Script scopes, then stores the member's
 * tokens (encrypted) in GoogleSendingConnection. Login and this are decoupled so
 * a plain email/password user can still connect Google for sending.
 */

/** Short-lived cookie binding the OAuth connect flow to the initiating browser. */
export const CONNECT_NONCE_COOKIE = "g_connect_nonce";

/**
 * Which sending method the member is connecting:
 *   script  provisioning scopes for the per-sender Apps Script (APPS_SCRIPT)
 *   direct  gmail.send + gmail.metadata for server-side sending (GMAIL_API)
 */
export type ConnectMode = "script" | "direct";

type StatePayload = { orgId: string; userId: string; nonce: string; mode: ConnectMode };

/** A connect failure the Settings page explains with its own message. */
export class ConnectError extends Error {
  constructor(
    public code: "missing_scopes" | "personal_gmail" | "no_refresh_token",
    message: string,
  ) {
    super(message);
    this.name = "ConnectError";
  }
}

/** The OAuth client used for a given connect mode in this org. */
async function clientForMode(orgId: string, mode: ConnectMode): Promise<OAuthClientCreds> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { googleClientId: true, googleClientSecret: true },
  });
  if (!org) throw new Error("Organization not found");
  return mode === "direct" ? resolveDirectClient(org) : resolveOAuthClient(org);
}

/**
 * Whether members of this org may start a DIRECT connection:
 *   - BYO orgs: always (their own Internal client is exempt from verification),
 *   - centralized: only once inboxrow's Gmail client is configured AND an
 *     owner/admin has confirmed their Workspace admin trusts it. Keeping
 *     untrusted domains away from the consent screen protects the client's
 *     100-user cap for everyone else.
 */
export async function directAvailability(orgId: string): Promise<{
  allowed: boolean;
  via: "byo" | "central_gmail" | null;
  reason: "ok" | "not_configured" | "not_trusted";
}> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { googleClientId: true, gmailDirectTrustedAt: true },
  });
  if (org?.googleClientId) return { allowed: true, via: "byo", reason: "ok" };
  const configured = Boolean(
    process.env.GOOGLE_GMAIL_CLIENT_ID && process.env.GOOGLE_GMAIL_CLIENT_SECRET,
  );
  if (!configured) return { allowed: false, via: null, reason: "not_configured" };
  if (!org?.gmailDirectTrustedAt) return { allowed: false, via: "central_gmail", reason: "not_trusted" };
  return { allowed: true, via: "central_gmail", reason: "ok" };
}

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
      return {
        orgId: parsed.orgId,
        userId: parsed.userId,
        nonce: parsed.nonce,
        mode: parsed.mode === "direct" ? "direct" : "script",
      };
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
  mode: ConnectMode = "script",
): Promise<string> {
  const { clientId, clientSecret } = await clientForMode(orgId, mode);
  const oauth2 = new google.auth.OAuth2(
    clientId,
    clientSecret,
    connectRedirectUri(),
  );
  return oauth2.generateAuthUrl({
    access_type: "offline", // request a refresh token
    // Force refresh_token issuance on re-consent; for direct, also let the
    // member pick which Google account (often not the browser's default).
    prompt: mode === "direct" ? "consent select_account" : "consent",
    // Direct asks for exactly its two Gmail scopes, so the granted-scope check
    // below sees only what this consent granted.
    include_granted_scopes: mode !== "direct",
    scope: mode === "direct" ? DIRECT_SCOPES : SENDING_SCOPES,
    state: encodeState({ orgId, userId, nonce, mode }),
  });
}

export type ConnectResult = { orgId: string; googleEmail: string; mode: ConnectMode };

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
  const { orgId, userId, nonce, mode } = decoded;

  if (!expected.cookieNonce || expected.cookieNonce !== nonce) {
    throw new Error("OAuth state nonce did not match the initiating browser");
  }
  if (!expected.sessionUserId || expected.sessionUserId !== userId) {
    throw new Error("OAuth callback session does not match the initiating user");
  }

  const client = await clientForMode(orgId, mode);
  const oauth2 = new google.auth.OAuth2(
    client.clientId,
    client.clientSecret,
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
  const scope = tokens.scope ?? (mode === "direct" ? DIRECT_SCOPES : SENDING_SCOPES).join(" ");
  const transport = mode === "direct" ? "GMAIL_API" : "APPS_SCRIPT";

  const existing = await prisma.googleSendingConnection.findUnique({
    where: { organizationId_userId: { organizationId: orgId, userId } },
    select: { clientSource: true, transport: true },
  });

  let gmailHistoryId: string | null = null;
  if (mode === "direct") {
    // Revoking drops the member's whole grant for this client, so skip it when
    // their current, working connection uses the same client.
    const sameClientInUse =
      existing?.transport === "GMAIL_API" && existing.clientSource === client.source;
    const reject = async (err: ConnectError) => {
      // Don't keep a grant we won't use.
      if (!sameClientInUse) {
        await oauth2.revokeToken(tokens.refresh_token ?? tokens.access_token ?? "").catch(() => {});
      }
      throw err;
    };
    // Granular consent lets people untick boxes; sending needs both.
    const granted = new Set(scope.split(/\s+/));
    if (!DIRECT_REQUIRED_SCOPES.every((s) => granted.has(s))) {
      await reject(
        new ConnectError(
          "missing_scopes",
          "Both Gmail permissions are needed: sending, and reading message headers to detect replies and bounces.",
        ),
      );
    }
    // Direct sending is for Google Workspace. Personal accounts can't be
    // admin-trusted, so they use the Apps Script method instead.
    if (isConsumerGmail(googleEmail)) {
      await reject(
        new ConnectError(
          "personal_gmail",
          "Direct sending works with Google Workspace accounts. Use the Apps Script method for a personal @gmail.com account.",
        ),
      );
    }
    // Start the reply-detection cursor now, so nothing sent from here on is missed.
    try {
      const { data } = await google.gmail({ version: "v1", auth: oauth2 }).users.getProfile({ userId: "me" });
      gmailHistoryId = data.historyId ? String(data.historyId) : null;
    } catch {
      // The dispatcher baselines it on its first run instead.
    }
  }

  // A refresh token is tied to the client that issued it. Keeping an old one
  // after switching method (or client) would break every later refresh.
  // (Rows from before clientSource existed were all issued by the org's
  // current script-mode client, so null counts as unchanged for script mode.)
  const switched =
    !existing ||
    existing.transport !== transport ||
    (existing.clientSource ?? (transport === "APPS_SCRIPT" ? client.source : null)) !== client.source;
  if (!encRefresh && switched) {
    throw new ConnectError(
      "no_refresh_token",
      "Google didn't return a long-lived token. Remove inboxrow at myaccount.google.com/permissions and connect again.",
    );
  }

  const health = {
    transport,
    clientSource: client.source,
    brokenAt: null,
    brokenReason: null,
    gmailHistoryId,
    lastSyncAt: null,
    dispatchLockedUntil: null,
  } as const;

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
      ...health,
    },
    update: {
      googleEmail,
      googleSub,
      accessToken: encAccess,
      // Keep the existing refresh token if Google didn't send a new one (only
      // possible when the method and client are unchanged, checked above).
      ...(encRefresh ? { refreshToken: encRefresh } : {}),
      expiresAt,
      scope,
      ...health,
    },
  });

  return { orgId, googleEmail, mode };
}
