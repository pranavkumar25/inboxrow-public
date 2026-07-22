import { NextRequest, NextResponse } from "next/server";
import { handleConnectCallback } from "@/server/google/connect";

/**
 * Google redirects here after the member grants (or denies) the sending scopes.
 * On success we persist their encrypted connection and bounce back to Settings.
 */
export async function GET(req: NextRequest) {
  const base = process.env.BETTER_AUTH_URL ?? req.nextUrl.origin;
  const params = req.nextUrl.searchParams;
  const error = params.get("error");
  const code = params.get("code");
  const state = params.get("state");

  if (error || !code) {
    return NextResponse.redirect(`${base}/settings?google=denied`);
  }

  try {
    await handleConnectCallback(code, state);
    return NextResponse.redirect(`${base}/settings?google=connected`);
  } catch {
    return NextResponse.redirect(`${base}/settings?google=error`);
  }
}
