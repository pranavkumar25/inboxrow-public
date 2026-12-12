import { NextResponse } from "next/server";
import type { SendingMethod } from "@prisma/client";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { buildConnectUrl, CONNECT_NONCE_COOKIE } from "@/server/google/connect";
import { createSharedLink } from "@/server/google/sharedScript";
import { randomSecret } from "@/server/crypto";
import { NoGoogleClientError } from "@/server/google/credentials";
import { getSendingPolicy, METHOD_MODE } from "@/server/sendingMethods";

const MODE_METHOD: Record<string, SendingMethod> = {
  direct: "DIRECT",
  direct_byo: "DIRECT_BYO",
  script: "SCRIPT_INDIVIDUAL",
  shared: "SCRIPT_SHARED",
};

/**
 * Start connecting the signed-in member's Gmail for sending.
 *
 *   ?mode=best        whichever method the org's policy recommends for them
 *                     (what "Connect Gmail" uses, and where self-serve signups go)
 *   ?mode=direct      Direct via inboxrow's admin-trusted Gmail client
 *   ?mode=direct_byo  Direct via the org's own Google client
 *   ?mode=script      the individual Apps Script in their Drive (default)
 *   ?mode=shared      inboxrow's shared Apps Script (managed orgs only)
 *
 * Every mode is checked against the org's policy, so a member can't reach a
 * method an admin hasn't allowed or that isn't set up yet.
 */
export async function GET(req: Request) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  const base = process.env.BETTER_AUTH_URL ?? new URL(req.url).origin;
  const settings = `${base}/settings/google`;
  const requested = new URL(req.url).searchParams.get("mode") ?? "script";

  const policy = await getSendingPolicy(ctx.org.id, ctx.user.email);
  const method: SendingMethod | null =
    requested === "best" ? policy.recommended : (MODE_METHOD[requested] ?? "SCRIPT_INDIVIDUAL");
  if (!method) return NextResponse.redirect(`${settings}?error=no_method`);
  const option = policy.options.find((o) => o.method === method);
  if (!option?.available) {
    return NextResponse.redirect(`${settings}?error=method_${option?.reason ?? "not_allowed"}`);
  }

  try {
    if (method === "SCRIPT_SHARED") {
      return NextResponse.redirect(await createSharedLink(ctx.org.id, ctx.user.id));
    }
    // Per-flow nonce: echoed (signed) inside the OAuth state AND set as an
    // httpOnly cookie, so the callback can prove the same browser + session
    // started the flow. SameSite=Lax survives Google's top-level redirect back.
    const nonce = randomSecret();
    const mode = METHOD_MODE[method] as "direct" | "direct_byo" | "script";
    const url = await buildConnectUrl(ctx.org.id, ctx.user.id, nonce, mode);
    const res = NextResponse.redirect(url);
    res.cookies.set(CONNECT_NONCE_COOKIE, nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600, // 10 minutes to complete consent
    });
    return res;
  } catch (err) {
    if (err instanceof NoGoogleClientError) {
      return NextResponse.redirect(`${settings}?error=no_google_client`);
    }
    throw err;
  }
}
