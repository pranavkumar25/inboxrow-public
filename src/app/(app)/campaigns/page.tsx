import { PlusIcon, PaperAirplaneIcon } from "@heroicons/react/24/outline";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import {
  ButtonLink,
  EmptyState,
  PageHeader,
  funnelFromStatuses,
} from "@/components/ui";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CampaignsTable, type CampaignRow } from "./CampaignsTable";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  const { org } = await requireOrg();
  const [campaigns, statusGroups] = await Promise.all([
    prisma.campaign.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { contacts: true } } },
    }),
    // One grouped query feeds every campaign's Row meter.
    prisma.contact.groupBy({
      by: ["campaignId", "status"],
      where: { campaign: { organizationId: org.id } },
      _count: { _all: true },
    }),
  ]);

  const byCampaign = new Map<string, Record<string, number>>();
  for (const g of statusGroups) {
    const m = byCampaign.get(g.campaignId) ?? {};
    m[g.status] = g._count._all;
    byCampaign.set(g.campaignId, m);
  }

  const rows: CampaignRow[] = campaigns.map((c) => {
    const counts = funnelFromStatuses(byCampaign.get(c.id) ?? {});
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      contacts: c._count.contacts,
      replied: counts.replied,
      counts,
      created: c.createdAt.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    };
  });

  return (
    <div className="space-y-6">
      {/* Live-refresh statuses / counts as the send engine posts events. */}
      <AutoRefresh intervalMs={5000} />
      <PageHeader
        title="Campaigns"
        subtitle={
          rows.length > 0
            ? `${rows.length} campaign${rows.length === 1 ? "" : "s"} in your workspace.`
            : undefined
        }
        actions={
          <ButtonLink href="/campaigns/new" size="sm">
            <PlusIcon className="h-4 w-4" strokeWidth={1.5} />
            New campaign
          </ButtonLink>
        }
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={PaperAirplaneIcon}
          title="No campaigns yet"
          description="Create your first campaign to upload contacts, compose, and start sending from your own Gmail."
          action={
            <ButtonLink href="/campaigns/new">
              <PlusIcon className="h-4 w-4" strokeWidth={1.5} />
              New campaign
            </ButtonLink>
          }
        />
      ) : (
        <CampaignsTable campaigns={rows} />
      )}
    </div>
  );
}
