import { prisma } from "@/server/db";

export type UsageStats = {
  emailsSent: number;
  subscribers: number;
  campaigns: number;
};

/** Real, DB-backed usage for the org — no fabricated plan or limits. */
export async function getUsageStats(organizationId: string): Promise<UsageStats> {
  const [emailsSent, subscribers, campaigns] = await Promise.all([
    prisma.event.count({ where: { type: "SENT", campaign: { organizationId } } }),
    prisma.subscriber.count({ where: { organizationId } }),
    prisma.campaign.count({ where: { organizationId } }),
  ]);
  return { emailsSent, subscribers, campaigns };
}

export type AccountInfo = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  createdAt: Date;
  /** Whether a Google account is linked (the app's sending model). */
  googleConnected: boolean;
};

/** The signed-in user's real record, including whether Google is linked. */
export async function getAccountInfo(userId: string): Promise<AccountInfo | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      createdAt: true,
      accounts: { where: { providerId: "google" }, select: { id: true }, take: 1 },
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    createdAt: user.createdAt,
    googleConnected: user.accounts.length > 0,
  };
}
