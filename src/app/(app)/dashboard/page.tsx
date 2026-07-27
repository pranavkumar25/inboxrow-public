import Link from "next/link";
import {
  PlusIcon,
  PaperAirplaneIcon,
  ExclamationTriangleIcon,
  ArrowUpRightIcon,
  KeyIcon,
  EnvelopeOpenIcon,
  CursorArrowRaysIcon,
  ArrowUturnLeftIcon,
  NoSymbolIcon,
  MegaphoneIcon,
  BoltIcon,
  ChartBarIcon,
  InboxIcon,
} from "@heroicons/react/24/outline";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { configHealth } from "@/server/config";
import { formatNumber, pct, relativeTime } from "@/lib/utils";
import {
  Stat,
  Card,
  CardHeader,
  CardAction,
  StatusBadge,
  EmptyState,
  ButtonLink,
  Banner,
  PageHeader,
  RowMeter,
  RowBreakdown,
  DeltaPill,
  funnelFromStatuses,
  cn,
  type IconType,
} from "@/components/ui";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SendActivityChart } from "./SendActivityChart";

export const dynamic = "force-dynamic";

/* Feed tiles: engagement earns blue (deeper = more earned), machine states
 * stay neutral, problems use the status pairs. */
const FEED_STYLE: Record<
  string,
  { icon: IconType; label: string; tile: string }
> = {
  SENT: { icon: PaperAirplaneIcon, label: "sent", tile: "bg-subtle text-muted" },
  OPEN: { icon: EnvelopeOpenIcon, label: "opened", tile: "bg-accent-50 text-accent-600" },
  CLICK: { icon: CursorArrowRaysIcon, label: "clicked", tile: "bg-accent-100 text-accent-700" },
  REPLY: { icon: ArrowUturnLeftIcon, label: "replied", tile: "bg-accent-600 text-white" },
  BOUNCE: { icon: ExclamationTriangleIcon, label: "bounced", tile: "bg-warning-tint text-warning-text" },
  UNSUBSCRIBE: { icon: NoSymbolIcon, label: "unsubscribed", tile: "bg-subtle text-faint" },
  FAILED: { icon: ExclamationTriangleIcon, label: "failed", tile: "bg-danger-tint text-danger-text" },
};

