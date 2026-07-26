import { type Auth } from "googleapis";
import { scriptClient } from "@/server/google/client";
import { prisma } from "@/server/db";
import { trackingBaseUrl } from "@/server/config";
import { randomSecret } from "@/server/crypto";
import { APPS_SCRIPT_CODE, APPS_SCRIPT_MANIFEST } from "@/server/google/appsScriptSource";

type CampaignConfig = {
  id: string;
  ingestSecret: string | null;
};

/**
 * The config the standalone script needs, injected as a `CFG` object in a header
 * prepended to the engine at deploy time — NOT written into a readable Sheet.
 *
 * Only the four API endpoints + this campaign's ingest secret. Everything else
 * (send window, caps, from-name/alias, tracking, templates) is applied
 * server-side now, so it never leaves our servers. Values are JSON-encoded, so
 * this is a safe injection.
 */
export function buildConfigHeader(campaign: CampaignConfig, baseUrl: string): string {
  const cfg = {
    campaignId: campaign.id,
    nextBatchUrl: baseUrl ? `${baseUrl}/api/campaigns/${campaign.id}/next-batch` : "",
    threadsUrl: baseUrl ? `${baseUrl}/api/campaigns/${campaign.id}/threads-to-check` : "",
    ingestUrl: baseUrl ? `${baseUrl}/api/ingest` : "",
    ingestSecret: campaign.ingestSecret ?? "",
  };
  return `// Injected at deploy time by inboxrow — do not edit.\nvar CFG = ${JSON.stringify(cfg)};\n`;
}

/**
 * The two files pushed to a campaign's Apps Script project: the manifest and the
 * engine with its config header prepended. Shared by initial provisioning, the
 * settings re-sync, and the authorizer self-heal so they never drift.
 */
export function scriptFiles(campaign: CampaignConfig, baseUrl: string) {
  return [
    { name: "appsscript", type: "JSON", source: APPS_SCRIPT_MANIFEST },
    {
      name: "Code",
      type: "SERVER_JS",
      source: `${buildConfigHeader(campaign, baseUrl)}\n${APPS_SCRIPT_CODE}`,
    },
  ];
}

/**
 * Re-sync an already-provisioned campaign by re-pushing the latest engine + a
 * freshly-built config header (e.g. to repair an `ingestUrl` stamped while the
 * env pointed at localhost, or to ship an engine fix). Triggers + authorization
 * persist across content updates, so sending continues with no re-authorization.
 * Also migrates legacy Sheet-bound campaigns onto the config-in-code engine.
 */
export async function resyncCampaignConfig(
  auth: Auth.OAuth2Client,
  campaignId: string,
): Promise<{ baseUrl: string }> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) throw new Error("Campaign not found");
  if (!campaign.scriptId) throw new Error("Campaign is not provisioned yet");

  // Mint a per-campaign ingest secret if this campaign predates them (or somehow
  // lost one), so the re-synced script carries a secret the webhooks will accept.
  let ingestSecret = campaign.ingestSecret;
  if (!ingestSecret) {
    ingestSecret = randomSecret();
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { ingestSecret },
    });
  }

  const baseUrl = trackingBaseUrl();
  const script = scriptClient(auth);
  await script.projects.updateContent({
    scriptId: campaign.scriptId,
    requestBody: { files: scriptFiles({ ...campaign, ingestSecret }, baseUrl) },
  });

  return { baseUrl };
}
