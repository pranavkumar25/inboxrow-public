import { NextResponse } from "next/server";
import { recordTrackingEvent } from "@/server/events";
import { verifySignature } from "@/server/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const campaignId = searchParams.get("c");
  const contactId = searchParams.get("u");
  const target = searchParams.get("url");
  const sig = searchParams.get("sig");

  const origin = new URL(req.url).origin;

  // The link must carry a valid signature over (campaign, contact, destination).
  // Without it we refuse to redirect anywhere but our own origin — otherwise
  // the endpoint is an open redirect that launders phishing through our domain.
  const signed =
    !!campaignId &&
    !!contactId &&
    !!target &&
    verifySignature(`click:${campaignId}:${contactId}:${target}`, sig);

  if (!signed) {
    return NextResponse.redirect(origin, 302);
  }

  let dest = origin;
  try {
    const u = new URL(target!);
    if (u.protocol === "http:" || u.protocol === "https:") {
      dest = u.toString();
    }
  } catch {
    // fall back to origin on malformed url
  }

  try {
    await recordTrackingEvent({
      campaignId: campaignId!,
      contactId: contactId!,
      type: "CLICK",
      metadata: { url: dest },
    });
  } catch {
    // never block the redirect on a write error
  }

  return NextResponse.redirect(dest, 302);
}
