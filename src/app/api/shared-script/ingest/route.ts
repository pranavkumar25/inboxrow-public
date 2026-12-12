import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { recordIngestEvent } from "@/server/events";
import { senderFromSecret } from "@/server/google/sharedScript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  campaignId: z.string(),
  contactId: z.string().nullable().optional(),
  type: z.enum(["SENT", "REPLY", "FAILED", "BOUNCE"]),
  stepOrder: z.union([z.number(), z.string()]).nullable().optional(),
  threadId: z.string().nullable().optional(),
  messageId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
});

/**
 * Results from the shared script. The secret identifies the sender, and the
 * campaign must be one of THEIR shared-script campaigns, so one sender can
 * never write events into another's campaign.
 */
export async function POST(req: Request) {
  const conn = await senderFromSecret(req.headers.get("x-sender-secret"));
  if (!conn) return NextResponse.json({ error: "unauthorized", revoked: true }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const d = parsed.data;

  const campaign = await prisma.campaign.findUnique({
    where: { id: d.campaignId },
    select: { organizationId: true, createdById: true, transport: true },
  });
  if (
    !campaign ||
    campaign.organizationId !== conn.organizationId ||
    campaign.createdById !== conn.userId ||
    campaign.transport !== "SHARED_SCRIPT"
  ) {
    return NextResponse.json({ error: "not your campaign" }, { status: 403 });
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
