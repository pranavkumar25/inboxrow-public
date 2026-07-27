import {
  Prisma,
  type SubscriberStatus,
  type ContactStatus,
} from "@prisma/client";
import { prisma } from "@/server/db";
import type {
  Subscriber,
  AudienceStats,
} from "@/data/subscribers";
import type { TagItem, TagTone } from "@/data/tags";
import type { Segment, SegmentCondition } from "@/data/segments";

const DAY = 86_400_000;

type SubscriberWithTags = Prisma.SubscriberGetPayload<{
  include: { tags: { select: { name: true } } };
}>;

/** Coerce a stored `fields` JSON blob into a flat, non-empty string map. */
function normalizeFields(
  raw: Prisma.JsonValue | null | undefined,
): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v == null) continue;
    const str = String(v).trim();
    if (str) out[k] = str;
  }
  return out;
}

/** DB row → UI view-model. */
export function toSubscriberView(s: SubscriberWithTags): Subscriber {
  return {
    id: s.id,
    email: s.email,
    firstName: s.firstName ?? "",
    lastName: s.lastName ?? "",
    company: s.company ?? "",
    country: s.country ?? "",
    status: s.status,
    rating: s.rating,
    opens: s.opens,
    clicks: s.clicks,
    tags: s.tags.map((t) => t.name),
    source: s.source,
    fields: normalizeFields(s.fields),
    subscribedAt: s.subscribedAt.toISOString(),
    lastActivityAt: s.lastActivityAt.toISOString(),
  };
}

