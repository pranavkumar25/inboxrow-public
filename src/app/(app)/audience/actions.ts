"use server";

import { revalidatePath } from "next/cache";
import { Prisma, type SubscriberStatus } from "@prisma/client";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import {
  upsertSubscriber,
  syncAudienceFromCampaigns,
  type SubscriberInput,
} from "@/server/audience";
import type { SegmentCondition } from "@/data/segments";

// ─── Subscribers ────────────────────────────────────────────────────────────
export async function syncAudienceAction() {
  const { org } = await requireOrg();
  const res = await syncAudienceFromCampaigns(org.id);
  revalidatePath("/audience/contacts");
  return { ok: true as const, ...res };
}

export async function addSubscriberAction(input: SubscriberInput) {
  const { org } = await requireOrg();
  if (!input.email?.trim()) return { ok: false as const, error: "Email is required" };
  try {
    const { created } = await upsertSubscriber(org.id, input);
    revalidatePath("/audience/contacts");
    return { ok: true as const, created };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Failed" };
  }
}

export async function importSubscribersAction(payload: {
  rows: SubscriberInput[];
  tagName?: string | null;
  source?: string;
}) {
  const { org } = await requireOrg();
  let created = 0;
  let updated = 0;
  for (const row of payload.rows) {
    if (!row.email?.trim()) continue;
    const res = await upsertSubscriber(
      org.id,
      { ...row, source: payload.source ?? "CSV import" },
      payload.tagName,
    );
    if (res.created) created++;
    else updated++;
  }
  revalidatePath("/audience/contacts");
  revalidatePath("/audience/tags");
  return { ok: true as const, created, updated };
}

export async function setSubscriberStatusAction(
  ids: string[],
  status: SubscriberStatus,
) {
  const { org } = await requireOrg();
  if (ids.length === 0) return { ok: true as const, count: 0 };
  const res = await prisma.subscriber.updateMany({
    where: { id: { in: ids }, organizationId: org.id },
    data: { status },
  });
  revalidatePath("/audience/contacts");
  return { ok: true as const, count: res.count };
}

export async function tagSubscribersAction(ids: string[], tagName: string) {
  const { org } = await requireOrg();
  const name = tagName.trim();
  if (ids.length === 0 || !name) return { ok: false as const, error: "Nothing to tag" };
  const tag = await prisma.tag.upsert({
    where: { organizationId_name: { organizationId: org.id, name } },
    create: { organizationId: org.id, name },
    update: {},
  });
  // Scope to this org's subscribers, then connect the tag to each.
  const owned = await prisma.subscriber.findMany({
    where: { id: { in: ids }, organizationId: org.id },
    select: { id: true },
  });
  await Promise.all(
    owned.map((s) =>
      prisma.subscriber.update({
        where: { id: s.id },
        data: { tags: { connect: { id: tag.id } } },
      }),
    ),
  );
  revalidatePath("/audience/contacts");
  revalidatePath("/audience/tags");
  return { ok: true as const, count: owned.length };
}

// ─── Tags ───────────────────────────────────────────────────────────────────
export async function createTagAction(name: string, tone = "neutral") {
  const { org } = await requireOrg();
  const trimmed = name.trim();
  if (!trimmed) return { ok: false as const, error: "Name is required" };
  try {
    await prisma.tag.create({ data: { organizationId: org.id, name: trimmed, tone } });
    revalidatePath("/audience/tags");
    return { ok: true as const };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false as const, error: "A tag with that name already exists" };
    }
    return { ok: false as const, error: "Failed to create tag" };
  }
}

export async function updateTagAction(id: string, name: string, tone: string) {
  const { org } = await requireOrg();
  const trimmed = name.trim();
  if (!trimmed) return { ok: false as const, error: "Name is required" };
  try {
    const res = await prisma.tag.updateMany({
      where: { id, organizationId: org.id },
      data: { name: trimmed, tone },
    });
    if (res.count === 0) return { ok: false as const, error: "Tag not found" };
    revalidatePath("/audience/tags");
    revalidatePath("/audience/contacts");
    return { ok: true as const };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false as const, error: "A tag with that name already exists" };
    }
    return { ok: false as const, error: "Failed to update tag" };
  }
}

export async function deleteTagAction(id: string) {
  const { org } = await requireOrg();
  await prisma.tag.deleteMany({ where: { id, organizationId: org.id } });
  revalidatePath("/audience/tags");
  revalidatePath("/audience/contacts");
  return { ok: true as const };
}

// ─── Segments ─────────────────────────────────────────────────────────────
export async function createSegmentAction(input: {
  name: string;
  description?: string;
  match: "all" | "any";
  conditions: SegmentCondition[];
}) {
  const { org } = await requireOrg();
  const name = input.name.trim();
  if (!name) return { ok: false as const, error: "Name is required" };
  await prisma.segment.create({
    data: {
      organizationId: org.id,
      name,
      description: input.description?.trim() ?? "",
      match: input.match === "any" ? "ANY" : "ALL",
      conditions: input.conditions as unknown as Prisma.InputJsonValue,
    },
  });
  revalidatePath("/audience/segments");
  return { ok: true as const };
}

export async function updateSegmentAction(
  id: string,
  input: {
    name: string;
    description?: string;
    match: "all" | "any";
    conditions: SegmentCondition[];
  },
) {
  const { org } = await requireOrg();
  const name = input.name.trim();
  if (!name) return { ok: false as const, error: "Name is required" };
  const res = await prisma.segment.updateMany({
    where: { id, organizationId: org.id },
    data: {
      name,
      description: input.description?.trim() ?? "",
      match: input.match === "any" ? "ANY" : "ALL",
      conditions: input.conditions as unknown as Prisma.InputJsonValue,
    },
  });
  if (res.count === 0) return { ok: false as const, error: "Segment not found" };
  revalidatePath("/audience/segments");
  revalidatePath(`/audience/segments/${id}`);
  return { ok: true as const };
}

export async function deleteSegmentAction(id: string) {
  const { org } = await requireOrg();
  await prisma.segment.deleteMany({ where: { id, organizationId: org.id } });
  revalidatePath("/audience/segments");
  return { ok: true as const };
}
