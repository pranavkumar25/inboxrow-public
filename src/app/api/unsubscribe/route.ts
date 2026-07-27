import { prisma } from "@/server/db";
import { getSendingClientForCampaign } from "@/server/google/client";
import { updateContactStatus } from "@/server/google/sheetSync";
import { broadcastCampaignChange } from "@/server/realtime";
import { recordAudienceEngagement } from "@/server/audience";
import { verifySignature } from "@/server/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function shell(body: string) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Unsubscribe</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;min-height:90vh;align-items:center;justify-content:center">
<div style="max-width:420px;text-align:center;color:#333">${body}
<p style="color:#888;font-size:14px">You can close this tab.</p>
</div></body></html>`;
}

function message(text: string) {
  return shell(`<h1 style="font-size:18px">${text}</h1>`);
}

/** Confirmation page with a POST button. A GET never changes state, so email
 *  security scanners / link prefetchers that fetch every link on delivery can't
 *  silently unsubscribe the recipient — only a real click (the POST) does. */
function confirmPage(campaignId: string, contactId: string, sig: string): Response {
  const body = `<h1 style="font-size:18px">Unsubscribe from these emails?</h1>
<form method="post" style="margin-top:20px">
<input type="hidden" name="c" value="${campaignId}">
<input type="hidden" name="u" value="${contactId}">
<input type="hidden" name="sig" value="${sig}">
<button type="submit" style="background:#111;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:14px;cursor:pointer">Unsubscribe</button>
</form>`;
  return html(shell(body));
}

function html(markup: string, status = 200): Response {
  return new Response(markup, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

/** Valid iff the signature covers this exact (campaign, contact) pair. */
function verify(campaignId: string | null, contactId: string | null, sig: string | null) {
  return (
    !!campaignId &&
    !!contactId &&
    verifySignature(`unsub:${campaignId}:${contactId}`, sig)
  );
}

async function applyUnsubscribe(campaignId: string, contactId: string) {
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, campaignId },
    include: { campaign: { select: { spreadsheetId: true, organizationId: true } } },
  });
  if (!contact || contact.status === "UNSUBSCRIBED") return;

  await prisma.contact.update({
    where: { id: contact.id },
    data: { status: "UNSUBSCRIBED" },
  });
  await prisma.event.create({
    data: { campaignId, contactId, type: "UNSUBSCRIBE" },
  });
  // Reflect onto the audience row immediately so the person isn't re-targeted
  // as active before the next full sync.
  await recordAudienceEngagement({
    organizationId: contact.campaign.organizationId,
    email: contact.email,
    type: "UNSUBSCRIBE",
  }).catch(() => {});
  // Ping any open dashboard to refresh instantly (fire-and-forget).
  void broadcastCampaignChange(campaignId);
  // Propagate to the Sheet so the Apps Script stops following up.
  if (contact.campaign.spreadsheetId) {
    try {
      const client = await getSendingClientForCampaign(campaignId);
      await updateContactStatus(
        client,
        contact.campaign.spreadsheetId,
        contactId,
        "UNSUBSCRIBED",
      );
    } catch {
      // best-effort; DB-driven suppression still applies on the next sync
    }
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const campaignId = searchParams.get("c");
  const contactId = searchParams.get("u");
  const sig = searchParams.get("sig");

  if (!verify(campaignId, contactId, sig)) {
    return html(message("This unsubscribe link is invalid or has expired."), 400);
  }
  return confirmPage(campaignId!, contactId!, sig!);
}

export async function POST(req: Request) {
  // Accept either a submitted form or a one-click List-Unsubscribe-Post body.
  let campaignId: string | null = null;
  let contactId: string | null = null;
  let sig: string | null = null;
  try {
    const form = await req.formData();
    campaignId = (form.get("c") as string) ?? null;
    contactId = (form.get("u") as string) ?? null;
    sig = (form.get("sig") as string) ?? null;
  } catch {
    const { searchParams } = new URL(req.url);
    campaignId = searchParams.get("c");
    contactId = searchParams.get("u");
    sig = searchParams.get("sig");
  }

  if (!verify(campaignId, contactId, sig)) {
    return html(message("This unsubscribe link is invalid or has expired."), 400);
  }

  try {
    await applyUnsubscribe(campaignId!, contactId!);
  } catch {
    // fall through to a friendly page regardless
  }
  return html(message("You've been unsubscribed."));
}
