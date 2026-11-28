import { type Auth, type script_v1 } from "googleapis";
import { scriptClient } from "@/server/google/client";
import { prisma } from "@/server/db";
import { trackingBaseUrl } from "@/server/config";
import { randomSecret } from "@/server/crypto";
import { APPS_SCRIPT_CODE, APPS_SCRIPT_MANIFEST } from "@/server/google/appsScriptSource";

/** A campaign as the script sees it: its id and its own ingest secret. */
export type ScriptCampaign = { id: string; ingestSecret: string };

/**
 * The config the standalone script needs, injected as a `CFG` object in a header
 * prepended to the engine at deploy time — NOT written into a readable Sheet.
 *
 * One script serves all of a sender's campaigns, so CFG lists each one with its
 * OWN ingest secret (campaign-scoped webhook auth is unchanged). Everything else
 * (send window, caps, from-name/alias, tracking, templates) is applied
 * server-side. Values are JSON-encoded, so this is a safe injection.
 */
export function buildConfigHeader(campaigns: ScriptCampaign[], baseUrl: string): string {
  const cfg = {
    baseUrl,
    campaigns: campaigns.map((c) => ({ id: c.id, secret: c.ingestSecret })),
  };
  return `// Injected at deploy time by inboxrow — do not edit.\nvar CFG = ${JSON.stringify(cfg)};\n`;
}

/**
 * Our manifest, but keeping whatever scopes the script ALREADY declares. Changing
 * the scope list of an authorized script makes Apps Script demand consent again
 * and its triggers fail until the sender re-authorizes — so scopes only ever
 * come from our manifest for a brand-new project (whose default manifest
 * declares none).
 */
export function mergeManifest(existing: string | null | undefined): string {
  const ours = JSON.parse(APPS_SCRIPT_MANIFEST);
  try {
    const scopes = existing ? JSON.parse(existing).oauthScopes : undefined;
    if (Array.isArray(scopes) && scopes.length) ours.oauthScopes = scopes;
  } catch {
    // unreadable manifest → use ours
  }
  return JSON.stringify(ours, null, 2);
}

/** True when the script is gone or belongs to a Google account we can't reach. */
export function isScriptGone(err: unknown): boolean {
  const e = err as { code?: number; status?: number; response?: { status?: number } };
  const status = e?.response?.status ?? e?.status ?? e?.code;
  return status === 403 || status === 404;
}

/**
 * Push the engine to a sender's script with a CFG listing every campaign still
 * attached to it (scriptId match, not yet detached by cleanup), plus `add` and
 * minus `drop`. Triggers + authorization persist across content updates, so
 * campaigns join or leave the script with no popup.
 *
 * Shared by provisioning, cleanup, the settings re-sync and the authorizer
 * self-heal, so the CFG is always rebuilt from the database and never drifts.
 */
export async function pushScript(
  script: script_v1.Script,
  scriptId: string,
  opts: { add?: ScriptCampaign; drop?: string } = {},
): Promise<void> {
  const [content, attached] = await Promise.all([
    script.projects.getContent({ scriptId }),
    prisma.campaign.findMany({
      where: { scriptId, resourcesDeletedAt: null },
      select: { id: true, ingestSecret: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const campaigns: ScriptCampaign[] = [];
  for (const c of attached) {
    if (c.id === opts.drop || c.id === opts.add?.id) continue;
    // Campaigns that predate per-campaign secrets get one minted here, so the
    // script carries a secret the webhooks will accept.
    let ingestSecret = c.ingestSecret;
    if (!ingestSecret) {
      ingestSecret = randomSecret();
      await prisma.campaign.update({ where: { id: c.id }, data: { ingestSecret } });
    }
    campaigns.push({ id: c.id, ingestSecret });
  }
  if (opts.add) campaigns.push(opts.add);

  const manifest = content.data.files?.find((f) => f.name === "appsscript")?.source;
  await script.projects.updateContent({
    scriptId,
    requestBody: {
      files: [
        { name: "appsscript", type: "JSON", source: mergeManifest(manifest) },
        {
          name: "Code",
          type: "SERVER_JS",
          source: `${buildConfigHeader(campaigns, trackingBaseUrl())}\n${APPS_SCRIPT_CODE}`,
        },
      ],
    },
  });
}

/**
 * Re-sync an already-provisioned campaign's script with the latest engine and a
 * freshly-built config (e.g. to repair a base URL stamped while the env pointed
 * at localhost, or to ship an engine fix). Re-syncs every campaign sharing the
 * script. Also migrates legacy Sheet-bound campaigns onto the config-in-code
 * engine.
 */
export async function resyncCampaignConfig(
  auth: Auth.OAuth2Client,
  campaignId: string,
): Promise<{ baseUrl: string }> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { scriptId: true },
  });
  if (!campaign) throw new Error("Campaign not found");
  if (!campaign.scriptId) throw new Error("Campaign is not provisioned yet");

  await pushScript(scriptClient(auth), campaign.scriptId);
  return { baseUrl: trackingBaseUrl() };
}
