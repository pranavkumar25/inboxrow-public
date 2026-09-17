"use server";

import { restartPendingSignup, type PendingSignupResult } from "@/server/pendingSignup";

/**
 * Called by the signup form before BetterAuth's own signUp, so an unfinished
 * signup can be retried with the same address instead of dead-ending.
 */
export async function restartPendingSignupAction(input: {
  name: string;
  email: string;
  password: string;
}): Promise<PendingSignupResult> {
  if (!input.email?.trim() || !input.password) return { status: "none" };
  try {
    return await restartPendingSignup(input);
  } catch (err) {
    // Fall through to the normal signup path rather than blocking the form.
    console.error("[signup] pending-signup check failed:", err);
    return { status: "none" };
  }
}
