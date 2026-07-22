import { NextResponse } from "next/server";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { getSendingClientForCampaign, GoogleNotConnectedError } from "@/server/google/client";
import { NoGoogleClientError } from "@/server/google/credentials";
import { provisionCampaign, ProvisionConflictError } from "@/server/google/provision";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Ctx) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const campaign = await prisma.campaign.findFirst({
    where: { id, organizationId: ctx.org.id },
    select: { id: true, spreadsheetId: true },
  });
  if (!campaign) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (campaign.spreadsheetId) {
    return NextResponse.json(
      { error: "already provisioned" },
      { status: 409 },
    );
  }

  try {
    // Provisions under the campaign owner's (createdById) connected Google
    // account, so the Sheet + bound script live in their Drive and send on
    // their Gmail quota.
    const client = await getSendingClientForCampaign(id);
    const result = await provisionCampaign(client, id);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof ProvisionConflictError) {
      return NextResponse.json({ error: "already provisioned" }, { status: 409 });
    }
    // A missing Google connection / OAuth client is a user-actionable setup
    // step, not a server fault — surface it as 400 with a clear message.
    if (e instanceof GoogleNotConnectedError || e instanceof NoGoogleClientError) {
      return NextResponse.json({ error: e.message, code: "google_setup" }, { status: 400 });
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
