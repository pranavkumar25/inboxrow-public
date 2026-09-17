/**
 * Report the backlog of campaign Google artifacts (Apps Script projects, and
 * Sheets on older campaigns) still sitting in senders' Drives.
 *
 * The daily cleanup cron deletes these once a campaign has been COMPLETED for
 * RESOURCE_CLEANUP_GRACE_DAYS. If CRON_SECRET was never set, that cron has been
 * returning 401 on every run and nothing was ever reclaimed — this script shows
 * what accumulated, grouped by the sender whose Drive holds it.
 *
 * Read-only: it inspects the database and deletes nothing. The cron reclaims the
 * backlog on its own once it can authenticate; this is for knowing the size of
 * the problem first.
 *
 * Usage:
 *   npm run audit:artifacts
 *   npx dotenv -e .env.local -- node scripts/audit-campaign-artifacts.mjs
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const GRACE_DAYS = Number(process.env.RESOURCE_CLEANUP_GRACE_DAYS ?? "7");
const cutoff = new Date(Date.now() - GRACE_DAYS * 86_400_000);

const holdsArtifacts = {
  OR: [{ spreadsheetId: { not: null } }, { scriptId: { not: null } }],
};

const [overdue, waiting, live, cleaned] = await Promise.all([
  // What the cron should already have deleted.
  prisma.campaign.findMany({
    where: {
      status: "COMPLETED",
      resourcesDeletedAt: null,
      updatedAt: { lt: cutoff },
      ...holdsArtifacts,
    },
    select: {
      id: true,
      name: true,
      updatedAt: true,
      spreadsheetId: true,
      scriptId: true,
      createdBy: { select: { email: true } },
      organization: { select: { name: true } },
    },
    orderBy: { updatedAt: "asc" },
  }),
  // Completed but still inside the grace window — correctly untouched.
  prisma.campaign.count({
    where: {
      status: "COMPLETED",
      resourcesDeletedAt: null,
      updatedAt: { gte: cutoff },
      ...holdsArtifacts,
    },
  }),
  // Still running, so their artifacts are in use.
  prisma.campaign.count({
    where: { status: { in: ["ACTIVE", "PAUSED", "PROVISIONING"] }, ...holdsArtifacts },
  }),
  prisma.campaign.count({ where: { resourcesDeletedAt: { not: null } } }),
]);

console.log(`Grace period: ${GRACE_DAYS} days (completed before ${cutoff.toISOString().slice(0, 10)})\n`);

if (overdue.length === 0) {
  console.log("✓ No overdue artifacts — nothing the cron should have reclaimed is left behind.");
} else {
  console.log(`⚠  ${overdue.length} campaign(s) still hold Google artifacts past the grace period:\n`);

  const bySender = new Map();
  for (const c of overdue) {
    const who = c.createdBy?.email ?? "(no sender assigned)";
    if (!bySender.has(who)) bySender.set(who, []);
    bySender.get(who).push(c);
  }

  for (const [sender, campaigns] of bySender) {
    console.log(`  ${sender}  — ${campaigns.length} campaign(s) in this Drive`);
    for (const c of campaigns) {
      const days = Math.floor((Date.now() - c.updatedAt.getTime()) / 86_400_000);
      const kinds = [
        c.scriptId ? `script ${c.scriptId}` : null,
        c.spreadsheetId ? `sheet ${c.spreadsheetId}` : null,
      ].filter(Boolean).join(", ");
      console.log(`     • ${c.name} — completed ${days}d ago — ${kinds}`);
      console.log(`       org: ${c.organization.name}  campaign: ${c.id}`);
    }
    console.log("");
  }

  console.log("These are inert — an Apps Script only sends while its campaign has");
  console.log("due contacts, and a completed campaign has none. They are clutter in");
  console.log("the sender's Drive, not active senders.\n");
  console.log("The cleanup cron reclaims up to 25 per daily run once CRON_SECRET is");
  console.log(`set, so this backlog clears in about ${Math.ceil(overdue.length / 25)} day(s).`);
}

console.log(`\nAlso: ${waiting} completed within the grace window (correctly kept), ` +
  `${live} still running, ${cleaned} already reclaimed.`);

await prisma.$disconnect();
