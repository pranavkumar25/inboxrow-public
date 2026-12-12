import type { SendingTransport } from "@prisma/client";
import { prisma } from "@/server/db";
import { getSendingPolicy, type SendingPolicy } from "@/server/sendingMethods";

export type GoogleStatus = {
  /** Which OAuth client the org uses for the Apps Script connection. */
  mode: "byo" | "central" | "none";
  /** Whether inboxrow's centralized client is configured in the environment. */
  centralAvailable: boolean;
  /** Whether the current member has linked a Google sending account. */
  memberConnected: boolean;
  memberEmail: string | null;
  /** How the member's campaigns send, when connected. */
  memberTransport: SendingTransport | null;
  /** Which OAuth client issued the member's tokens ("byo", "central_gmail", …). */
  memberClientSource: string | null;
  /** Set when Google stopped accepting a DIRECT grant; needs a reconnect. */
  memberBrokenAt: Date | null;
  memberBrokenReason: string | null;
  /** Direct: last reply sync. Shared script: last time the script checked in. */
  memberLastSyncAt: Date | null;
  /** Which methods this member may use, and the recommended one. */
  policy: SendingPolicy;
  /** When an owner/admin confirmed their Workspace admin trusts inboxrow. */
  directTrustedAt: Date | null;
  /** inboxrow's Gmail client id, which Workspace admins mark as Trusted. */
  gmailClientId: string | null;
  /** The shared script's OAuth client id, for managed orgs' admins to trust. */
  sharedScriptClientId: string | null;
  /** Live campaigns this member owns, per transport (switching stalls the others). */
  memberCampaigns: Record<SendingTransport, number>;
};

/** Google sending status for one member within their org. */
export async function getGoogleStatus(
  orgId: string,
  userId: string,
  userEmail?: string | null,
): Promise<GoogleStatus> {
  const [org, conn, policy, live] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { googleClientId: true, gmailDirectTrustedAt: true },
    }),
    prisma.googleSendingConnection.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId } },
      select: {
        googleEmail: true,
        transport: true,
        clientSource: true,
        brokenAt: true,
        brokenReason: true,
        lastSyncAt: true,
      },
    }),
    getSendingPolicy(orgId, userEmail),
    prisma.campaign.groupBy({
      by: ["transport"],
      where: { organizationId: orgId, createdById: userId, status: { in: ["ACTIVE", "PAUSED"] } },
      _count: { _all: true },
    }),
  ]);

  const centralAvailable = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );
  const mode: GoogleStatus["mode"] = org?.googleClientId
    ? "byo"
    : centralAvailable
      ? "central"
      : "none";

  const memberCampaigns: Record<SendingTransport, number> = {
    APPS_SCRIPT: 0,
    GMAIL_API: 0,
    SHARED_SCRIPT: 0,
  };
  for (const row of live) memberCampaigns[row.transport] = row._count._all;

  return {
    mode,
    centralAvailable,
    memberConnected: Boolean(conn),
    memberEmail: conn?.googleEmail ?? null,
    memberTransport: conn?.transport ?? null,
    memberClientSource: conn?.clientSource ?? null,
    memberBrokenAt: conn?.brokenAt ?? null,
    memberBrokenReason: conn?.brokenReason ?? null,
    memberLastSyncAt: conn?.lastSyncAt ?? null,
    policy,
    directTrustedAt: org?.gmailDirectTrustedAt ?? null,
    gmailClientId: process.env.GOOGLE_GMAIL_CLIENT_ID || null,
    sharedScriptClientId: process.env.SHARED_SCRIPT_CLIENT_ID || null,
    memberCampaigns,
  };
}
