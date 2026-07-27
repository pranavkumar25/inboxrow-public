/**
 * Find (and optionally trash) the ORPHAN campaign Sheets left in the sender's
 * Google Drive by the old double-provision bug. Each orphan carries its own
 * bound Apps Script + 5-minute triggers, all sending the same contacts — the
 * root cause of the duplicate mail. Trashing a Sheet removes its bound script
 * and triggers, neutralizing the orphan. The one recorded on the campaign
 * (campaign.spreadsheetId) is always KEPT.
 *
 * Uses the sender's own Google OAuth (drive.file scope covers app-created
 * files). Trash is recoverable from Drive's Trash for 30 days.
 *
 * Usage:
 *   node scripts/cleanup-orphan-sheets.mjs <campaignId>           # dry run (list)
 *   node scripts/cleanup-orphan-sheets.mjs <campaignId> --trash   # trash orphans
 * (run via:  npx dotenv -e .env.local -- node scripts/cleanup-orphan-sheets.mjs ...)
 */
import { PrismaClient } from "@prisma/client";
import { google } from "googleapis";

const prisma = new PrismaClient();

async function driveForUser(userId) {
  const account = await prisma.account.findFirst({
    where: { userId, provider: "google" },
  });
  if (!account?.access_token) throw new Error("No linked Google account for user " + userId);
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
  );
  oauth2.setCredentials({
    access_token: account.access_token ?? undefined,
    refresh_token: account.refresh_token ?? undefined,
    expiry_date: account.expires_at ? account.expires_at * 1000 : undefined,
  });
  return google.drive({ version: "v3", auth: oauth2 });
}

async function listSheets(drive, title) {
  const q =
    `name = '${title.replace(/'/g, "\\'")}' ` +
    `and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const files = [];
  let pageToken;
  do {
    const res = await drive.files.list({
      q,
      spaces: "drive",
      fields: "nextPageToken, files(id, name, createdTime)",
      pageToken,
      pageSize: 100,
    });
    files.push(...(res.data.files ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);
  return files;
}

async function main() {
  const campaignId = process.argv[2];
  const trash = process.argv.includes("--trash");
  if (!campaignId) {
    console.error("Usage: node scripts/cleanup-orphan-sheets.mjs <campaignId> [--trash]");
    process.exit(1);
  }

  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) {
    console.error("Campaign not found:", campaignId);
    process.exit(1);
  }
  const title = `Campaign — ${campaign.name}`;
  const drive = await driveForUser(campaign.userId);
  const sheets = await listSheets(drive, title);

  console.log(`Campaign: ${campaign.name} (${campaignId})`);
  console.log(`Recorded (KEEP) spreadsheetId: ${campaign.spreadsheetId ?? "(none)"}`);
  console.log(`Found ${sheets.length} Sheet(s) titled "${title}":`);
  for (const f of sheets) {
    const role = f.id === campaign.spreadsheetId ? "KEEP  " : "ORPHAN";
    console.log(`  [${role}] ${f.id}  created ${f.createdTime}`);
  }

  const orphans = sheets.filter((f) => f.id !== campaign.spreadsheetId);

  // Safety: never proceed to trash if the recorded sheet isn't among the results
  // (a rename could otherwise make us trash the real one).
  const recordedPresent = sheets.some((f) => f.id === campaign.spreadsheetId);
  if (!recordedPresent && campaign.spreadsheetId) {
    console.log(
      `\n⚠️  The recorded sheet (${campaign.spreadsheetId}) was NOT found by title — ` +
        `it may have been renamed. Refusing to trash anything. Investigate manually.`,
    );
    await prisma.$disconnect();
    return;
  }

  console.log(`\nOrphans to trash: ${orphans.length}`);
  if (!orphans.length) {
    await prisma.$disconnect();
    return;
  }
  if (!trash) {
    console.log("DRY RUN — nothing trashed. Re-run with --trash to move orphans to Drive Trash.");
    await prisma.$disconnect();
    return;
  }

  let done = 0;
  for (const f of orphans) {
    await drive.files.update({ fileId: f.id, requestBody: { trashed: true } });
    console.log(`  🗑️  trashed ${f.id}`);
    done++;
  }
  console.log(`\n✅ Trashed ${done} orphan Sheet(s) (recoverable from Drive Trash).`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("ERROR:", e.message || e);
  await prisma.$disconnect();
  process.exit(1);
});
