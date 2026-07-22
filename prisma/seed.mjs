/**
 * Idempotent demo-data seed. Seeds each ORGANIZATION (the tenant) with sample
 * audience / segments / templates so those pages look alive. Run: pnpm db:seed
 *
 * Safe to re-run: tags & subscribers upsert by unique key; segments & templates
 * are only created when the org has none yet.
 */
import { PrismaClient } from "@prisma/client";

// Seeds are a one-off admin task — use the direct (non-pooled) connection.
const datasourceUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const prisma = new PrismaClient(
  datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : undefined,
);
const DAY = 86_400_000;
const now = Date.now();

const FIRST = ["Ada","Liam","Maya","Noah","Priya","Ethan","Sofia","Kai","Elena","Omar","Hana","Lucas","Aria","Diego","Mei","Jonas","Zara","Theo","Ines","Marcus","Yuki","Pablo","Nina","Sam"];
const LAST = ["Lovelace","Carter","Singh","Bennett","Patel","Morales","Rossi","Tanaka","Vasquez","Haddad","Kim","Müller","Novak","Costa","Chen","Berg","Ahmed","Laurent","Silva","Reed","Sato","Gómez","Petrov","Lee"];
const COMPANIES = ["Northwind","Acme Co","Lumen Labs","Vertex","Brightside","Caldera","Monogram","Helio","Tidal","Forge","Onyx"];
const COUNTRIES = ["United States","United Kingdom","India","Germany","Canada","Spain","Japan","Brazil","France","Australia"];
const SOURCES = ["Signup form","CSV import","API","Landing page","Checkout","Webinar"];
const TAG_POOL = ["VIP","Newsletter","Trial","Customer","Lead","Webinar","Beta","Churned"];
const STATUS_CYCLE = ["SUBSCRIBED","SUBSCRIBED","SUBSCRIBED","SUBSCRIBED","PENDING","SUBSCRIBED","UNSUBSCRIBED","SUBSCRIBED","BOUNCED","SUBSCRIBED","SUBSCRIBED","CLEANED"];

const TAGS = [
  { name: "VIP", tone: "accent" },
  { name: "Newsletter", tone: "info" },
  { name: "Trial", tone: "warning" },
  { name: "Customer", tone: "success" },
  { name: "Lead", tone: "neutral" },
  { name: "Webinar", tone: "info" },
  { name: "Beta", tone: "accent" },
  { name: "Churned", tone: "danger" },
];

const SEGMENTS = [
  { name: "Highly engaged", description: "Opened or clicked in the last 30 days", match: "ANY", conditions: [{ field: "Last opened", op: "is within", value: "30 days" }, { field: "Last clicked", op: "is within", value: "30 days" }] },
  { name: "VIP customers", description: "Tagged VIP with 5+ clicks", match: "ALL", conditions: [{ field: "Tag", op: "is", value: "VIP" }, { field: "Total clicks", op: "is at least", value: "5" }] },
  { name: "Dormant 90 days", description: "No opens in the last 90 days", match: "ALL", conditions: [{ field: "Last opened", op: "is before", value: "90 days" }] },
  { name: "Trial — not converted", description: "On trial, no purchase", match: "ALL", conditions: [{ field: "Tag", op: "is", value: "Trial" }, { field: "Tag", op: "is not", value: "Customer" }] },
  { name: "North America", description: "Contacts in the US & Canada", match: "ANY", conditions: [{ field: "Country", op: "is", value: "United States" }, { field: "Country", op: "is", value: "Canada" }] },
  { name: "New this month", description: "Joined in the last 30 days", match: "ALL", conditions: [{ field: "Subscribed", op: "is within", value: "30 days" }] },
];

