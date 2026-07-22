import { NextResponse } from "next/server";
import { z } from "zod";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { contactSchema, persistContacts } from "@/server/campaignContacts";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  contacts: z.array(contactSchema).min(1),
});

/**
 * Append a batch of contacts to a DRAFT campaign.
 *
 * The wizard splits a large import across several calls to stay under Vercel's
 * 4.5 MB request-body cap (a per-recipient import carries each contact's own
 * rendered HTML). Batches are idempotent, so a retry can't double-insert.
 *
 * Only DRAFT campaigns accept appends: once provisioned, the audience lives in
 * the campaign's Sheet and adding rows here would silently diverge from it.
 */
export async function POST(req: Request, { params }: Ctx) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const campaign = await prisma.campaign.findFirst({
    where: { id, organizationId: ctx.org.id },
    select: { id: true, name: true, status: true, spreadsheetId: true },
  });
  if (!campaign) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (campaign.status !== "DRAFT" || campaign.spreadsheetId) {
    return NextResponse.json(
      { error: "Campaign is already provisioned — contacts are fixed." },
      { status: 409 },
    );
  }

  const parsed = bodySchema.safeParse(await req.json());
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error: `Contact batch rejected — ${issue.path.join(".")}: ${issue.message}`,
        detail: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const added = await persistContacts(
    ctx.org.id,
    campaign.id,
    campaign.name,
    parsed.data.contacts,
  );
  const total = await prisma.contact.count({ where: { campaignId: campaign.id } });

  return NextResponse.json({ added, total });
}
