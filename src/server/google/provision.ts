import { type Auth } from "googleapis";
import { Prisma } from "@prisma/client";
import { scriptClient } from "@/server/google/client";
import { prisma } from "@/server/db";
import { scriptFiles } from "@/server/google/campaignSheet";
import { createAuthorizerWebApp } from "@/server/google/authorizer";
import { trackingBaseUrl } from "@/server/config";
import { randomSecret } from "@/server/crypto";
import { notifyCampaignLaunched, notifyCampaignProblem } from "@/server/notifications";

export type ProvisionResult = {
  scriptId: string;
  scriptWebAppUrl: string | null;
};

type CampaignWithRelations = Prisma.CampaignGetPayload<{
  include: { steps: true; contacts: true };
}>;

/** Thrown when a campaign is already provisioned or a provision is in flight. */
export class ProvisionConflictError extends Error {
  constructor(message = "Campaign is already provisioned or being provisioned") {
    super(message);
    this.name = "ProvisionConflictError";
  }
}

/**
 * Provision a campaign into the sender's Drive:
 *   1. create a STANDALONE Apps Script (no Sheet — nothing browsable in Drive)
 *   2. push the sending engine with this campaign's config baked into the code
 *   3. deploy it as a web app for the in-app authorize popup
 *   4. persist ids + flip the campaign to ACTIVE
 *
 * There is no Sheet: the config (API URLs + ingest secret) lives in an injected
 * `CFG` header, and all sending logic is server-side — so the script that lands
 * in the user's account holds no reusable know-how. The sender authorizes it
 * once (in-app popup) before sending begins.
 */
export async function provisionCampaign(
  auth: Auth.OAuth2Client,
  campaignId: string,
): Promise<ProvisionResult> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: {
      steps: { orderBy: { stepOrder: "asc" } },
      contacts: true,
    },
  });
  if (!campaign) throw new Error("Campaign not found");

  // Atomically claim the campaign before touching Google. Only a DRAFT with no
  // script yet can be claimed, and the claim flips it out of DRAFT, so two
  // concurrent / double-fired provision calls can't both proceed — exactly one
  // wins and the rest get a conflict. This is what prevents orphan Apps Scripts
  // (each with its own triggers) sending duplicate mail.
  const claim = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "DRAFT", scriptId: null },
    data: { status: "PROVISIONING" },
  });
  if (claim.count !== 1) throw new ProvisionConflictError();

  try {
    return await runProvision(auth, campaign);
  } catch (err) {
    // Release the claim so the Provision button can retry after a real failure.
    await prisma.campaign.updateMany({
      where: { id: campaignId, status: "PROVISIONING", scriptId: null },
      data: { status: "DRAFT" },
    });
    // Tell the owner + admins it fell back to draft — otherwise a failed
    // provision is silent until someone reopens the campaign.
    void notifyCampaignProblem(
      campaignId,
      "PROVISION_FAILED",
      err instanceof Error ? err.message : undefined,
    );
    throw err;
  }
}

async function runProvision(
  auth: Auth.OAuth2Client,
  campaign: CampaignWithRelations,
): Promise<ProvisionResult> {
  const script = scriptClient(auth);

  // Per-campaign ingest secret: minted here (reused if a prior partial provision
  // already set one) and baked only into THIS campaign's script, so the webhook
  // auth is scoped to this campaign and can't be replayed against another org's.
  const ingestSecret = campaign.ingestSecret ?? randomSecret();
  const base = trackingBaseUrl();

  // 1) Standalone Apps Script (no parentId ⇒ no container Sheet).
  const project = await script.projects.create({
    requestBody: { title: `Campaign Script — ${campaign.name}` },
  });
  const scriptId = project.data.scriptId;
  if (!scriptId) throw new Error("Failed to create Apps Script project");

  // 2) Push the engine with the config header baked in.
  await script.projects.updateContent({
    scriptId,
    requestBody: { files: scriptFiles({ ...campaign, ingestSecret }, base) },
  });

  // 3) Publish as a web app so the sender authorizes sending from an in-app
  // popup. Non-fatal: if the deployment fails the campaign is still provisioned
  // and the UI ensures the URL lazily on first use.
  let scriptWebAppUrl: string | null = null;
  try {
    scriptWebAppUrl = await createAuthorizerWebApp(script, scriptId);
  } catch {
    // swallow — see note above; provisioning must not fail on the popup URL.
  }

  // 4) Persist + activate. spreadsheetId stays null — there is no Sheet.
  await prisma.campaign.update({
    where: { id: campaign.id },
    data: { scriptId, scriptWebAppUrl, ingestSecret, status: "ACTIVE" },
  });

  void notifyCampaignLaunched(campaign.id);

  return { scriptId, scriptWebAppUrl };
}
