"use server";

import { revalidatePath } from "next/cache";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { encrypt } from "@/server/crypto";
import { revokeConnectionGrant } from "@/server/gmail/client";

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

/**
 * Disconnect the current member's Google sending account.
 *
 * A DIRECT grant is also revoked at Google, so inboxrow keeps no access to the
 * mailbox. An Apps Script grant is left alone: its token belongs to inboxrow's
 * main client (shared with "Sign in with Google"), and the script keeps its own
 * Gmail grant that the member can remove at myaccount.google.com/permissions.
 */
export async function disconnectGoogleSendingAction() {
  const { org, user } = await requireOrg();
  const conn = await prisma.googleSendingConnection.findUnique({
    where: { organizationId_userId: { organizationId: org.id, userId: user.id } },
  });
  if (conn?.transport === "GMAIL_API") await revokeConnectionGrant(conn);
  await prisma.googleSendingConnection.deleteMany({
    where: { organizationId: org.id, userId: user.id },
  });
  revalidatePath("/settings/google");
}

/**
 * An owner/admin confirms their Google Workspace admin has marked inboxrow's
 * Gmail client as Trusted, which unlocks Direct sending for the org's members.
 */
export async function confirmGmailTrustAction() {
  const { org, role } = await requireOrg();
  assertManager(role);
  await prisma.organization.update({
    where: { id: org.id },
    data: { gmailDirectTrustedAt: new Date() },
  });
  revalidatePath("/settings/google");
}

/** Turn Direct sending back off for new connections (existing ones keep working). */
export async function clearGmailTrustAction() {
  const { org, role } = await requireOrg();
  assertManager(role);
  await prisma.organization.update({
    where: { id: org.id },
    data: { gmailDirectTrustedAt: null },
  });
  revalidatePath("/settings/google");
}
