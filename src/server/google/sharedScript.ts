import { createHash } from "crypto";
import { prisma } from "@/server/db";
import { randomSecret, sign, verifySignature } from "@/server/crypto";

/**
 * The SHARED Apps Script (SHARED_SCRIPT transport, enterprise option).
 *
 * One standalone script owned by inboxrow (apps-script/shared/), deployed as a
 * web app that runs as the user opening it. Each sender authorizes it once;
 * their time-driven triggers then run under their own Google grant, on
 * Google's servers. inboxrow never holds a Gmail token for them and nothing is
 * created in their Drive.
 *
 * Identity: the sender opens the web app from Settings with a single-use link.
 * The script posts that link token plus the Gmail address it's running as to
 * /api/shared-script/register, which binds the address to the inboxrow member
 * and returns a per-sender secret. The script keeps the secret in that user's
 * UserProperties and sends it on every later call. Only its hash is stored.
 */

const LINK_TTL_MS = 15 * 60 * 1000;

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** The deployed shared script's /exec URL, if this deployment offers it. */
export function sharedScriptUrl(): string | null {
  return process.env.SHARED_SCRIPT_WEBAPP_URL || null;
}

/** Mint a single-use link for this member and return the web-app URL to open. */
export async function createSharedLink(orgId: string, userId: string): Promise<string> {
  const base = sharedScriptUrl();
  if (!base) throw new Error("SHARED_SCRIPT_WEBAPP_URL is not configured");
  const nonce = randomSecret();
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);
  await prisma.senderLinkToken.create({
    data: { id: nonce, organizationId: orgId, userId, expiresAt },
  });
  const body = Buffer.from(JSON.stringify({ n: nonce, e: expiresAt.getTime() })).toString("base64url");
  const token = `${body}.${sign(`shared-link:${body}`)}`;
  const url = new URL(base);
  url.searchParams.set("t", token);
  return url.toString();
}

export class SharedLinkError extends Error {}

/**
 * Consume a link token and bind `email` to the member who minted it. Returns
 * the per-sender secret for the script to keep. Single-use: a replayed or
 * expired link is refused, so a leaked URL can't attach someone else's mailbox.
 */
export async function registerSharedSender(token: string, email: string): Promise<string> {
  const [body, mac] = String(token).split(".");
  if (!body || !mac || !verifySignature(`shared-link:${body}`, mac)) {
    throw new SharedLinkError("invalid link");
  }
  let nonce: string;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    nonce = String(parsed.n);
    if (!(Number(parsed.e) > Date.now())) throw new Error("expired");
  } catch {
    throw new SharedLinkError("expired or malformed link");
  }
  const address = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new SharedLinkError("no Gmail address");

  const now = new Date();
  const used = await prisma.senderLinkToken.updateMany({
    where: { id: nonce, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (used.count !== 1) throw new SharedLinkError("link already used or expired");
  const link = await prisma.senderLinkToken.findUnique({ where: { id: nonce } });
  if (!link) throw new SharedLinkError("link not found");

  const member = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId: link.organizationId, userId: link.userId } },
    select: { id: true },
  });
  if (!member) throw new SharedLinkError("no longer a member of this organization");

  const secret = randomSecret();
  const fields = {
    googleEmail: address,
    googleSub: `shared:${address}`,
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    scope: "shared-script",
    transport: "SHARED_SCRIPT" as const,
    clientSource: "shared_script",
    sharedSecretHash: hashSecret(secret),
    brokenAt: null,
    brokenReason: null,
    gmailHistoryId: null,
    lastSyncAt: now,
    dispatchLockedUntil: null,
  };
  await prisma.googleSendingConnection.upsert({
    where: { organizationId_userId: { organizationId: link.organizationId, userId: link.userId } },
    create: { organizationId: link.organizationId, userId: link.userId, ...fields },
    update: fields,
  });
  return secret;
}

/** Resolve the sender behind a shared-script call, or null (revoked / unknown). */
export async function senderFromSecret(secret: string | null) {
  if (!secret) return null;
  const conn = await prisma.googleSendingConnection.findUnique({
    where: { sharedSecretHash: hashSecret(secret) },
  });
  return conn && conn.transport === "SHARED_SCRIPT" ? conn : null;
}
