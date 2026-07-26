import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { verifyCampaignSecret } from "@/server/crypto";
import { recordIngestEvent, recordAuthorized } from "@/server/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  campaignId: z.string(),
  contactId: z.string().nullable().optional(),
  // AUTHORIZED is a campaign-level one-time signal from the web-app authorizer,
  // handled separately from the per-contact send events below.
  type: z.enum(["SENT", "REPLY", "FAILED", "BOUNCE", "AUTHORIZED"]),
  email: z.string().optional(),
  stepOrder: z.union([z.number(), z.string()]).nullable().optional(),
  threadId: z.string().nullable().optional(),
  // RFC Message-ID of the initial send, so follow-ups can be threaded server-side.
  messageId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
});

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const d = parsed.data;

  // Authenticate against the target campaign's OWN secret so a secret leaked
  // from one campaign's Sheet can't forge events for another org's campaign.
  const campaign = await prisma.campaign.findUnique({
    where: { id: d.campaignId },
    select: { ingestSecret: true },
  });
  if (
    !campaign ||
    !verifyCampaignSecret(campaign.ingestSecret, req.headers.get("x-ingest-secret"))
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  if (d.type === "AUTHORIZED") {
    await recordAuthorized(d.campaignId);
    return NextResponse.json({ ok: true });
  }

  await recordIngestEvent({
    campaignId: d.campaignId,
    contactId: d.contactId ?? null,
    type: d.type,
    stepOrder: d.stepOrder != null ? Number(d.stepOrder) : null,
    threadId: d.threadId ?? null,
    messageId: d.messageId ?? null,
    error: d.error ?? null,
  });

  return NextResponse.json({ ok: true });
}
