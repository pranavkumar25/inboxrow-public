import { NextResponse } from "next/server";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { buildConnectUrl } from "@/server/google/connect";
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
    const url = await buildConnectUrl(ctx.org.id, ctx.user.id);
    return NextResponse.redirect(url);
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
