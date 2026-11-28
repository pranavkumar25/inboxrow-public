import { driveClient, scriptClient, getSendingClientForCampaign } from "@/server/google/client";
import { pushScript, isScriptGone } from "@/server/google/campaignSheet";
import { prisma } from "@/server/db";

/** True for a Google API "file not found" (already deleted → treat as success). */
function isNotFound(err: unknown): boolean {
  const e = err as { code?: number; response?: { status?: number } };
  return e?.code === 404 || e?.response?.status === 404;
}

/**
 * Retire a finished campaign's Google artifacts, then stamp `resourcesDeletedAt`.
 *
 * - Standalone script (current design): the script is SHARED by all of the
 *   sender's campaigns and holds their one-time authorization, so it is kept.
 *   The campaign is only detached — re-pushed out of the script's CFG — so its
 *   ingest secret leaves the sender's Drive and the script stops polling for it.
 *   `scriptId` stays on the row as the pointer the sender's next campaign
 *   reuses, which is what spares them a second consent screen.
 * - Legacy Sheet-bound campaign: delete the Sheet (which deletes its bound
 *   script) and null the ids, as before.
 *
 * Idempotent: an already-retired campaign is a no-op, and a file that's already
 * gone counts as deleted. Uses the `drive.file` scope granted at connect time.
 */
export async function deleteCampaignResources(campaignId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { spreadsheetId: true, scriptId: true, resourcesDeletedAt: true },
  });
  if (!campaign || campaign.resourcesDeletedAt) return;

  if (!campaign.spreadsheetId) {
    if (campaign.scriptId) {
      const auth = await getSendingClientForCampaign(campaignId);
      try {
        await pushScript(scriptClient(auth), campaign.scriptId, { drop: campaignId });
      } catch (err) {
        // Script already gone (or in an account we can't reach) — nothing to detach.
        if (!isScriptGone(err)) throw err;
      }
    }
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { resourcesDeletedAt: new Date() },
    });
    return;
  }

  const auth = await getSendingClientForCampaign(campaignId);
  const drive = driveClient(auth);
  for (const fileId of [campaign.spreadsheetId, campaign.scriptId]) {
    if (!fileId) continue;
    try {
      await drive.files.delete({ fileId });
    } catch (err) {
      if (!isNotFound(err)) throw err;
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
