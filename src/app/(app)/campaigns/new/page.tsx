import { requireUser } from "@/server/auth-helpers";
import { PageHeader } from "@/components/ui";
import { getTemplateContent } from "@/server/templates";
import { getSegment, listSegmentMembers } from "@/server/audience";
import { prisma } from "@/server/db";
import { NewCampaignWizard } from "./NewCampaignWizard";

export const dynamic = "force-dynamic";

export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ template?: string; segment?: string }>;
}) {
  const user = await requireUser();
  const { template, segment } = await searchParams;

  const initial: { name?: string; subject?: string; bodyHtml?: string } = {};
  if (template) {
    const tpl = await getTemplateContent(user.id, template);
    if (tpl) {
      initial.name = tpl.name;
      initial.subject = tpl.subject;
      initial.bodyHtml = tpl.bodyHtml;
      // Soft usage metric — bump the count when a template seeds a campaign.
      await prisma.template.update({
        where: { id: tpl.id },
        data: { usageCount: { increment: 1 } },
      });
    }
  }

  // Seed the recipient list from a segment's current members, shaped like a
  // parsed CSV so the wizard's mapping/preview/compose pipeline just works.
  let initialContacts:
    | { source: string; headers: string[]; rows: Record<string, string>[] }
    | undefined;
  if (segment) {
    const seg = await getSegment(user.id, segment);
    if (seg) {
      const members = await listSegmentMembers(user.id, segment);
      const STANDARD = ["email", "firstName", "lastName", "company", "country"];
      const extraKeys = new Set<string>();
      for (const m of members) {
        for (const k of Object.keys(m.fields)) {
          if (!STANDARD.includes(k)) extraKeys.add(k);
        }
      }
      const hasCountry = members.some((m) => m.country);
      const headers = [
        "email",
        "firstName",
        "lastName",
        "company",
        ...(hasCountry ? ["country"] : []),
        ...extraKeys,
      ];
      // Standard columns win over any same-named key in the fields blob.
      const rows = members.map((m) => ({
        ...m.fields,
        email: m.email,
        firstName: m.firstName,
        lastName: m.lastName,
        company: m.company,
        country: m.country,
      }));
      initialContacts = { source: `Segment · ${seg.name}`, headers, rows };
      if (!initial.name) initial.name = seg.name;
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="New campaign"
        subtitle="Upload contacts, compose, sequence, and launch — in five steps."
      />
      <NewCampaignWizard
        initial={Object.keys(initial).length ? initial : undefined}
        initialContacts={initialContacts}
      />
    </div>
  );
}
