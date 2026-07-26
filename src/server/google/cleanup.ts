import { driveClient, getSendingClientForCampaign } from "@/server/google/client";
import { prisma } from "@/server/db";

/** True for a Google API "file not found" (already deleted → treat as success). */
function isNotFound(err: unknown): boolean {
  const e = err as { code?: number; response?: { status?: number } };
  return e?.code === 404 || e?.response?.status === 404;
}

/**
 * Delete a campaign's Google artifacts — the container Sheet and/or the
 * standalone Apps Script — from the sender's Drive, then null the stored ids and
 * stamp `resourcesDeletedAt`.
 *
 * This is how the sending engine stops lingering in the user's Drive: once a
 * campaign is done (and past its grace period), the file that hosts the script
 * is removed, so there's nothing left to open in the Apps Script editor.
 *
 * Idempotent: an already-cleaned campaign is a no-op, and a file that's already
 * gone (deleting the Sheet cascades to its bound script) counts as deleted. Uses
 * the `drive.file` scope granted at connect time — which already covers files
 * this app created — so no extra consent is needed.
 */
export async function deleteCampaignResources(campaignId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { spreadsheetId: true, scriptId: true, resourcesDeletedAt: true },
  });
  if (!campaign || campaign.resourcesDeletedAt) return;

  // Delete the Sheet first — for a bound script that removes the script too, so
  // the later scriptId delete simply 404s (handled as success). For a standalone
  // script (no Sheet) only scriptId is present.
  const fileIds = [campaign.spreadsheetId, campaign.scriptId].filter(
    (v): v is string => Boolean(v),
  );

  if (fileIds.length) {
    const auth = await getSendingClientForCampaign(campaignId);
    const drive = driveClient(auth);
    for (const fileId of fileIds) {
      try {
        await drive.files.delete({ fileId });
      } catch (err) {
        if (!isNotFound(err)) throw err;
      }
    }
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      spreadsheetId: null,
      scriptId: null,
      scriptWebAppUrl: null,
      resourcesDeletedAt: new Date(),
    },
  });
}