export async function listSubscribers(organizationId: string): Promise<Subscriber[]> {
  const rows = await prisma.subscriber.findMany({
    where: { organizationId },
    include: { tags: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toSubscriberView);
}

export async function getSubscriber(
  organizationId: string,
  id: string,
): Promise<Subscriber | null> {
  const row = await prisma.subscriber.findFirst({
    where: { id, organizationId },
    include: { tags: { select: { name: true } } },
  });
  return row ? toSubscriberView(row) : null;
}

export async function audienceStats(organizationId: string): Promise<AudienceStats> {
  const [grouped, totals, recent] = await Promise.all([
    prisma.subscriber.groupBy({
      by: ["status"],
      where: { organizationId },
      _count: { _all: true },
    }),
    prisma.subscriber.aggregate({
      where: { organizationId },
      _count: { _all: true },
      _sum: { opens: true, clicks: true },
    }),
    prisma.subscriber.count({
      where: { organizationId, subscribedAt: { gte: new Date(Date.now() - 30 * DAY) } },
    }),
  ]);

  const by = (s: SubscriberStatus) =>
    grouped.find((g) => g.status === s)?._count._all ?? 0;

  const total = totals._count._all;
  const opens = totals._sum.opens ?? 0;
  const clicks = totals._sum.clicks ?? 0;
  const prior = Math.max(0, total - recent);

  return {
    total,
    subscribed: by("SUBSCRIBED"),
    unsubscribed: by("UNSUBSCRIBED"),
    pending: by("PENDING"),
    bounced: by("BOUNCED") + by("CLEANED"),
    // Coarse audience-wide engagement: opens/clicks per subscriber, as a %.
    avgOpenRate: total ? Math.round((opens / total) * 10) / 10 : 0,
    avgClickRate: total ? Math.round((clicks / total) * 10) / 10 : 0,
    growthLast30: prior ? Math.round((recent / prior) * 1000) / 10 : 0,
  };
}

// ─── Tags ───────────────────────────────────────────────────────────────
export async function listTags(organizationId: string): Promise<TagItem[]> {
  const rows = await prisma.tag.findMany({
    where: { organizationId },
    include: { _count: { select: { subscribers: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    count: t._count.subscribers,
    tone: (t.tone as TagTone) ?? "neutral",
    createdAt: t.createdAt.toISOString(),
  }));
}

// ─── Segments ─────────────────────────────────────────────────────────────
function parseLeadingInt(v: string): number | null {
  const m = v.match(/-?\d+/);
  return m ? parseInt(m[0], 10) : null;
}

/**
 * Translate a single segment condition into a Prisma where fragment.
 * Returns null when the condition can't be expressed (it is then ignored).
 */
function conditionToWhere(
  c: SegmentCondition,
): Prisma.SubscriberWhereInput | null {
  const v = (c.value ?? "").trim();
  const num = parseLeadingInt(v);
  const days = parseLeadingInt(v);
  const sinceDays = (n: number) => new Date(Date.now() - n * DAY);

  switch (c.field) {
    case "Tag":
      if (c.op === "is not") return { tags: { none: { name: v } } };
      return { tags: { some: { name: v } } };
    case "Country":
      if (c.op === "is not") return { NOT: { country: v } };
      if (c.op === "contains") return { country: { contains: v, mode: "insensitive" } };
      return { country: v };
    case "Source":
      if (c.op === "is not") return { NOT: { source: v } };
      return { source: v };
    case "Company":
      if (c.op === "contains") return { company: { contains: v, mode: "insensitive" } };
      return { company: v };
    case "Total opens":
      if (num == null) return null;
      if (c.op === "is at least") return { opens: { gte: num } };
      if (c.op === "is at most") return { opens: { lte: num } };
      return { opens: num };
    case "Total clicks":
      if (num == null) return null;
      if (c.op === "is at least") return { clicks: { gte: num } };
      if (c.op === "is at most") return { clicks: { lte: num } };
      return { clicks: num };
    case "Subscribed":
      if (days == null) return null;
      if (c.op === "is before") return { subscribedAt: { lt: sinceDays(days) } };
      return { subscribedAt: { gte: sinceDays(days) } };
    case "Last opened":
    case "Last clicked":
      // Approximated by overall last activity (no per-channel timestamp yet).
      if (days == null) return null;
      if (c.op === "is before")
        return { lastActivityAt: { lt: sinceDays(days) } };
      return { lastActivityAt: { gte: sinceDays(days) } };
    default:
      return null;
  }
}

export function segmentWhere(
  organizationId: string,
  match: "all" | "any",
  conditions: SegmentCondition[],
): Prisma.SubscriberWhereInput {
  const clauses = conditions
    .map(conditionToWhere)
    .filter((w): w is Prisma.SubscriberWhereInput => w !== null);
  if (clauses.length === 0) return { organizationId };
  return match === "any" ? { organizationId, OR: clauses } : { organizationId, AND: clauses };
}

export async function evaluateSegmentCount(
  organizationId: string,
  match: "all" | "any",
  conditions: SegmentCondition[],
): Promise<number> {
  return prisma.subscriber.count({
    where: segmentWhere(organizationId, match, conditions),
  });
}

export async function listSegments(organizationId: string): Promise<Segment[]> {
  const rows = await prisma.segment.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
  });
  const counts = await Promise.all(
    rows.map((r) =>
      evaluateSegmentCount(
        organizationId,
        r.match === "ANY" ? "any" : "all",
        (r.conditions as SegmentCondition[] | null) ?? [],
      ),
    ),
  );
  return rows.map((r, i) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    count: counts[i],
    match: r.match === "ANY" ? "any" : "all",
    conditions: (r.conditions as SegmentCondition[] | null) ?? [],
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/** One segment (scoped to the org) with its live matching count. */
export async function getSegment(
  organizationId: string,
  id: string,
): Promise<Segment | null> {
  const r = await prisma.segment.findFirst({ where: { id, organizationId } });
  if (!r) return null;
  const match = r.match === "ANY" ? "any" : "all";
  const conditions = (r.conditions as SegmentCondition[] | null) ?? [];
  const count = await evaluateSegmentCount(organizationId, match, conditions);
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    count,
    match,
    conditions,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** The subscribers currently matching a segment's conditions. */
export async function listSegmentMembers(
  organizationId: string,
  id: string,
): Promise<Subscriber[]> {
  const seg = await prisma.segment.findFirst({ where: { id, organizationId } });
  if (!seg) return [];
  const match = seg.match === "ANY" ? "any" : "all";
  const conditions = (seg.conditions as SegmentCondition[] | null) ?? [];
  const rows = await prisma.subscriber.findMany({
    where: segmentWhere(organizationId, match, conditions),
    include: { tags: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toSubscriberView);
}

// ─── Shared write path (import + public forms) ──────────────────────────────
export type SubscriberInput = {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  country?: string | null;
  source?: string;
  fields?: Record<string, string> | null; // extra CSV columns, keyed by header
};

/** Drop empty values so we never persist blank custom fields. */
function cleanFields(
  fields: Record<string, string> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    const key = k.trim();
    const val = (v ?? "").trim();
    if (key && val) out[key] = val;
  }
  return out;
}

/**
 * Create or update a subscriber by (organizationId, email), optionally attaching a tag.
 * Returns whether the row was newly created. Shared by CSV import and the
 * public form-submission endpoint so the dedupe/tagging rules never drift.
 */
export async function upsertSubscriber(
  organizationId: string,
  input: SubscriberInput,
  tagName?: string | null,
): Promise<{ created: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!email) return { created: false };

  const tagConnect = tagName?.trim()
    ? {
        connectOrCreate: {
          where: { organizationId_name: { organizationId, name: tagName.trim() } },
          create: { organizationId, name: tagName.trim() },
        },
      }
    : undefined;

  const incomingFields = cleanFields(input.fields);
  const hasIncomingFields = Object.keys(incomingFields).length > 0;

  const existing = await prisma.subscriber.findUnique({
    where: { organizationId_email: { organizationId, email } },
    select: { id: true, fields: true },
  });

  if (existing) {
    // Merge new columns on top of what's already stored — re-imports enrich a
    // contact instead of wiping fields the newer CSV happens to omit.
    const merged = { ...normalizeFields(existing.fields), ...incomingFields };
    await prisma.subscriber.update({
      where: { id: existing.id },
      data: {
        firstName: input.firstName ?? undefined,
        lastName: input.lastName ?? undefined,
        company: input.company ?? undefined,
        country: input.country ?? undefined,
        ...(Object.keys(merged).length > 0
          ? { fields: merged as Prisma.InputJsonValue }
          : {}),
        ...(tagConnect ? { tags: tagConnect } : {}),
      },
    });
    return { created: false };
  }

  await prisma.subscriber.create({
    data: {
      organizationId,
      email,
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      company: input.company ?? null,
      country: input.country ?? null,
      source: input.source ?? "Manual",
      ...(hasIncomingFields
        ? { fields: incomingFields as Prisma.InputJsonValue }
        : {}),
      ...(tagConnect ? { tags: tagConnect } : {}),
    },
  });
  return { created: true };
}

// ─── Audience ⇄ campaign recipients (Contacts) ──────────────────────────────
// The audience is the people you've actually emailed. Campaign recipients live
// in the Contact table; here we fold them (deduped by email) into Subscriber so
// tags, segments, imports, and engagement all sit on one list.

// Merge fields carry the rendered email bodies/subjects used by the sender
// (keys like __body, email_1_subject). Those aren't audience attributes — keep
// only the human-meaningful columns (jobTitle, city, …).
const DROP_FIELD_KEY = /^__|^email_\d+_(body|subject)$/i;

function humanizeLabel(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : key;
}

/** Keep only human-meaningful merge fields from a Contact.fields blob. */
export function contactFieldsToAudience(
  raw: Prisma.JsonValue | null | undefined,
): Record<string, string> {
  const src = normalizeFields(raw);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(src)) {
    if (DROP_FIELD_KEY.test(k)) continue;
    if (v.length > 120) continue; // body-length blob, not an attribute
    if (/<[a-z!/][\s\S]*>/i.test(v)) continue; // contains HTML markup
    out[humanizeLabel(k)] = v;
  }
  return out;
}

const REACHED: ContactStatus[] = ["SENT", "OPENED", "CLICKED", "REPLIED"];

/**
 * Collapse a person's per-campaign outreach into one audience status. Real
 * engagement (an open or click) proves the email was delivered, so it wins
 * over a later FAILED/BOUNCED status on a follow-up step.
 */
function deriveStatus(
  statuses: Set<ContactStatus>,
  opens: number,
  clicks: number,
): SubscriberStatus {
  if (opens > 0 || clicks > 0 || REACHED.some((s) => statuses.has(s)))
    return "SUBSCRIBED";
  if (statuses.has("BOUNCED")) return "BOUNCED";
  if (statuses.has("UNSUBSCRIBED")) return "UNSUBSCRIBED";
  if (statuses.has("FAILED")) return "CLEANED"; // undeliverable, no engagement
  return "PENDING"; // only queued so far
}

function deriveRating(
  statuses: Set<ContactStatus>,
  opens: number,
  clicks: number,
): number {
  if (statuses.has("REPLIED")) return 5;
  if (clicks > 0) return 4;
  if (opens > 0) return 3;
  if (REACHED.some((s) => statuses.has(s))) return 2;
  return 1;
}

type PersonAgg = {
  firstName: string;
  lastName: string;
  company: string;
  fields: Record<string, string>;
  statuses: Set<ContactStatus>;
  opens: number;
  clicks: number;
  source: string;
  sourceAt: number; // ms; most-recent campaign wins as the source label
  firstAt: Date;
  lastActivityAt: Date;
};

/**
 * Rebuild the audience from every campaign recipient. Authoritative for
 * identity + engagement (opens/clicks recomputed from Events), while merging
 * any CSV-added custom fields and respecting a manual unsubscribe.
 *
 * `prune` deletes audience rows that aren't campaign recipients — used by the
 * one-time backfill to clear demo/seed data, off for routine re-syncs.
 */
export async function syncAudienceFromCampaigns(
  organizationId: string,
  opts: { prune?: boolean } = {},
): Promise<{ upserted: number; removed: number }> {
  const [contacts, engagement, campaigns] = await Promise.all([
    prisma.contact.findMany({
      where: { campaign: { organizationId } },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        company: true,
        fields: true,
        status: true,
        createdAt: true,
        campaignId: true,
      },
    }),
    prisma.event.groupBy({
      by: ["contactId", "type"],
      where: {
        campaign: { organizationId },
        type: { in: ["OPEN", "CLICK"] },
        contactId: { not: null },
      },
      _count: { _all: true },
      _max: { createdAt: true },
    }),
    prisma.campaign.findMany({
      where: { organizationId },
      select: { id: true, name: true },
    }),
  ]);

  const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));

  // Per-contact open/click tallies + latest engagement timestamp.
  const opensBy = new Map<string, number>();
  const clicksBy = new Map<string, number>();
  const lastBy = new Map<string, Date>();
  for (const g of engagement) {
    if (!g.contactId) continue;
    const n = g._count._all;
    if (g.type === "OPEN")
      opensBy.set(g.contactId, (opensBy.get(g.contactId) ?? 0) + n);
    else if (g.type === "CLICK")
      clicksBy.set(g.contactId, (clicksBy.get(g.contactId) ?? 0) + n);
    const at = g._max.createdAt;
    if (at && (!lastBy.has(g.contactId) || at > lastBy.get(g.contactId)!))
      lastBy.set(g.contactId, at);
  }

  // Fold every contact into one record per email address.
  const people = new Map<string, PersonAgg>();
  for (const c of contacts) {
    const email = c.email.trim().toLowerCase();
    if (!email) continue;
    const cOpens = opensBy.get(c.id) ?? 0;
    const cClicks = clicksBy.get(c.id) ?? 0;
    const cLast = lastBy.get(c.id) ?? c.createdAt;
    const name = campaignName.get(c.campaignId) ?? "Campaign";
    let p = people.get(email);
    if (!p) {
      p = {
        firstName: "",
        lastName: "",
        company: "",
        fields: {},
        statuses: new Set(),
        opens: 0,
        clicks: 0,
        source: name,
        sourceAt: c.createdAt.getTime(),
        firstAt: c.createdAt,
        lastActivityAt: cLast,
      };
      people.set(email, p);
    }
    if (c.firstName && !p.firstName) p.firstName = c.firstName;
    if (c.lastName && !p.lastName) p.lastName = c.lastName;
    if (c.company && !p.company) p.company = c.company;
    Object.assign(p.fields, contactFieldsToAudience(c.fields));
    p.statuses.add(c.status);
    p.opens += cOpens;
    p.clicks += cClicks;
    if (c.createdAt < p.firstAt) p.firstAt = c.createdAt;
    if (cLast > p.lastActivityAt) p.lastActivityAt = cLast;
    if (c.createdAt.getTime() >= p.sourceAt) {
      p.source = name;
      p.sourceAt = c.createdAt.getTime();
    }
  }

  const emails = [...people.keys()];

  // Pull existing rows so we can merge CSV-added fields and honour a manual
  // unsubscribe instead of clobbering them.
  const existing = emails.length
    ? await prisma.subscriber.findMany({
        where: { organizationId, email: { in: emails } },
        select: { email: true, fields: true, status: true },
      })
    : [];
  const existingByEmail = new Map(existing.map((e) => [e.email, e]));

  let upserted = 0;
  const CHUNK = 25;
  for (let i = 0; i < emails.length; i += CHUNK) {
    const slice = emails.slice(i, i + CHUNK);
    await Promise.all(
      slice.map((email) => {
        const p = people.get(email)!;
        const prev = existingByEmail.get(email);
        const status: SubscriberStatus =
          prev?.status === "UNSUBSCRIBED"
            ? "UNSUBSCRIBED"
            : deriveStatus(p.statuses, p.opens, p.clicks);
        const rating = deriveRating(p.statuses, p.opens, p.clicks);
        const merged = { ...normalizeFields(prev?.fields), ...p.fields };
        const fieldsData: Prisma.InputJsonValue | typeof Prisma.JsonNull =
          Object.keys(merged).length > 0
            ? (merged as Prisma.InputJsonValue)
            : Prisma.JsonNull;
        return prisma.subscriber
          .upsert({
            where: { organizationId_email: { organizationId, email } },
            create: {
              organizationId,
              email,
              firstName: p.firstName || null,
              lastName: p.lastName || null,
              company: p.company || null,
              source: p.source,
              status,
              rating,
              opens: p.opens,
              clicks: p.clicks,
              fields: fieldsData,
              subscribedAt: p.firstAt,
              lastActivityAt: p.lastActivityAt,
            },
            update: {
              firstName: p.firstName || undefined,
              lastName: p.lastName || undefined,
              company: p.company || undefined,
              source: p.source,
              status,
              rating,
              opens: p.opens,
              clicks: p.clicks,
              fields: fieldsData,
              lastActivityAt: p.lastActivityAt,
            },
          })
          .then(() => {
            upserted++;
          });
      }),
    );
  }

  let removed = 0;
  if (opts.prune && emails.length) {
    const res = await prisma.subscriber.deleteMany({
      where: { organizationId, email: { notIn: emails } },
    });
    removed = res.count;
  }

  return { upserted, removed };
}

/**
 * Upsert a single campaign's recipients into the audience as they're added
 * (before any send). Best-effort; called from the campaign-create path.
 */
export async function upsertAudienceFromContacts(
  organizationId: string,
  source: string,
  contacts: {
    email: string;
    firstName?: string | null;
    lastName?: string | null;
    company?: string | null;
    fields?: Prisma.JsonValue | null;
  }[],
): Promise<void> {
  const rows = contacts
    .map((c) => ({ ...c, email: c.email.trim().toLowerCase() }))
    .filter((c) => c.email);
  if (rows.length === 0) return;

  const existing = await prisma.subscriber.findMany({
    where: { organizationId, email: { in: rows.map((r) => r.email) } },
    select: { email: true, fields: true },
  });
  const existingByEmail = new Map(existing.map((e) => [e.email, e]));

  const CHUNK = 25;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    await Promise.all(
      slice.map((c) => {
        const prev = existingByEmail.get(c.email);
        const merged = {
          ...normalizeFields(prev?.fields),
          ...contactFieldsToAudience(c.fields ?? null),
        };
        const fieldsData: Prisma.InputJsonValue | typeof Prisma.JsonNull =
          Object.keys(merged).length > 0
            ? (merged as Prisma.InputJsonValue)
            : Prisma.JsonNull;
        return prisma.subscriber.upsert({
          where: { organizationId_email: { organizationId, email: c.email } },
          create: {
            organizationId,
            email: c.email,
            firstName: c.firstName ?? null,
            lastName: c.lastName ?? null,
            company: c.company ?? null,
            source,
            status: "PENDING", // queued; flips to Subscribed on the SENT event
            fields: fieldsData,
          },
          update: {
            firstName: c.firstName ?? undefined,
            lastName: c.lastName ?? undefined,
            company: c.company ?? undefined,
            source,
            fields: fieldsData,
          },
        });
      }),
    );
  }
}

