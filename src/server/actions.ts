"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { requireAdmin } from "@/server/auth-helpers";
import { IMPERSONATION_COOKIE } from "@/server/admin";

export async function signOutAction() {
  // Clear any active "view as" so it never leaks into the next sign-in.
  (await cookies()).delete(IMPERSONATION_COOKIE);
  await auth.api.signOut({ headers: await headers() });
  redirect("/");
}

/**
 * Re-run the Google SENDING consent to (re)issue tokens or pick up a newly-added
 * scope. This is the per-member connection flow (org's BYO or centralized OAuth
 * client), not login — so it just bounces through the connect route.
 */
export async function reconnectGoogleAction() {
  redirect("/api/google/connect");
}

/** Platform-admin-only: start viewing another organization's workspace. */
export async function impersonateOrgAction(formData: FormData) {
  await requireAdmin();
  const targetOrgId = String(formData.get("organizationId") ?? "").trim();
  const store = await cookies();

  if (!targetOrgId) {
    store.delete(IMPERSONATION_COOKIE);
    redirect("/admin");
  }

  const org = await prisma.organization.findUnique({
    where: { id: targetOrgId },
    select: { id: true },
  });
  if (!org) {
    store.delete(IMPERSONATION_COOKIE);
    redirect("/admin");
  }

  store.set(IMPERSONATION_COOKIE, org!.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  redirect("/dashboard");
}

/** Stop viewing as another organization and return to the admin console. */
export async function stopImpersonationAction() {
  (await cookies()).delete(IMPERSONATION_COOKIE);
  redirect("/admin");
}
