import { NextResponse } from "next/server";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { buildConnectUrl, CONNECT_NONCE_COOKIE } from "@/server/google/connect";
import { randomSecret } from "@/server/crypto";
import { NoGoogleClientError } from "@/server/google/credentials";

/**
 * Start the Google SENDING connection for the signed-in member in their active
 * org. Redirects to Google's consent screen (org's BYO client, or the
 * centralized one). The member's tokens are stored on callback.
 */
export async function GET() {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  try {
    // Per-flow nonce: echoed (signed) inside the OAuth state AND set as an
    // httpOnly cookie, so the callback can prove the same browser + session
    // started the flow. SameSite=Lax survives Google's top-level redirect back.
    const nonce = randomSecret();
    const url = await buildConnectUrl(ctx.org.id, ctx.user.id, nonce);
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
      const base = process.env.BETTER_AUTH_URL ?? "";
      return NextResponse.redirect(
        `${base}/settings?error=no_google_client`,
      );
    }
    throw err;
  }
}
