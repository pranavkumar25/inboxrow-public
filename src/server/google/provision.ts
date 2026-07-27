import { type Auth } from "googleapis";
import { Prisma } from "@prisma/client";
import { sheetsClient, scriptClient } from "@/server/google/client";
import { prisma } from "@/server/db";
import { APPS_SCRIPT_CODE, APPS_SCRIPT_MANIFEST } from "@/server/google/appsScriptSource";
import { campaignConfigRows } from "@/server/google/campaignSheet";
import { createAuthorizerWebApp } from "@/server/google/authorizer";
import { trackingBaseUrl } from "@/server/config";
import { randomSecret } from "@/server/crypto";

export type ProvisionResult = {
  spreadsheetId: string;
  scriptId: string;
  spreadsheetUrl: string;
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
 *   1. create a Google Sheet (Config / Sequence / Contacts tabs)
 *   2. write config + sequence + contacts
 *   3. create a bound Apps Script and push the sending engine
 *   4. persist ids + flip the campaign to ACTIVE
 *
 * The sender still authorizes the script once (Sheet menu → Campaign →
 * Authorize) before sending begins.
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
  // Sheet yet can be claimed, and the claim flips it out of DRAFT, so two
  // concurrent / double-fired provision calls can't both proceed — exactly one
  // wins and the rest get a conflict. This is what prevents orphan Sheets +
  // Apps Scripts (each with its own triggers) sending duplicate mail.
  const claim = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "DRAFT", spreadsheetId: null },
    data: { status: "PROVISIONING" },
  });
  if (claim.count !== 1) throw new ProvisionConflictError();

  try {
    return await runProvision(auth, campaign);
  } catch (err) {
    // Release the claim so the Provision button can retry after a real failure.
    await prisma.campaign.updateMany({
      where: { id: campaignId, status: "PROVISIONING", spreadsheetId: null },
      data: { status: "DRAFT" },
    });
    throw err;
  }
}

async function runProvision(
  auth: Auth.OAuth2Client,
  campaign: CampaignWithRelations,
): Promise<ProvisionResult> {
  const sheets = sheetsClient(auth);
  const script = scriptClient(auth);

  // Per-campaign ingest secret: minted here (reused if a prior partial provision
  // already set one) and written only into THIS campaign's Sheet, so the webhook
  // auth is scoped to this campaign and can't be replayed against another org's.
  const ingestSecret = campaign.ingestSecret ?? randomSecret();

  // 1) Spreadsheet with three tabs.
  const created = await sheets.spreadsheets.create({
    requestBody: {
      properties: { title: `Campaign — ${campaign.name}` },
      sheets: [
        { properties: { title: "Config" } },
        { properties: { title: "Sequence" } },
        { properties: { title: "Contacts" } },
      ],
    },
  });
  const spreadsheetId = created.data.spreadsheetId;
  if (!spreadsheetId) throw new Error("Failed to create spreadsheet");
  const spreadsheetUrl =
    created.data.spreadsheetUrl ??
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;

  // 2) Write Config / Sequence / Contacts.
  const base = trackingBaseUrl();
  const configRows = campaignConfigRows(
    { ...campaign, status: "ACTIVE", ingestSecret },
    base,
  );

  const sequenceRows: (string | number)[][] = [
    ["stepOrder", "delayDays", "condition", "subject", "bodyHtml"],
    [0, 0, "ALWAYS", campaign.subject, campaign.bodyHtml], // initial email
    ...campaign.steps.map((s) => [
      s.stepOrder,
      s.delayDays,
      s.condition,
      s.subject ?? "",
      s.bodyHtml ?? "",
    ]),
  ];

  const contactRows: (string | number)[][] = [
    [
      "contactId", "email", "firstName", "lastName", "company", "fieldsJson",
      "status", "currentStep", "threadId", "lastSentAt", "nextSendAt", "error",
    ],
    ...campaign.contacts.map((c) => [
      c.id,
      c.email,
      c.firstName ?? "",
      c.lastName ?? "",
      c.company ?? "",
      c.fields ? JSON.stringify(c.fields) : "",
      "QUEUED",
      0,
      "",
      "",
      "",
      "",
    ]),
  ];

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: [
        { range: "Config!A1", values: configRows },
        { range: "Sequence!A1", values: sequenceRows },
        { range: "Contacts!A1", values: contactRows },
      ],
    },
  });

  // 3) Bound Apps Script + push the engine.
  const project = await script.projects.create({
    requestBody: {
      title: `Campaign Script — ${campaign.name}`,
      parentId: spreadsheetId,
    },
  });
  const scriptId = project.data.scriptId;
  if (!scriptId) throw new Error("Failed to create Apps Script project");

  await script.projects.updateContent({
    scriptId,
    requestBody: {
      files: [
        { name: "appsscript", type: "JSON", source: APPS_SCRIPT_MANIFEST },
        { name: "Code", type: "SERVER_JS", source: APPS_SCRIPT_CODE },
      ],
    },
  });

  // 3b) Publish the script as a web app so the sender can authorize sending from
  // an in-app popup instead of the Sheet menu. Non-fatal: if the deployment
  // fails, the campaign is still fully provisioned and the Sheet-menu authorize
  // remains as a fallback — the UI ensures the URL lazily on first use.
  let scriptWebAppUrl: string | null = null;
  try {
    scriptWebAppUrl = await createAuthorizerWebApp(script, scriptId);
  } catch {
    // swallow — see note above; provisioning must not fail on the popup URL.
  }

  // 4) Persist + activate.
  await prisma.campaign.update({
    where: { id: campaign.id },
    data: { spreadsheetId, scriptId, scriptWebAppUrl, ingestSecret, status: "ACTIVE" },
  });

  return { spreadsheetId, scriptId, spreadsheetUrl, scriptWebAppUrl };
}
