/**
 * Find contacts whose FOLLOW-UP steps were mis-delivered by the reply-to-self
 * bug, and (optionally) re-queue them so the contact finally receives the
 * follow-up(s) — now that the engine sends to the contact instead of the owner.
 *
 * Every follow-up (a SENT event with stepOrder > 0) went to the account owner,
 * never to the contact, in every version of the engine. So a mis-delivered
 * touch == any stepOrder>0 SENT event.
 *
 * Who we DO NOT touch (they exited on the INITIAL email, which they DID get):
 *   REPLIED / BOUNCED / UNSUBSCRIBED.
 * Everyone else with a mis-sent follow-up is repairable: COMPLETED (ran the
 * whole sequence to the void), FAILED, or still mid-sequence.
 *
 * Re-queue policies (‑‑apply only):
 *   earliest (default) — re-send from the FIRST missed follow-up step; the
 *                        engine then continues the rest with their delays, so
 *                        the contact receives the full follow-up sequence.
 *   last               — re-send ONLY the most recent missed step (one touch).
 * Re-queued contacts are paced by the normal send window + daily caps, keep
 * their original thread, and are never re-sent the initial email.
 *
 * Usage:
 *   node scripts/missed-followups.mjs --all                       # dry run, all campaigns
 *   node scripts/missed-followups.mjs <campaignId>                # dry run, one campaign
 *   node scripts/missed-followups.mjs <campaignId> --apply                 # re-queue (earliest)
 *   node scripts/missed-followups.mjs <campaignId> --apply --policy=last   # re-queue last step only
 * (run via:  npx dotenv -e .env.local -- node scripts/missed-followups.mjs ...)
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Contacts in these states exited on the initial email — leave them alone.
const LEAVE_ALONE = new Set(["REPLIED", "BOUNCED", "UNSUBSCRIBED"]);

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const all = args.includes("--all");
  const policyArg = args.find((a) => a.startsWith("--policy="));
  const policy = policyArg ? policyArg.split("=")[1] : "earliest";
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? parseInt(limitArg.split("=")[1], 10) : Infinity;
  // Idempotency guard: a contact with a follow-up SENT at/after this time has
  // already been correctly re-delivered (by an earlier repair run) — skip it so
  // we never send the same follow-up twice.
  const raArg = args.find((a) => a.startsWith("--repaired-after="));
  const repairedAfter = raArg ? new Date(raArg.split("=")[1]) : null;
  if (repairedAfter && isNaN(repairedAfter.getTime())) {
    console.error(`Invalid --repaired-after (expected ISO date): ${raArg}`);
    process.exit(1);
  }
  const campaignId = args.find((a) => !a.startsWith("--"));

  if (!all && !campaignId) {
    console.error("Usage: node scripts/missed-followups.mjs (<campaignId> | --all) [--apply] [--policy=earliest|last]");
    process.exit(1);
  }
  if (!["earliest", "last"].includes(policy)) {
    console.error(`Unknown --policy=${policy} (expected 'earliest' or 'last')`);
    process.exit(1);
  }

  const campaigns = await prisma.campaign.findMany({
    where: campaignId ? { id: campaignId } : { scriptId: { not: null } },
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: "asc" },
  });

  let totalRepairable = 0;
  let totalTouches = 0;
  let totalLeaveAlone = 0;
  let totalAlreadyRepaired = 0;
  const plan = []; // { contactId, email, campaignName, steps:[], status, targetStep }

  for (const camp of campaigns) {
    // All mis-delivered follow-up touches for this campaign.
    const events = await prisma.event.findMany({
      where: { campaignId: camp.id, type: "SENT", stepOrder: { gt: 0 } },
      select: { contactId: true, stepOrder: true, createdAt: true },
    });
    if (!events.length) continue;

    const stepsByContact = new Map(); // contactId -> Set(stepOrder)
    const repairedContacts = new Set(); // contactId already re-delivered post-fix
    for (const e of events) {
      if (!e.contactId) continue;
      if (!stepsByContact.has(e.contactId)) stepsByContact.set(e.contactId, new Set());
      stepsByContact.get(e.contactId).add(Number(e.stepOrder));
      if (repairedAfter && e.createdAt >= repairedAfter) repairedContacts.add(e.contactId);
    }

    const contacts = await prisma.contact.findMany({
      where: { id: { in: [...stepsByContact.keys()] } },
      select: { id: true, email: true, status: true, currentStep: true },
    });
    const byId = new Map(contacts.map((c) => [c.id, c]));

    let campRepairable = 0;
    let campLeaveAlone = 0;
    let campAlreadyRepaired = 0;
    for (const [contactId, stepSet] of stepsByContact) {
      const c = byId.get(contactId);
      if (!c) continue;
      const steps = [...stepSet].sort((a, b) => a - b);
      if (repairedContacts.has(contactId)) {
        campAlreadyRepaired++;
        continue;
      }
      if (LEAVE_ALONE.has(c.status)) {
        campLeaveAlone++;
        continue;
      }
      const targetStep = policy === "last" ? steps[steps.length - 1] : steps[0];
      plan.push({
        contactId,
        email: c.email,
        campaignName: camp.name,
        status: c.status,
        steps,
        targetStep,
      });
      campRepairable++;
      totalTouches += steps.length;
    }

    totalRepairable += campRepairable;
    totalLeaveAlone += campLeaveAlone;
    totalAlreadyRepaired += campAlreadyRepaired;
    console.log(
      `\n${camp.name} (${camp.id}) — status=${camp.status}\n` +
        `  repairable contacts: ${campRepairable}   leave-alone (replied/bounced/unsub): ${campLeaveAlone}` +
        (repairedAfter ? `   already re-delivered (skipped): ${campAlreadyRepaired}` : ""),
    );
    // Show a sample so the list is reviewable without flooding.
    const sample = plan.filter((p) => p.campaignName === camp.name).slice(0, 8);
    for (const p of sample) {
      console.log(
        `    ${p.email}  missed steps [${p.steps.join(", ")}]  now=${p.status}  → re-queue step ${p.targetStep}`,
      );
    }
    if (campRepairable > sample.length) console.log(`    … and ${campRepairable - sample.length} more`);
  }

  console.log(
    `\n──────── SUMMARY ────────\n` +
      `Repairable contacts:      ${totalRepairable}\n` +
      `Missed follow-up touches: ${totalTouches}\n` +
      `Left alone (replied/bounced/unsub): ${totalLeaveAlone}\n` +
      (repairedAfter ? `Already re-delivered post-fix (skipped): ${totalAlreadyRepaired}\n` : "") +
      `Policy: ${policy}  (${policy === "earliest" ? "re-send full follow-up sequence from first missed step" : "re-send only the most recent missed step"})`,
  );

  if (!apply) {
    console.log(
      `\nDRY RUN — nothing changed. To re-queue: add --apply (and optionally --policy=last).`,
    );
    await prisma.$disconnect();
    return;
  }

  const now = new Date();
  const toApply = Number.isFinite(limit) ? plan.slice(0, limit) : plan;
  if (toApply.length < plan.length) {
    console.log(`\n--limit=${limit} → re-queuing only the first ${toApply.length} of ${plan.length}.`);
  }
  let done = 0;
  for (const p of toApply) {
    await prisma.contact.update({
      where: { id: p.contactId },
      data: {
        status: "SENT", // non-terminal → next-batch will pick it up; initial never re-sent
        currentStep: p.targetStep,
        nextSendAt: now,
        claimedAt: null,
      },
    });
    done++;
  }
  console.log(`\n✅ Re-queued ${done} contact(s). They will send on the next trigger, paced by the send window + daily caps.`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("ERROR:", e?.message || e);
  await prisma.$disconnect();
  process.exit(1);
});
