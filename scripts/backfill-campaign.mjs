/**
 * Backfill an existing (sheet-driven) campaign's contact state from its event
 * history so it can safely RESUME under the pull model — without re-emailing
 * anyone who already received a step.
 *
 * Why this is needed: the old ingest overwrote a contact's status to FAILED
 * whenever ANY step failed (e.g. a follow-up hit the quota), even if the
 * initial email was delivered. So the current `status` lies. This script
 * ignores status and rebuilds state from actual SENT/REPLY/BOUNCE events:
 *
 *   • replied            → REPLIED   (terminal)
 *   • bounced            → BOUNCED   (terminal)
 *   • no successful SENT → QUEUED @ step 0        (send the initial fresh)
 *   • sent up to step N  → resume at the next step (due = lastSentAt + delay),
 *                          or COMPLETED if no steps remain
 *
 * Usage:
 *   node scripts/backfill-campaign.mjs <campaignId>            # dry run (default)
 *   node scripts/backfill-campaign.mjs <campaignId> --apply    # write changes
 * (run via:  npx dotenv -e .env.local -- node scripts/backfill-campaign.mjs ...)
 */

const DAY = 86_400_000;

/**
 * Pure decision function — given a contact, its events, and the sequence steps,
 * return the Contact fields to write. Exported so it can be unit-tested.
 */
export function computeTarget(contact, events, steps, now = Date.now()) {
  const has = (t) => events.some((e) => e.type === t);
  if (has("REPLY")) return { status: "REPLIED", claimedAt: null };
  if (has("BOUNCE")) return { status: "BOUNCED", claimedAt: null };

  const sentSteps = events
    .filter((e) => e.type === "SENT")
    .map((e) => Number(e.stepOrder ?? 0));

  if (sentSteps.length === 0) {
    // Never actually delivered (only transient failures) → send it fresh.
    return { status: "QUEUED", currentStep: 0, nextSendAt: null, claimedAt: null };
  }

  const maxSent = Math.max(...sentSteps);
  const next = steps
    .filter((s) => s.stepOrder > maxSent)
    .sort((a, b) => a.stepOrder - b.stepOrder)[0];

  if (!next) {
    // Received the last step already → done.
    return { status: "COMPLETED", currentStep: maxSent, nextSendAt: null, claimedAt: null };
  }

  // Resume the follow-up. Due = last send + this step's delay (already-past =
  // due now).
  const base = contact.lastSentAt ? new Date(contact.lastSentAt).getTime() : now;
  return {
    status: "SENT",
    currentStep: next.stepOrder,
    nextSendAt: new Date(base + (Number(next.delayDays) || 0) * DAY),
    claimedAt: null,
  };
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  const campaignId = process.argv[2];
  const apply = process.argv.includes("--apply");
  if (!campaignId) {
    console.error("Usage: node scripts/backfill-campaign.mjs <campaignId> [--apply]");
    process.exit(1);
  }

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });
  if (!campaign) {
    console.error("Campaign not found:", campaignId);
    process.exit(1);
  }

  const contacts = await prisma.contact.findMany({ where: { campaignId } });
  const events = await prisma.event.findMany({
    where: { campaignId, type: { in: ["SENT", "REPLY", "BOUNCE"] }, contactId: { not: null } },
    select: { contactId: true, type: true, stepOrder: true },
  });
  const byContact = new Map();
  for (const e of events) {
    if (!byContact.has(e.contactId)) byContact.set(e.contactId, []);
    byContact.get(e.contactId).push(e);
  }

  const now = Date.now();
  const plan = [];
  const tally = {};
  for (const c of contacts) {
    const t = computeTarget(c, byContact.get(c.id) ?? [], campaign.steps, now);
    const changed =
      c.status !== t.status ||
      (t.currentStep !== undefined && c.currentStep !== t.currentStep);
    tally[t.status] = (tally[t.status] || 0) + 1;
    if (changed) plan.push({ id: c.id, email: c.email, from: c.status, to: t });
  }

  console.log(`Campaign: ${campaign.name} (${campaignId})`);
  console.log(`Contacts: ${contacts.length}  ·  changing: ${plan.length}`);
  console.log("Resulting state distribution:", tally);
  console.log(
    "Sample changes:",
    plan.slice(0, 8).map((p) => `${p.email}: ${p.from} → ${p.to.status}@${p.to.currentStep ?? "-"}`),
  );

  if (!apply) {
    console.log("\nDRY RUN — no changes written. Re-run with --apply to persist.");
    await prisma.$disconnect();
    return;
  }

  let done = 0;
  for (const p of plan) {
    await prisma.contact.update({ where: { id: p.id }, data: p.to });
    done++;
  }
  console.log(`\n✅ Applied ${done} contact updates.`);
  await prisma.$disconnect();
}

// Run only when invoked directly (not when imported by the test).
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main();
}
