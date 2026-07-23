import { prisma } from "@/server/db";

export type GoogleStatus = {
  /** Which OAuth client the org uses for the sending connection. */
  mode: "byo" | "central" | "none";
  /** Whether inboxrow's centralized client is configured in the environment. */
  centralAvailable: boolean;
  /** Whether the current member has linked a Google sending account. */
  memberConnected: boolean;
  memberEmail: string | null;
};

/** Google sending status for one member within their org. */
export async function getGoogleStatus(
  orgId: string,
  userId: string,
): Promise<GoogleStatus> {
  const [org, conn] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { googleClientId: true },
    }),
    prisma.googleSendingConnection.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId } },
      select: { googleEmail: true },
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
  };
}
