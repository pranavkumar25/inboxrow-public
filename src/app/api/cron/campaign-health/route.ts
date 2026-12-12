import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { notifyCampaignProblem } from "@/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * How long a provisioned campaign may sit un-authorized before we email about
 * it. Authorization is a one-time Gmail consent the sender completes in a popup
 * right after provisioning, so a short grace period covers the normal flow —
 * this is for the case where they closed the popup and forgot.
 */
const AUTHORIZE_GRACE_HOURS = Number(
  process.env.CAMPAIGN_AUTHORIZE_GRACE_HOURS ?? "2",
);

/**
 * Scheduled campaign health check (Vercel Cron, daily).
 *
 * Most campaign problems announce themselves — a send fails, a bounce arrives,
 * provisioning throws. This one is the exception: a campaign that was never
 * authorized produces NO events at all, because the Apps Script's triggers were
 * never installed. It looks identical to a campaign that simply has nothing due,
 * and stays silently dead until somebody happens to open the dashboard. The only
 * way to catch it is to go looking.
 *
 * Auth matches the cleanup cron: Vercel Cron sends `Authorization: Bearer
 * <CRON_SECRET>`, and that is the only accepted caller.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const cutoff = new Date(Date.now() - AUTHORIZE_GRACE_HOURS * 3_600_000);
  const unauthorized = await prisma.campaign.findMany({
    where: {
      status: "ACTIVE",
      scriptId: { not: null }, // provisioned, so the sender has been asked
      authorizedAt: null, // …but never granted Gmail access
      updatedAt: { lt: cutoff },
    },
    select: { id: true },
    take: 50,
  });

  let notified = 0;
  for (const c of unauthorized) {
    // notify() is idempotent via the CampaignNotification ledger, so re-running
    // this daily re-sends only once the kind's cooldown has elapsed.
    await notifyCampaignProblem(
      c.id,
      "NEEDS_AUTHORIZATION",
      "The campaign is provisioned but sending was never authorized, so nothing has gone out.",
    );
    notified++;
  }

  // Direct (GMAIL_API) campaigns depend on /api/cron/dispatch being called
  // every minute by an external scheduler (see SETUP.md). If that scheduler is
  // missing or failing, they silently stop. A healthy mailbox syncs every few
  // minutes, so one untouched for an hour means the dispatcher isn't running.
  const staleCutoff = new Date(Date.now() - 60 * 60 * 1000);
  const staleDirect = await prisma.googleSendingConnection.count({
    where: {
      transport: "GMAIL_API",
      brokenAt: null,
      OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: staleCutoff } }],
      user: {
        createdCampaigns: { some: { transport: "GMAIL_API", status: "ACTIVE" } },
      },
    },
  });
  if (staleDirect > 0) {
    console.error(
      `[campaign-health] ${staleDirect} direct-sending mailbox(es) not synced in over an hour — is /api/cron/dispatch being called every minute?`,
    );
  }

  return NextResponse.json({ scanned: unauthorized.length, notified, staleDirect });
}
