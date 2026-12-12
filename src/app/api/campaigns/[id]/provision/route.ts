import { NextResponse } from "next/server";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { getSendingClientForCampaign, GoogleNotConnectedError } from "@/server/google/client";
import { NoGoogleClientError } from "@/server/google/credentials";
import {
  provisionCampaign,
  activateWithoutScript,
  ProvisionConflictError,
} from "@/server/google/provision";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Ctx) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const campaign = await prisma.campaign.findFirst({
    where: { id, organizationId: ctx.org.id },
    select: { id: true, scriptId: true, status: true, createdById: true },
  });
  if (!campaign) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (campaign.scriptId || campaign.status !== "DRAFT") {
    return NextResponse.json(
      { error: "already provisioned" },
      { status: 409 },
    );
  }

  try {
    // The sender's connection decides the transport: DIRECT and SHARED_SCRIPT
    // connections go live with no Google artifacts at all; otherwise the
    // campaign joins (or creates) the sender's own Apps Script.
    const senderConn = campaign.createdById
      ? await prisma.googleSendingConnection.findUnique({
          where: {
            organizationId_userId: {
              organizationId: ctx.org.id,
              userId: campaign.createdById,
            },
          },
          select: { transport: true, brokenAt: true },
        })
      : null;

    if (senderConn?.transport === "GMAIL_API") {
      if (senderConn.brokenAt) {
        throw new GoogleNotConnectedError(
          "Google stopped accepting inboxrow's access to this Gmail account. Reconnect it in Settings → Google, then try again.",
        );
      }
      return NextResponse.json({ transport: "GMAIL_API", ...(await activateWithoutScript(id, "GMAIL_API")) });
    }
    if (senderConn?.transport === "SHARED_SCRIPT") {
      return NextResponse.json({
        transport: "SHARED_SCRIPT",
        ...(await activateWithoutScript(id, "SHARED_SCRIPT")),
      });
    }

    // Provisions under the campaign owner's (createdById) connected Google
    // account, so the standalone script lives in their Drive and sends on
    // their Gmail quota.
    const client = await getSendingClientForCampaign(id);
    const result = await provisionCampaign(client, id);
    return NextResponse.json({ transport: "APPS_SCRIPT", ...result });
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
