import { NextRequest, NextResponse } from "next/server";
import {
  handleConnectCallback,
  CONNECT_NONCE_COOKIE,
} from "@/server/google/connect";
import { getOrgContextForApi } from "@/server/auth-helpers";

/**
 * Google redirects here after the member grants (or denies) the sending scopes.
 * On success we persist their encrypted connection and bounce back to Settings.
 *
 * The connection is bound to the initiating browser + session: the state's
 * nonce must match the cookie set when the flow started, and the logged-in user
 * must be the one the state was minted for (see handleConnectCallback).
 */
export async function GET(req: NextRequest) {
  const base = process.env.BETTER_AUTH_URL ?? req.nextUrl.origin;
  const params = req.nextUrl.searchParams;
  const error = params.get("error");
  const code = params.get("code");
  const state = params.get("state");

  const clearCookie = (res: NextResponse) => {
    res.cookies.set(CONNECT_NONCE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };

  if (error || !code) {
    return clearCookie(NextResponse.redirect(`${base}/settings?google=denied`));
  }

  const cookieNonce = req.cookies.get(CONNECT_NONCE_COOKIE)?.value ?? null;
  const ctx = await getOrgContextForApi();

  try {
    await handleConnectCallback(code, state, {
      cookieNonce,
      sessionUserId: ctx?.user.id ?? null,
    });
    return clearCookie(
      NextResponse.redirect(`${base}/settings?google=connected`),
    );
  } catch {
    return clearCookie(NextResponse.redirect(`${base}/settings?google=error`));
  }
}
