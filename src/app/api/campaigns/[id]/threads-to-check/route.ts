import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { verifyCampaignSecret } from "@/server/crypto";
import { TERMINAL_STATUSES } from "@/server/sendState";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const MAX_THREADS = 200;

/**
 * Reply/bounce detection in the pull model. The Apps Script asks which threads
 * are still worth checking — contacts that have been sent (have a threadId) and
 * are still in the sequence — then inspects each in Gmail and posts REPLY /
 * BOUNCE back to /api/ingest, which auto-exits them from follow-ups.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;

  // Scope auth to this campaign's own secret (see next-batch for the rationale).
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: { ingestSecret: true },
  });
  if (
    !campaign ||
    !verifyCampaignSecret(campaign.ingestSecret, req.headers.get("x-ingest-secret"))
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const contacts = await prisma.contact.findMany({
    where: {
      campaignId: id,
      threadId: { not: null },
      status: { notIn: TERMINAL_STATUSES },
    },
    select: { id: true, email: true, threadId: true },
    orderBy: { lastSentAt: "desc" },
    take: MAX_THREADS,
  });

  return NextResponse.json({
    threads: contacts.map((c) => ({
      contactId: c.id,
      email: c.email,
      threadId: c.threadId,
    })),
  });
}