const TEMPLATES = [
  { name: "Minimal Newsletter", category: "Newsletter", description: "Clean single-column digest", usageCount: 142, gradient: "from-indigo-500 to-violet-500" },
  { name: "Flash Sale", category: "Promotion", description: "Bold hero + countdown", usageCount: 98, gradient: "from-rose-500 to-orange-500" },
  { name: "Warm Welcome", category: "Welcome", description: "Friendly onboarding intro", usageCount: 211, gradient: "from-emerald-500 to-teal-500" },
  { name: "Product Launch", category: "Announcement", description: "Feature spotlight grid", usageCount: 76, gradient: "from-sky-500 to-indigo-500" },
  { name: "Event Invite", category: "Event", description: "RSVP with agenda", usageCount: 54, gradient: "from-amber-500 to-rose-500" },
  { name: "Order Receipt", category: "Transactional", description: "Itemized confirmation", usageCount: 320, gradient: "from-slate-500 to-slate-700" },
  { name: "Weekly Digest", category: "Newsletter", description: "Multi-story roundup", usageCount: 134, gradient: "from-violet-500 to-fuchsia-500" },
  { name: "We Miss You", category: "Promotion", description: "Win-back with incentive", usageCount: 41, gradient: "from-cyan-500 to-blue-500" },
];

async function seedOrg(org) {
  const organizationId = org.id;

  // Tags
  for (const t of TAGS) {
    await prisma.tag.upsert({
      where: { organizationId_name: { organizationId, name: t.name } },
      create: { organizationId, name: t.name, tone: t.tone },
      update: { tone: t.tone },
    });
  }

  // Subscribers
  for (let i = 0; i < FIRST.length; i++) {
    const first = FIRST[i];
    const last = LAST[i % LAST.length];
    const status = STATUS_CYCLE[i % STATUS_CYCLE.length];
    const opens = status === "SUBSCRIBED" ? ((i * 7) % 40) + 3 : (i * 2) % 6;
    const clicks = Math.max(0, Math.round(opens * 0.32) - (i % 3));
    const rating = Math.max(1, Math.min(5, Math.round(opens / 9) + 1));
    const company = COMPANIES[i % COMPANIES.length];
    const email = `${first.toLowerCase()}.${last.toLowerCase()}@${company.toLowerCase().replace(/[^a-z]/g, "")}.com`;
    const tagNames = [TAG_POOL[i % TAG_POOL.length], ...(i % 3 === 0 ? [TAG_POOL[(i + 3) % TAG_POOL.length]] : [])];
    const tagConnect = tagNames.map((name) => ({
      where: { organizationId_name: { organizationId, name } },
      create: { organizationId, name },
    }));

    await prisma.subscriber.upsert({
      where: { organizationId_email: { organizationId, email } },
      create: {
        organizationId, email, firstName: first, lastName: last, company,
        country: COUNTRIES[i % COUNTRIES.length], status, rating, opens, clicks,
        source: SOURCES[i % SOURCES.length],
        subscribedAt: new Date(now - (((i * 13) % 180) + 2) * DAY),
        lastActivityAt: new Date(now - ((i * 3) % 28) * DAY),
        tags: { connectOrCreate: tagConnect },
      },
      update: {
        firstName: first, lastName: last, company, status, rating, opens, clicks,
        tags: { connectOrCreate: tagConnect },
      },
    });
  }

  if ((await prisma.segment.count({ where: { organizationId } })) === 0) {
    for (const s of SEGMENTS) {
      await prisma.segment.create({
        data: { organizationId, name: s.name, description: s.description, match: s.match, conditions: s.conditions },
      });
    }
  }

  if ((await prisma.template.count({ where: { organizationId } })) === 0) {
    for (const t of TEMPLATES) {
      await prisma.template.create({
        data: {
          organizationId, name: t.name, category: t.category, description: t.description,
          subject: `${t.name} — your update`,
          bodyHtml: `<h1>${t.name}</h1><p>Hi {{firstName}},</p><p>${t.description}.</p>`,
          gradient: t.gradient, usageCount: t.usageCount,
        },
      });
    }
  }
}

async function main() {
  const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
  if (orgs.length === 0) {
    console.log("No organizations found — sign up and create an organization, then re-run the seed.");
    return;
  }
  for (const org of orgs) {
    await seedOrg(org);
    console.log(`Seeded demo data for ${org.name ?? org.id}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