export default async function DashboardPage() {
  const { user, org } = await requireOrg();
  const where = { campaign: { organizationId: org.id } } as const;
  const sparkSince = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

  const [
    campaigns,
    campaignTotal,
    statusGroups,
    openRows,
    activeCount,
    sparkEvents,
    feedEvents,
  ] = await Promise.all([
    prisma.campaign.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { _count: { select: { contacts: true } } },
    }),
    prisma.campaign.count({ where: { organizationId: org.id } }),
    prisma.contact.groupBy({
      by: ["campaignId", "status"],
      where,
      _count: { _all: true },
    }),
    prisma.event.findMany({
      where: { ...where, type: "OPEN" },
      distinct: ["contactId"],
      select: { contactId: true },
    }),
    prisma.campaign.count({ where: { organizationId: org.id, status: "ACTIVE" } }),
    prisma.event.findMany({
      where: { ...where, type: "SENT", createdAt: { gte: sparkSince } },
      select: { createdAt: true },
    }),
    prisma.event.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 9,
      include: {
        contact: { select: { email: true } },
        campaign: { select: { name: true, id: true } },
      },
    }),
  ]);

  // Workspace-wide totals + per-campaign funnels from one grouped query.
  const totals: Record<string, number> = {};
  const byCampaign = new Map<string, Record<string, number>>();
  for (const g of statusGroups) {
    totals[g.status] = (totals[g.status] ?? 0) + g._count._all;
    const m = byCampaign.get(g.campaignId) ?? {};
    m[g.status] = g._count._all;
    byCampaign.set(g.campaignId, m);
  }
  const totalContacts = Object.values(totals).reduce((a, b) => a + b, 0);
  const sent = totalContacts - (totals.QUEUED ?? 0);
  const replied = totals.REPLIED ?? 0;
  const opened = openRows.filter((r) => r.contactId).length;

  // 14-day sent sparkline — one point per day, zero-filled.
  const sentByDay = new Map<string, number>();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    sentByDay.set(d.toISOString().slice(0, 10), 0);
  }
  for (const e of sparkEvents) {
    const day = e.createdAt.toISOString().slice(0, 10);
    if (sentByDay.has(day)) sentByDay.set(day, (sentByDay.get(day) ?? 0) + 1);
  }
  const sentSpark = Array.from(sentByDay.values());
  const sendSeries = Array.from(sentByDay.entries()).map(([date, sent]) => ({
    date,
    sent,
  }));

  // Week-over-week comparison from the same 14 days — every number gets
  // context in plain words, and a delta pill when a real prior period exists.
  const sentThisWeek = sentSpark.slice(7).reduce((a, b) => a + b, 0);
  const sentLastWeek = sentSpark.slice(0, 7).reduce((a, b) => a + b, 0);
  const sentDelta =
    sentLastWeek > 0 && sentThisWeek !== sentLastWeek
      ? {
          value: `${Math.abs(
            Math.round(((sentThisWeek - sentLastWeek) / sentLastWeek) * 100),
          )}%`,
          dir: (sentThisWeek > sentLastWeek ? "up" : "down") as "up" | "down",
        }
      : undefined;
  const sentCaption =
    sentThisWeek === 0 && sentLastWeek === 0
      ? "No sends in the last two weeks"
      : `${formatNumber(sentThisWeek)} this week vs ${formatNumber(sentLastWeek)} last week`;

  // The attention queue: campaigns that are provisioned but can't send yet.
  const needsAuth = campaigns.filter(
    (c) => c.scriptId && !c.authorizedAt && c.status !== "COMPLETED",
  );

  const health = configHealth();
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const firstName =
    (user.name ?? "").trim().split(/\s+/)[0] ||
    (user.email ?? "").split("@")[0] ||
    "there";

  return (
    <div className="space-y-6">
      {/* Keep the feed + meters live while the engine posts events. */}
      <AutoRefresh intervalMs={5000} />

      <PageHeader
        title={
          <>
            Welcome back, {firstName}{" "}
            <span aria-hidden className="align-baseline">
              👋
            </span>
          </>
        }
        subtitle={`${today} — here's what your campaigns earned.`}
      />

      {!health.ok && (
        <Banner
          icon={ExclamationTriangleIcon}
          tone="strong"
          title="Tracking is not configured — analytics won't update"
          action={
            <ButtonLink href="/settings" variant="secondary" size="sm">
              Fix in Settings
            </ButtonLink>
          }
        >
          {health.reason}
        </Banner>
      )}

      {/* Campaigns one authorization away from sending — one banner, not a stack. */}
      {needsAuth.length === 1 && (
        <Banner
          icon={KeyIcon}
          title={`“${needsAuth[0]!.name}” is ready — authorize Gmail to go live`}
          action={
            <ButtonLink href={`/campaigns/${needsAuth[0]!.id}`} size="sm">
              Authorize Gmail
            </ButtonLink>
          }
        >
          The engine is provisioned; one popup makes it start sending.
        </Banner>
      )}
      {needsAuth.length > 1 && (
        <Banner
          icon={KeyIcon}
          title={`${needsAuth.length} campaigns are ready — authorize Gmail to go live`}
          action={
            <ButtonLink href="/campaigns" variant="secondary" size="sm">
              View campaigns
            </ButtonLink>
          }
        >
          {needsAuth.map((c) => c.name).join(" · ")} — each takes one popup.
        </Banner>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Emails sent"
          icon={PaperAirplaneIcon}
          value={formatNumber(sent)}
          delta={sentDelta}
          sub={sentCaption}
        />
        <Stat
          label="Open rate"
          icon={EnvelopeOpenIcon}
          value={`${pct(opened, sent)}%`}
          sub={`${formatNumber(opened)} of ${formatNumber(sent)} sent emails opened`}
          ratio={pct(opened, sent)}
        />
        <Stat
          label="Reply rate"
          icon={ArrowUturnLeftIcon}
          value={`${pct(replied, sent)}%`}
          sub={`${formatNumber(replied)} replies from ${formatNumber(sent)} sent`}
          ratio={pct(replied, sent)}
          accent
        />
        <Stat
          label="Active campaigns"
          icon={MegaphoneIcon}
          value={activeCount}
          sub={`of ${formatNumber(campaignTotal)} campaigns total`}
        />
      </section>

      {/* Hero — send activity leads; the workspace Row beside it. */}
      <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <CardHeader
            icon={ChartBarIcon}
            title="Send activity"
            action={
              <span className="text-caption text-faint">Last 14 days</span>
            }
            className="border-b border-line pb-3"
          />
          <div className="p-4 md:p-5">
            <div className="flex items-baseline gap-2">
              <span className="text-display font-semibold tracking-tightest tabular-nums text-ink">
                {formatNumber(sentThisWeek)}
              </span>
              {sentDelta && (
                <DeltaPill value={sentDelta.value} dir={sentDelta.dir} />
              )}
            </div>
            <p className="mt-1 text-caption text-muted">{sentCaption}</p>
            <div className="mt-4">
              <SendActivityChart data={sendSeries} />
            </div>
          </div>
        </Card>

        <Card className="flex flex-col overflow-hidden">
          <CardHeader
            icon={InboxIcon}
            title="The row"
            action={
              <span className="text-caption text-faint">All campaigns</span>
            }
            className="border-b border-line pb-3"
          />
          <div className="flex flex-1 flex-col p-4 md:p-5">
            <div className="text-display font-semibold tracking-tightest tabular-nums text-ink">
              {formatNumber(totalContacts)}
            </div>
            <p className="mt-1 text-caption text-muted">
              contacts across every campaign
            </p>
            <RowMeter
              counts={funnelFromStatuses(totals)}
              size="lg"
              className="mt-4"
            />
            <RowBreakdown
              counts={funnelFromStatuses(totals)}
              className="mt-5"
            />
          </div>
        </Card>
      </div>

      {campaigns.length === 0 ? (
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
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
          {/* Recent campaigns — each one a row filling up. */}
          <Card className="min-w-0 overflow-hidden">
            <CardHeader
              icon={PaperAirplaneIcon}
              title="Recent campaigns"
              action={<CardAction href="/campaigns">View all</CardAction>}
              className="border-b border-line pb-3"
            />
            <div className="divide-y divide-line">
              {campaigns.map((c) => {
                const counts = funnelFromStatuses(byCampaign.get(c.id) ?? {});
                return (
                  <Link
                    key={c.id}
                    href={`/campaigns/${c.id}`}
                    className="group block px-4 py-3.5 transition-colors duration-fast hover:bg-hover"
                  >
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-body font-medium text-ink">
                          {c.name}
                        </div>
                        <div className="mt-0.5 text-micro text-faint tabular-nums">
                          {formatNumber(c._count.contacts)} contacts ·{" "}
                          {relativeTime(c.createdAt)}
                        </div>
                      </div>
                      <StatusBadge status={c.status} />
                      <ArrowUpRightIcon
                        className="h-3.5 w-3.5 shrink-0 text-faint opacity-0 transition-opacity duration-fast group-hover:opacity-100"
                        strokeWidth={1.5}
                      />
                    </div>
                    <RowMeter counts={counts} size="sm" className="mt-2.5" />
                  </Link>
                );
              })}
            </div>
          </Card>

          {/* Live activity — replies landing like inbox rows. */}
          <Card className="min-w-0 overflow-hidden">
            <CardHeader
              icon={BoltIcon}
              title="Activity"
              className="border-b border-line pb-3"
            />
            {feedEvents.length === 0 ? (
              <p className="px-4 py-10 text-center text-body text-faint">
                Events land here the moment your campaigns start sending.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {feedEvents.map((e) => {
                  const style = FEED_STYLE[e.type] ?? FEED_STYLE.SENT!;
                  const Icon = style.icon;
                  return (
                    <li key={e.id}>
                      <Link
                        href={`/campaigns/${e.campaign.id}`}
                        className="flex items-center gap-3 px-4 py-2.5 transition-colors duration-fast hover:bg-hover"
                      >
                        <span
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                            style.tile,
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-body text-ink">
                            <span className="font-medium">
                              {e.contact?.email ?? "A contact"}
                            </span>{" "}
                            <span className="text-muted">{style.label}</span>
                          </span>
                          <span className="block truncate text-micro text-faint">
                            {e.campaign.name}
                          </span>
                        </span>
                        <span className="shrink-0 text-micro font-medium text-faint tabular-nums">
                          {relativeTime(e.createdAt)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
