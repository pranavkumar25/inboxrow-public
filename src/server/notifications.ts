/**
 * Campaign notification email — "your campaign launched", "it finished",
 * "it's stuck and here's why".
 *
 * Three rules shape everything here:
 *
 *  1. NEVER THROW. Every entry point is fire-and-forget and swallows its own
 *     errors. These are called from provisioning, the ingest webhook and the
 *     send loop; a notification failure must never fail a send or roll back a
 *     campaign. Callers use `void notifyX(...)`.
 *
 *  2. DEDUPE HARD. Problem signals arrive PER CONTACT from /api/ingest, so a
 *     campaign whose sender hit a quota wall would fire one email per contact.
 *     Every send is gated on the CampaignNotification ledger: one-shot kinds
 *     fire once for the campaign's lifetime, recurring kinds respect a cooldown.
 *
 *  3. RESPECT PREFERENCES. Recipients are the campaign's owner (whose Gmail
 *     actually sends it) plus the org's owners/admins, each filtered by their
 *     own Settings > Notifications toggle.
 */
import { prisma } from "@/server/db";
import { sendCampaignNotification } from "@/server/email";
import { campaignNotificationEmail } from "@/server/emailTemplates";

/** Every notification we can send. Stored as a string in the ledger. */
export type NotificationKind =
  | "LAUNCHED"
  | "COMPLETED"
  | "PROVISION_FAILED"
  | "NEEDS_AUTHORIZATION"
  | "SENDS_FAILING"
  | "BOUNCES_HIGH"
  | "QUOTA_REACHED"
  | "CONNECTION_BROKEN";

/** Which preference column gates each kind. */
const PREFERENCE: Record<NotificationKind, keyof NotificationPreferences> = {
  LAUNCHED: "notifyCampaignLaunched",
  COMPLETED: "notifyCampaignCompleted",
  PROVISION_FAILED: "notifyCampaignProblems",
  NEEDS_AUTHORIZATION: "notifyCampaignProblems",
  SENDS_FAILING: "notifyCampaignProblems",
  BOUNCES_HIGH: "notifyCampaignProblems",
  QUOTA_REACHED: "notifyCampaignProblems",
  CONNECTION_BROKEN: "notifyCampaignProblems",
};

export type NotificationPreferences = {
  notifyCampaignLaunched: boolean;
  notifyCampaignCompleted: boolean;
  notifyCampaignProblems: boolean;
};

/**
 * How long before the same kind may be sent again for the same campaign.
 * `null` means once per campaign, ever — a campaign only launches once, and a
 * second "completed" email is pure noise.
 *
 * The recurring ones are deliberately long. A stalled campaign stays stalled
 * until someone acts, and re-reporting it hourly trains people to ignore it.
 */
const COOLDOWN_MS: Record<NotificationKind, number | null> = {
  LAUNCHED: null,
  COMPLETED: null,
  PROVISION_FAILED: 6 * 60 * 60 * 1000,
  NEEDS_AUTHORIZATION: 24 * 60 * 60 * 1000,
  SENDS_FAILING: 6 * 60 * 60 * 1000,
  BOUNCES_HIGH: 24 * 60 * 60 * 1000,
  QUOTA_REACHED: 20 * 60 * 60 * 1000, // under a day, so a daily stall reports daily
  CONNECTION_BROKEN: 24 * 60 * 60 * 1000,
};

/**
 * Claim the right to send. Returns false when this kind is still within its
 * cooldown (or already fired, for one-shot kinds).
 *
 * The claim is written BEFORE the email goes out, and concurrent callers are
 * resolved by the unique constraint on (campaignId, kind) — two ingest requests
 * racing on the same failure produce one email, not two.
 */
async function claim(
  campaignId: string,
  kind: NotificationKind,
): Promise<boolean> {
  const cooldown = COOLDOWN_MS[kind];
  const now = new Date();

  try {
    await prisma.campaignNotification.create({
      data: { campaignId, kind, sentAt: now },
    });
    return true;
  } catch {
    // Row exists — either a one-shot already fired, or we're mid-cooldown.
    if (cooldown === null) return false;
    const cutoff = new Date(now.getTime() - cooldown);
    const refreshed = await prisma.campaignNotification.updateMany({
      where: { campaignId, kind, sentAt: { lt: cutoff } },
      data: { sentAt: now },
    });
    return refreshed.count > 0;
  }
}

type Recipient = { email: string; name: string | null };

/**
 * The campaign's owner plus the org's owners and admins, deduped by user id and
 * filtered by the preference that governs `kind`. A member who is neither the
 * owner nor an admin isn't notified about a campaign they had no part in.
 */
async function recipientsFor(
  campaignId: string,
  kind: NotificationKind,
): Promise<{ recipients: Recipient[]; campaignName: string } | null> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: {
      name: true,
      organizationId: true,
      createdById: true,
      organization: { select: { name: true } },
    },
  });
  if (!campaign) return null;

  const members = await prisma.member.findMany({
    where: {
      organizationId: campaign.organizationId,
      OR: [
        { role: { in: ["owner", "admin"] } },
        ...(campaign.createdById ? [{ userId: campaign.createdById }] : []),
      ],
    },
    select: {
      userId: true,
      user: {
        select: {
          email: true,
          name: true,
          notifyCampaignLaunched: true,
          notifyCampaignCompleted: true,
          notifyCampaignProblems: true,
        },
      },
    },
  });

  const pref = PREFERENCE[kind];
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  for (const m of members) {
    if (!m.user?.email || seen.has(m.userId)) continue;
    if (!m.user[pref]) continue;
    seen.add(m.userId);
    recipients.push({ email: m.user.email, name: m.user.name });
  }
  return { recipients, campaignName: campaign.name };
}

export type NotifyInput = {
  campaignId: string;
  kind: NotificationKind;
  /** One line of specifics, e.g. "42 of 120 sends failed." */
  detail?: string;
};

/**
 * Send one campaign notification. Safe to call from anywhere, any number of
 * times — the ledger collapses duplicates and every failure is swallowed.
 */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    const resolved = await recipientsFor(input.campaignId, input.kind);
    if (!resolved || resolved.recipients.length === 0) return;

    // Claim only once we know someone wants it, so an all-opted-out campaign
    // doesn't burn its one-shot claim and silence a later, wanted notification.
    if (!(await claim(input.campaignId, input.kind))) return;

    const base = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
    const campaignUrl = base ? `${base}/campaigns/${input.campaignId}` : "";

    await Promise.all(
      resolved.recipients.map((r) =>
        sendCampaignNotification(
          r.email,
          campaignNotificationEmail({
            kind: input.kind,
            recipientName: r.name ?? "",
            campaignName: resolved.campaignName,
            campaignUrl,
            detail: input.detail ?? "",
          }),
        ),
      ),
    );
  } catch (err) {
    console.error(
      `[notifications] ${input.kind} for campaign ${input.campaignId} failed:`,
      err instanceof Error ? err.message : err,
    );
  }
}

/** Convenience wrappers — these read better at the call sites. */
export const notifyCampaignLaunched = (campaignId: string) =>
  notify({ campaignId, kind: "LAUNCHED" });

export const notifyCampaignCompleted = (campaignId: string) =>
  notify({ campaignId, kind: "COMPLETED" });

export const notifyCampaignProblem = (
  campaignId: string,
  kind: NotificationKind,
  detail?: string,
) => notify({ campaignId, kind, detail });
