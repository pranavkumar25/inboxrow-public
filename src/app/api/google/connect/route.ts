import { NextResponse } from "next/server";
import { getOrgContextForApi } from "@/server/auth-helpers";
import {
  buildConnectUrl,
  directAvailability,
  CONNECT_NONCE_COOKIE,
  type ConnectMode,
} from "@/server/google/connect";
import { randomSecret } from "@/server/crypto";
import { NoGoogleClientError } from "@/server/google/credentials";

/**
 * Start the Google SENDING connection for the signed-in member in their active
 * org. `?mode=direct` connects for server-side Gmail sending (gmail.send +
 * gmail.metadata, no Drive); anything else connects the Apps Script method.
 * The member's tokens are stored on callback.
 */
export async function GET(req: Request) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  const base = process.env.BETTER_AUTH_URL ?? new URL(req.url).origin;
  const mode: ConnectMode =
    new URL(req.url).searchParams.get("mode") === "direct" ? "direct" : "script";

  if (mode === "direct") {
    const avail = await directAvailability(ctx.org.id);
    if (!avail.allowed) {
      return NextResponse.redirect(`${base}/settings/google?error=direct_${avail.reason}`);
    }
  }

  try {
    // Per-flow nonce: echoed (signed) inside the OAuth state AND set as an
    // httpOnly cookie, so the callback can prove the same browser + session
    // started the flow. SameSite=Lax survives Google's top-level redirect back.
    const nonce = randomSecret();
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
      return NextResponse.redirect(`${base}/settings/google?error=no_google_client`);
    }
    throw err;
  }
}
