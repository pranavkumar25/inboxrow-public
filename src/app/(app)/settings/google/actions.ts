"use server";

import { revalidatePath } from "next/cache";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { encrypt } from "@/server/crypto";

function assertManager(role: string) {
  if (role !== "owner" && role !== "admin" && role !== "platform") {
    throw new Error("Only organization owners or admins can change Google credentials.");
  }
}

/** Save (encrypted) the org's own Google OAuth client — switches it to BYO mode. */
export async function saveOrgGoogleCredentialsAction(formData: FormData) {
  const { org, role } = await requireOrg();
  assertManager(role);

  const clientId = String(formData.get("clientId") ?? "").trim();
  const clientSecret = String(formData.get("clientSecret") ?? "").trim();
  if (!clientId || !clientSecret) {
    throw new Error("Both the client ID and client secret are required.");
  }

  await prisma.organization.update({
    where: { id: org.id },
    data: {
      googleClientId: encrypt(clientId),
      googleClientSecret: encrypt(clientSecret),
    },
  });
  revalidatePath("/settings/google");
}

/** Remove the org's BYO client — falls back to the centralized app (if any). */
export async function clearOrgGoogleCredentialsAction() {
  const { org, role } = await requireOrg();
  assertManager(role);
  await prisma.organization.update({
    where: { id: org.id },
    data: { googleClientId: null, googleClientSecret: null },
  });
  revalidatePath("/settings/google");
}

/** Disconnect the current member's Google sending account. */
export async function disconnectGoogleSendingAction() {
  const { org, user } = await requireOrg();
  await prisma.googleSendingConnection.deleteMany({
    where: { organizationId: org.id, userId: user.id },
  });
  revalidatePath("/settings/google");
}