/**
 * Reflect a single tracking/ingest event onto the matching audience row so
 * opens/clicks/status stay live between full syncs. Best-effort — never throws
 * into the caller's response path.
 */
export async function recordAudienceEngagement(input: {
  organizationId: string;
  email: string;
  type: "OPEN" | "CLICK" | "SENT" | "REPLY" | "FAILED" | "BOUNCE" | "UNSUBSCRIBE";
}): Promise<void> {
  const email = input.email.trim().toLowerCase();
  if (!email) return;
  const sub = await prisma.subscriber.findUnique({
    where: { organizationId_email: { organizationId: input.organizationId, email } },
    select: { id: true, status: true, opens: true, clicks: true },
  });
  if (!sub) return; // creation is owned by the backfill / campaign-create hook

  const reachable = sub.status !== "UNSUBSCRIBED";
  const data: Prisma.SubscriberUpdateInput = { lastActivityAt: new Date() };
  switch (input.type) {
    case "OPEN":
      data.opens = { increment: 1 };
      if (reachable) data.status = "SUBSCRIBED";
      if (sub.clicks === 0) data.rating = 3;
      break;
    case "CLICK":
      data.clicks = { increment: 1 };
      if (reachable) data.status = "SUBSCRIBED";
      data.rating = 4;
      break;
    case "SENT":
      if (sub.status === "PENDING") data.status = "SUBSCRIBED";
      if (sub.opens === 0 && sub.clicks === 0) data.rating = 2;
      break;
    case "REPLY":
      if (reachable) data.status = "SUBSCRIBED";
      data.rating = 5;
      break;
    case "FAILED":
      if (reachable && sub.opens === 0 && sub.clicks === 0)
        data.status = "CLEANED";
      break;
    case "BOUNCE":
      if (reachable && sub.opens === 0 && sub.clicks === 0)
        data.status = "BOUNCED";
      break;
    case "UNSUBSCRIBE":
      // Always honor an unsubscribe, regardless of prior status.
      data.status = "UNSUBSCRIBED";
      break;
  }
  await prisma.subscriber.update({ where: { id: sub.id }, data });
}
