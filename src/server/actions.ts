"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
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

const SENDING_METHODS = ["DIRECT", "DIRECT_BYO", "SCRIPT_INDIVIDUAL", "SCRIPT_SHARED"] as const;
type SendingMethodValue = (typeof SENDING_METHODS)[number];
const isSendingMethod = (v: unknown): v is SendingMethodValue =>
  typeof v === "string" && (SENDING_METHODS as readonly string[]).includes(v);

/**
 * Platform-admin-only: choose which sending methods a customer's members are
 * offered. No boxes ticked = automatic (the self-serve policy). Existing
 * connections and running campaigns are not touched; the choice only changes
 * what members can connect next.
 */
export async function setOrgSendingPolicyAction(formData: FormData) {
  await requireAdmin();
  const orgId = String(formData.get("organizationId") ?? "").trim();
  if (!orgId) return;
  const allowed = formData.getAll("methods").filter(isSendingMethod);
  const def = formData.get("defaultMethod");
  const defaultMethod = isSendingMethod(def) && allowed.includes(def) ? def : (allowed[0] ?? null);
  await prisma.organization.update({
    where: { id: orgId },
    data: {
      allowedSendingMethods: allowed,
      defaultSendingMethod: allowed.length ? defaultMethod : null,
    },
  });
  revalidatePath("/admin");
}
