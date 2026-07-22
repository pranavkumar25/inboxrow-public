import { NextResponse } from "next/server";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { ensureAuthorizerUrl } from "@/server/google/authorizer";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Return the campaign's in-app authorize URL (the bound script's web-app /exec),
 * creating the web-app deployment on first use. The client opens this in a popup
 * so the sender grants Gmail access without leaving the app.
 */
export async function POST(_req: Request, { params }: Ctx) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const campaign = await prisma.campaign.findFirst({
    where: { id, organizationId: ctx.org.id },
    select: { id: true, scriptId: true },
  });
  if (!campaign) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (!campaign.scriptId) {
    return NextResponse.json({ error: "not provisioned" }, { status: 409 });
  }

  try {
    const url = await ensureAuthorizerUrl(ctx.org.id, id);
    return NextResponse.json({ url });
  } catch (e) {
    const err = e as { status?: number; code?: number | string; message?: string };
    const message = err?.message ?? String(e);
    const httpStatus =
      typeof err.status === "number"
        ? err.status
        : typeof err.code === "number"
          ? err.code
          : undefined;
    // A missing/narrow OAuth grant (the script.deployments scope was added for
    // this feature) surfaces as 403 "Insufficient Permission" — tell the client
    // to prompt a one-time Google reconnect instead of showing a raw error.
    const needsReauth =
      httpStatus === 403 || /insufficient|permission|scope/i.test(message);
    if (needsReauth) {
      return NextResponse.json(
        {
          error:
            "Reconnect your Google account to enable in-app authorize — a new permission was added.",
          code: "reauth",
          detail: message, // underlying Google error, for diagnosing non-scope 403s
        },
        { status: 403 },
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
