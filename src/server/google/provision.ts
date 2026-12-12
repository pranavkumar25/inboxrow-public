import { type Auth } from "googleapis";
import { Prisma } from "@prisma/client";
import { scriptClient } from "@/server/google/client";
import { prisma } from "@/server/db";
import { pushScript, isScriptGone } from "@/server/google/campaignSheet";
import { createAuthorizerWebApp } from "@/server/google/authorizer";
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
 * Provision a campaign onto its sender's Apps Script:
 *   - if the sender already has a script (from an earlier campaign), add this
 *     campaign to it — no new consent, and none at all once it's authorized;
 *   - otherwise create a STANDALONE script (no Sheet), push the engine, and
 *     deploy it as a web app for the in-app authorize popup.
 * Then persist ids + flip the campaign to ACTIVE.
 *
 * There is no Sheet: the config (API URLs + ingest secret) lives in an injected
 * `CFG` header, and all sending logic is server-side — so the script that lands
 * in the user's account holds no reusable know-how. The sender authorizes it
 * once per Google account (in-app popup), not once per campaign.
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

/**
 * The sender's existing script to reuse: one already attached to another of
 * their campaigns in this org (including completed ones, which cleanup detaches
 * but never deletes). Authorized scripts first, so a new campaign skips the
 * consent popup entirely. Legacy Sheet-bound scripts are excluded — deleting
 * their Sheet deletes the script.
 */
async function findSenderScript(campaign: CampaignWithRelations) {
  if (!campaign.createdById) return null;
  return prisma.campaign.findFirst({
    where: {
      organizationId: campaign.organizationId,
      createdById: campaign.createdById,
      id: { not: campaign.id },
      scriptId: { not: null },
      spreadsheetId: null,
    },
    orderBy: [{ authorizedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { scriptId: true, scriptWebAppUrl: true, authorizedAt: true },
  });
}

async function runProvision(
  auth: Auth.OAuth2Client,
  campaign: CampaignWithRelations,
): Promise<ProvisionResult> {
  const script = scriptClient(auth);

  // Per-campaign ingest secret: minted here (reused if a prior partial provision
  // already set one) and baked only into the CFG entry for THIS campaign, so the
  // webhook auth stays scoped to this campaign.
  const ingestSecret = campaign.ingestSecret ?? randomSecret();
  const self = { id: campaign.id, ingestSecret };

  // 1) Reuse the sender's script: add this campaign to its CFG. If it was
  // already authorized, triggers are running under the sender's grant, so the
  // campaign goes live with no popup at all.
  const existing = await findSenderScript(campaign);
  if (existing?.scriptId) {
    try {
      await pushScript(script, existing.scriptId, { add: self });
      return await activate(campaign.id, {
        scriptId: existing.scriptId,
        scriptWebAppUrl: existing.scriptWebAppUrl,
        ingestSecret,
        authorizedAt: existing.authorizedAt ? new Date() : null,
      });
    } catch (err) {
      // Deleted from Drive, or it lives in a Google account the sender has since
      // swapped out — fall through and create a fresh one.
      if (!isScriptGone(err)) throw err;
    }
  }

  // 2) First campaign for this sender: create their standalone script (no
  // parentId ⇒ no container Sheet). The title is what Google's consent screen
  // shows, so it names the product, not the campaign.
  const project = await script.projects.create({
    requestBody: { title: SCRIPT_TITLE },
  });
  const scriptId = project.data.scriptId;
  if (!scriptId) throw new Error("Failed to create Apps Script project");

  await pushScript(script, scriptId, { add: self });

  // 3) Publish as a web app so the sender authorizes from an in-app popup.
  // Non-fatal: the UI ensures the URL lazily on first use.
  let scriptWebAppUrl: string | null = null;
  try {
    scriptWebAppUrl = await createAuthorizerWebApp(script, scriptId);
  } catch {
    // swallow — see note above; provisioning must not fail on the popup URL.
  }

  return activate(campaign.id, { scriptId, scriptWebAppUrl, ingestSecret, authorizedAt: null });
}

/** Title of the per-sender script — shown on Google's consent screen. */
const SCRIPT_TITLE = "inboxrow sending";

/** Persist + activate. spreadsheetId stays null — there is no Sheet. */
async function activate(
  campaignId: string,
  data: {
    scriptId: string;
    scriptWebAppUrl: string | null;
    ingestSecret: string;
    authorizedAt: Date | null;
  },
): Promise<ProvisionResult> {
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { ...data, status: "ACTIVE" },
  });
  void notifyCampaignLaunched(campaignId);
  return { scriptId: data.scriptId, scriptWebAppUrl: data.scriptWebAppUrl };
}

/**
 * Take a campaign live without creating anything in the sender's Google
 * account, for the two methods that need no per-campaign setup:
 *   - GMAIL_API (Direct): the member granted gmail.send + gmail.metadata when
 *     they connected; the server dispatcher picks the campaign up next run.
 *   - SHARED_SCRIPT: the member authorized inboxrow's shared script when they
 *     connected; their own triggers pick the campaign up on their next poll.
 *
 * Uses the same atomic DRAFT claim as provisionCampaign, so a double click
 * can't activate twice.
 */
export async function activateWithoutScript(
  campaignId: string,
  transport: "GMAIL_API" | "SHARED_SCRIPT",
): Promise<ProvisionResult> {
  const claim = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "DRAFT", scriptId: null },
    data: { status: "ACTIVE", transport, authorizedAt: new Date() },
  });
  if (claim.count !== 1) throw new ProvisionConflictError();
  void notifyCampaignLaunched(campaignId);
  return { scriptId: "", scriptWebAppUrl: null };
}
