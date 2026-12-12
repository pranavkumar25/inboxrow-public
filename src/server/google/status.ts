import { prisma } from "@/server/db";
import { directAvailability } from "@/server/google/connect";

export type GoogleStatus = {
  /** Which OAuth client the org uses for the Apps Script connection. */
  mode: "byo" | "central" | "none";
  /** Whether inboxrow's centralized client is configured in the environment. */
  centralAvailable: boolean;
  /** Whether the current member has linked a Google sending account. */
  memberConnected: boolean;
  memberEmail: string | null;
  /** How the member's campaigns send, when connected. */
  memberTransport: "APPS_SCRIPT" | "GMAIL_API" | null;
  /** Set when Google stopped accepting a DIRECT grant; needs a reconnect. */
  memberBrokenAt: Date | null;
  memberBrokenReason: string | null;
  memberLastSyncAt: Date | null;
  /** Whether members may connect Direct sending, and through which client. */
  direct: Awaited<ReturnType<typeof directAvailability>>;
  /** When an owner/admin confirmed their Workspace admin trusts inboxrow. */
  directTrustedAt: Date | null;
  /** inboxrow's Gmail client id, which Workspace admins mark as Trusted. */
  gmailClientId: string | null;
  /** Live direct campaigns this member owns (switching method would stall them). */
  memberDirectCampaigns: number;
  memberScriptCampaigns: number;
};

/** Google sending status for one member within their org. */
export async function getGoogleStatus(
  orgId: string,
  userId: string,
): Promise<GoogleStatus> {
  const [org, conn, direct, directCampaigns, scriptCampaigns] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { googleClientId: true, gmailDirectTrustedAt: true },
    }),
    prisma.googleSendingConnection.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId } },
      select: {
        googleEmail: true,
        transport: true,
        brokenAt: true,
        brokenReason: true,
        lastSyncAt: true,
      },
    }),
    directAvailability(orgId),
    prisma.campaign.count({
      where: { organizationId: orgId, createdById: userId, transport: "GMAIL_API", status: { in: ["ACTIVE", "PAUSED"] } },
    }),
    prisma.campaign.count({
      where: { organizationId: orgId, createdById: userId, transport: "APPS_SCRIPT", status: { in: ["ACTIVE", "PAUSED"] } },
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

  return {
    mode,
    centralAvailable,
    memberConnected: Boolean(conn),
    memberEmail: conn?.googleEmail ?? null,
    memberTransport: conn?.transport ?? null,
    memberBrokenAt: conn?.brokenAt ?? null,
    memberBrokenReason: conn?.brokenReason ?? null,
    memberLastSyncAt: conn?.lastSyncAt ?? null,
    direct,
    directTrustedAt: org?.gmailDirectTrustedAt ?? null,
    gmailClientId: process.env.GOOGLE_GMAIL_CLIENT_ID || null,
    memberDirectCampaigns: directCampaigns,
    memberScriptCampaigns: scriptCampaigns,
  };
}
