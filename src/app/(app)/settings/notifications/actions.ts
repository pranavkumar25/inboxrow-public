"use server";

import { revalidatePath } from "next/cache";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";

/**
 * The preference columns a user may toggle. Whitelisted rather than trusting the
 * form field name, so a crafted post can't write an arbitrary User column.
 */
const FIELDS = [
  "notifyCampaignLaunched",
  "notifyCampaignCompleted",
  "notifyCampaignProblems",
] as const;

export type NotificationField = (typeof FIELDS)[number];

/** Persist the signed-in user's campaign notification preferences. */
export async function saveNotificationPreferencesAction(formData: FormData) {
  const { user } = await requireOrg();

  // An unchecked checkbox submits nothing, so absence means off. Reading every
  // known field (rather than only those present) is what makes unchecking work.
  const data = Object.fromEntries(
    FIELDS.map((f) => [f, formData.get(f) === "on"]),
  ) as Record<NotificationField, boolean>;

  await prisma.user.update({ where: { id: user.id }, data });
  revalidatePath("/settings/notifications");
}
