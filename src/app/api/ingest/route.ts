import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyIngestSecret } from "@/server/crypto";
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
  error: z.string().nullable().optional(),
});

export async function POST(req: Request) {
  if (!verifyIngestSecret(req.headers.get("x-ingest-secret"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const d = parsed.data;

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
    error: d.error ?? null,
  });

  return NextResponse.json({ ok: true });
}
