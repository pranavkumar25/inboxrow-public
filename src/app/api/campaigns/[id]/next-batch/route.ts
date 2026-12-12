import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { verifyCampaignSecret } from "@/server/crypto";
import { SEND_GAP_SECONDS } from "@/server/sendState";
import { claimSends } from "@/server/sendBatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The sender's Apps Script polls this every few minutes and asks: "what should
 * I send right now?" The DB decides (see claimSends): only ACTIVE campaigns,
 * inside their send window, within the per-campaign AND per-account daily caps,
 * and only contacts still in the sequence. Returned contacts are CLAIMED so a
 * re-poll (or a stray script) can't be handed the same send twice. Everything
 * is rendered here; the script just sends it, paced one at a time.
 *
 * Direct (GMAIL_API) campaigns never come through here — the server dispatcher
 * calls claimSends itself — and they have no ingest secret a script could use.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });

  // Auth is scoped to THIS campaign's own secret — a secret from another
  // campaign can't be replayed here. Missing campaign and wrong secret are both
  // reported as 401 so ids can't be enumerated.
  if (
    !campaign ||
    !verifyCampaignSecret(campaign.ingestSecret, req.headers.get("x-ingest-secret"))
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (campaign.transport !== "APPS_SCRIPT") {
    return NextResponse.json({ gapSeconds: SEND_GAP_SECONDS, sends: [] });
  }

  // `max` is how many sends the script can still fit in its current run (one
  // script serves all of a sender's campaigns, so a run's time is shared).
  // Never claim more than that, or the rest sit claimed until CLAIM_TTL.
  const maxParam = Number(new URL(req.url).searchParams.get("max"));
  const sends = await claimSends(campaign, {
    max: Number.isFinite(maxParam) && maxParam > 0 ? maxParam : undefined,
  });

  return NextResponse.json({
    gapSeconds: SEND_GAP_SECONDS,
    sends: sends.map((s) => ({
      contactId: s.contactId,
      email: s.email,
      stepOrder: s.stepOrder,
      isFollowup: s.isFollowup,
      threadId: s.threadId,
      raw: s.raw,
    })),
  });
}
