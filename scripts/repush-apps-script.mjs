/**
 * Re-push the current Apps Script engine (apps-script/Code.gs + appsscript.json)
 * to campaigns that were ALREADY provisioned. Provisioning pushes the engine
 * once, per campaign, into its own bound Apps Script project — so a fix to the
 * sender does NOT reach live campaigns until their script is updated. This
 * script does that update in place, keeping the same scriptId, triggers, sheet
 * and authorization.
 *
 * Why it's needed now: follow-ups were sent with GmailThread.reply(), which
 * replies to the *last message's sender* — i.e. the account owner, until the
 * contact replies — so every follow-up was mailed back to the sender. The fixed
 * engine addresses the contact explicitly and threads via the Gmail API. Live
 * campaigns keep mis-sending on their 5-min trigger until re-pushed.
 *
 * Uses each campaign owner's stored Google OAuth (same tokens the app uses to
 * provision — so the script.projects scope is already granted). Rotated access
 * tokens are written back so we never strand a refreshed credential.
 *
 * Usage:
 *   node scripts/repush-apps-script.mjs --all              # dry run, every provisioned campaign
 *   node scripts/repush-apps-script.mjs <campaignId>       # dry run, one campaign
 *   node scripts/repush-apps-script.mjs --all --apply      # push to every provisioned campaign
 *   node scripts/repush-apps-script.mjs <campaignId> --apply
 * (run via:  npx dotenv -e .env.local -- node scripts/repush-apps-script.mjs ...)
 */
import { PrismaClient } from "@prisma/client";
import { google } from "googleapis";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const prisma = new PrismaClient();

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CODE = readFileSync(join(root, "apps-script/Code.gs"), "utf8");
const MANIFEST = readFileSync(join(root, "apps-script/appsscript.json"), "utf8");

/** Build a Google Apps Script client for a user, persisting rotated tokens. */
async function scriptClientForUser(userId) {
  const account = await prisma.account.findFirst({
    where: { userId, provider: "google" },
  });
  if (!account?.access_token) {
    throw new Error("No linked Google account for user " + userId);
  }
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
  );
  oauth2.setCredentials({
    access_token: account.access_token ?? undefined,
    refresh_token: account.refresh_token ?? undefined,
    expiry_date: account.expires_at ? account.expires_at * 1000 : undefined,
  });
  oauth2.on("tokens", async (tokens) => {
    await prisma.account.update({
      where: { id: account.id },
      data: {
        access_token: tokens.access_token ?? account.access_token,
        expires_at: tokens.expiry_date
          ? Math.floor(tokens.expiry_date / 1000)
          : account.expires_at,
        ...(tokens.refresh_token ? { refresh_token: tokens.refresh_token } : {}),
      },
    });
  });
  return google.script({ version: "v1", auth: oauth2 });
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const all = args.includes("--all");
  const campaignId = args.find((a) => !a.startsWith("--"));

  if (!all && !campaignId) {
    console.error(
      "Usage: node scripts/repush-apps-script.mjs (<campaignId> | --all) [--apply]",
    );
    process.exit(1);
  }

  const campaigns = await prisma.campaign.findMany({
    where: campaignId
      ? { id: campaignId }
      : { scriptId: { not: null }, spreadsheetId: { not: null } },
    select: {
      id: true,
      name: true,
      status: true,
      userId: true,
      scriptId: true,
      spreadsheetId: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const targets = campaigns.filter((c) => c.scriptId);
  const skipped = campaigns.filter((c) => !c.scriptId);
  for (const c of skipped) {
    console.log(`  [SKIP] ${c.name} (${c.id}) — not provisioned (no scriptId)`);
  }

  console.log(
    `\n${targets.length} provisioned campaign(s) to re-push` +
      (apply ? "" : "  (DRY RUN)") +
      `\n`,
  );
  if (!targets.length) {
    await prisma.$disconnect();
    return;
  }

  if (!apply) {
    for (const c of targets) {
      console.log(
        `  [WOULD PUSH] ${c.name} (${c.id}) — status=${c.status} scriptId=${c.scriptId}`,
      );
    }
    console.log(
      "\nDRY RUN — nothing pushed. Re-run with --apply to update these script projects.",
    );
    await prisma.$disconnect();
    return;
  }

  let ok = 0;
  const failures = [];
  for (const c of targets) {
    try {
      const script = await scriptClientForUser(c.userId);
      await script.projects.updateContent({
        scriptId: c.scriptId,
        requestBody: {
          files: [
            { name: "appsscript", type: "JSON", source: MANIFEST },
            { name: "Code", type: "SERVER_JS", source: CODE },
          ],
        },
      });
      console.log(`  ✅ pushed  ${c.name} (${c.id})`);
      ok++;
    } catch (e) {
      const msg = e?.message || String(e);
      console.log(`  ❌ FAILED  ${c.name} (${c.id}) — ${msg}`);
      failures.push({ id: c.id, name: c.name, msg });
    }
  }

  console.log(`\n✅ Pushed ${ok}/${targets.length}.`);
  if (failures.length) {
    console.log(`❌ ${failures.length} failed — re-run for these once resolved:`);
    for (const f of failures) console.log(`   ${f.id}  ${f.name}  (${f.msg})`);
  }
  console.log(
    "\nNote: the new engine enables the Gmail advanced service under the already-" +
      "granted mail scope, so no re-authorization is expected. If a campaign's " +
      "follow-ups start reporting FAILED with an auth error, have that sender re-run " +
      "Sheet → Campaign → Authorize.",
  );
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("ERROR:", e?.message || e);
  await prisma.$disconnect();
  process.exit(1);
});
