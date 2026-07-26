import { NextResponse } from "next/server";
import { z } from "zod";
import { getOrgContextForApi } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { contactSchema, persistContacts } from "@/server/campaignContacts";

const stepSchema = z.object({
  delayDays: z.number().int().min(0),
  condition: z.enum(["ALWAYS", "NO_REPLY", "NO_OPEN"]),
  subject: z.string().nullable().optional(),
  bodyHtml: z.string().nullable().optional(),
});

const createSchema = z
  .object({
    name: z.string().min(1),
    subject: z.string().min(1),
    bodyHtml: z.string().min(1),
    fromAlias: z.string().nullable().optional(),
    fromName: z.string().nullable().optional(),
    timezone: z.string().default("UTC"),
    sendWindowStart: z.number().int().min(0).max(23).default(9),
    sendWindowEnd: z.number().int().min(1).max(24).default(17),
    dailyCap: z.number().int().min(1).default(500),
    unsubscribeHtml: z.string().nullable().optional(),
    steps: z.array(stepSchema).default([]),
    contacts: z.array(contactSchema).default([]),
  })
  // The send engine only sends while start <= hour < end; if end <= start the
  // window is empty and the campaign would silently never send. Reject it here.
  .refine((d) => d.sendWindowEnd > d.sendWindowStart, {
    message: "Send window end must be after its start",
    path: ["sendWindowEnd"],
  });

/**
 * Turn a Zod failure into one sentence that names the field(s) at fault, e.g.
 * `contacts.42.email: Invalid email`. Capped so a CSV full of bad addresses
 * doesn't produce an unreadable wall of text.
 */
function describeIssues(error: z.ZodError): string {
  const parts = error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "payload"}: ${i.message}`);
  const rest = error.issues.length - parts.length;
  return (
    `Campaign rejected — ${parts.join("; ")}` +
    (rest > 0 ? ` (and ${rest} more)` : "")
  );
}

export async function GET() {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const campaigns = await prisma.campaign.findMany({
    where: { organizationId: ctx.org.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { contacts: true } } },
  });
  return NextResponse.json(campaigns);
}

export async function POST(req: Request) {
  const ctx = await getOrgContextForApi();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) {
    // Return a readable string, not the raw flatten() object — the wizard only
    // renders `error` when it's a string, so an object silently became a
    // generic "check required fields" that never named the offending field.
    return NextResponse.json(
      { error: describeIssues(parsed.error), detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const d = parsed.data;

  const campaign = await prisma.campaign.create({
    data: {
      organizationId: ctx.org.id,
      // The creating member owns the send: the campaign provisions + sends under
      // their connected Google account, on their own Gmail quota.
      createdById: ctx.user.id,
      name: d.name,
      subject: d.subject,
      bodyHtml: d.bodyHtml,
      fromAlias: d.fromAlias ?? null,
      fromName: d.fromName ?? null,
      timezone: d.timezone,
      sendWindowStart: d.sendWindowStart,
      sendWindowEnd: d.sendWindowEnd,
      dailyCap: d.dailyCap,
      unsubscribeHtml: d.unsubscribeHtml ?? null,
      steps: {
        create: d.steps.map((s, i) => ({
          stepOrder: i + 1, // follow-ups start at 1; step 0 is the initial email
          delayDays: s.delayDays,
          condition: s.condition,
          subject: s.subject ?? null,
          bodyHtml: s.bodyHtml ?? null,
        })),
      },
    },
    include: { _count: { select: { contacts: true } } },
  });

  // Contacts travel separately (see POST /api/campaigns/[id]/contacts): a
  // per-recipient import carries each contact's rendered HTML and would blow
  // past Vercel's 4.5 MB request-body cap in one payload. `contacts` here is
  // whatever fit in the first batch — often none.
  await persistContacts(ctx.org.id, campaign.id, d.name, d.contacts);

  const created = await prisma.campaign.findUniqueOrThrow({
    where: { id: campaign.id },
    include: { _count: { select: { contacts: true } } },
  });
  return NextResponse.json(created, { status: 201 });
}
