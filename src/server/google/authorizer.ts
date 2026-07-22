import { type Auth, type script_v1 } from "googleapis";
import { scriptClient, getSendingClientForCampaign } from "@/server/google/client";
import { APPS_SCRIPT_CODE, APPS_SCRIPT_MANIFEST } from "@/server/google/appsScriptSource";
import { prisma } from "@/server/db";

/**
 * Publish a campaign's bound Apps Script as a web app and return its /exec URL.
 *
 * The manifest declares `webapp` (executeAs USER_ACCESSING, access MYSELF), so
 * only the sender can open it and it runs as them. Opening that URL is what
 * triggers the one-time Gmail consent + trigger install — the same thing the
 * "Campaign → Authorize" Sheet menu did, but now reachable from an in-app popup.
 *
 * A versioned deployment is required (HEAD can't be a stable web-app target), so
 * we snapshot a version of the just-pushed content, then deploy it.
 */
export async function createAuthorizerWebApp(
  script: script_v1.Script,
  scriptId: string,
): Promise<string> {
  const version = await script.projects.versions.create({
    scriptId,
    requestBody: { description: "Authorizer web app" },
  });
  const versionNumber = version.data.versionNumber;
  if (versionNumber == null) {
    throw new Error("Failed to version the Apps Script project");
  }

  const deployment = await script.projects.deployments.create({
    scriptId,
    requestBody: {
      versionNumber,
      manifestFileName: "appsscript",
      description: "Authorizer web app",
    },
  });

  const url = webAppUrl(deployment.data);
  if (!url) throw new Error("Deployment has no web-app URL");
  return url;
}

/** Pull the WEB_APP entry point's /exec URL out of a deployment resource. */
function webAppUrl(deployment: script_v1.Schema$Deployment): string | null {
  const entry = deployment.entryPoints?.find(
    (e) => e.entryPointType === "WEB_APP",
  );
  if (entry?.webApp?.url) return entry.webApp.url;
  // Fall back to the canonical exec URL shape if entryPoints came back sparse.
  return deployment.deploymentId
    ? `https://script.google.com/macros/s/${deployment.deploymentId}/exec`
    : null;
}

/**
 * Return the campaign's authorizer URL, creating the deployment on first use.
 * Lets already-provisioned campaigns (no `scriptWebAppUrl` yet) get the in-app
 * popup without re-provisioning. Ownership must be checked by the caller.
 */
export async function ensureAuthorizerUrl(
  orgId: string,
  campaignId: string,
): Promise<string> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, organizationId: orgId },
    select: { scriptWebAppUrl: true, scriptId: true },
  });
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.scriptWebAppUrl) return campaign.scriptWebAppUrl;
  if (!campaign.scriptId) throw new Error("Campaign is not provisioned yet");

  const auth: Auth.OAuth2Client = await getSendingClientForCampaign(campaignId);
  const script = scriptClient(auth);

  // Campaigns provisioned before the popup existed have a script without doGet
  // or the `webapp` manifest, so the version we're about to snapshot would have
  // no web-app entry point. Re-push the current engine first to self-heal them
  // (triggers + prior authorization persist across content updates).
  await script.projects.updateContent({
    scriptId: campaign.scriptId,
    requestBody: {
      files: [
        { name: "appsscript", type: "JSON", source: APPS_SCRIPT_MANIFEST },
        { name: "Code", type: "SERVER_JS", source: APPS_SCRIPT_CODE },
      ],
    },
  });

  const url = await createAuthorizerWebApp(script, campaign.scriptId);
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { scriptWebAppUrl: url },
  });
  return url;
}
