import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { upsertAudienceFromContacts } from "@/server/audience";

/**
 * One CSV row as the wizard ships it. In per-recipient mode `fields` also
 * carries that contact's own rendered subject/body, which is why a large
 * import cannot travel in a single request — see `persistContacts`.
 */
export const contactSchema = z.object({
  email: z.string().email(),
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  company: z.string().nullable().optional(),
  fields: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type ContactInput = z.infer<typeof contactSchema>;

/** Last-write-wins de-dupe on lowercased email, preserving CSV order. */
export function dedupe(contacts: ContactInput[]): ContactInput[] {
  const seen = new Set<string>();
  const out: ContactInput[] = [];
  for (const c of contacts) {
    const key = c.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...c, email: key });
  }
  return out;
}

/**
 * Append a batch of contacts to a campaign and fold them into the audience.
 *
 * Vercel caps a function's request body at 4.5 MB, and a per-recipient import
 * carries each contact's rendered HTML — so the wizard uploads contacts in
 * size-bounded batches rather than one payload. `skipDuplicates` leans on the
 * @@unique([campaignId, email]) constraint so a retried or overlapping batch
 * is idempotent instead of erroring.
 *
 * Returns how many rows were newly inserted.
 */
export async function persistContacts(
  organizationId: string,
  campaignId: string,
  source: string,
  contacts: ContactInput[],
): Promise<number> {
  const rows = dedupe(contacts);
  if (rows.length === 0) return 0;

  const { count } = await prisma.contact.createMany({
    data: rows.map((c) => ({
      campaignId,
      email: c.email,
      firstName: c.firstName ?? null,
      lastName: c.lastName ?? null,
      company: c.company ?? null,
      fields: c.fields
        ? (c.fields as Prisma.InputJsonValue)
        : Prisma.JsonNull,
    })),
    skipDuplicates: true,
  });

  // Best-effort — a sync hiccup must not fail the import; the Contacts page
  // can re-sync.
  try {
    await upsertAudienceFromContacts(
      organizationId,
      source,
      rows.map((c) => ({
        email: c.email,
        firstName: c.firstName ?? null,
        lastName: c.lastName ?? null,
        company: c.company ?? null,
        fields: (c.fields ?? null) as Prisma.JsonValue | null,
      })),
    );
  } catch {
    // ignore
  }

  return count;
}
