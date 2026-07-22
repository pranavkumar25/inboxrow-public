import {
  CalendarDaysIcon,
  PaperAirplaneIcon,
  EnvelopeOpenIcon,
  CursorArrowRaysIcon,
  ChatBubbleLeftRightIcon,
  ArrowTopRightOnSquareIcon,
  ChartBarIcon,
  UsersIcon,
  InboxArrowDownIcon,
  TrophyIcon,
  LinkIcon,
  MapPinIcon,
} from "@heroicons/react/24/outline";
import {
  Card,
  CardHeader,
  PageHeader,
  Stat,
  Progress,
} from "@/components/ui";
import { compactNumber, formatNumber } from "@/lib/utils";
import { requireOrg } from "@/server/auth-helpers";
import { getReport } from "@/server/reports";
import { EngagementChart, AudienceGrowthChart } from "./ReportsCharts";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const { org } = await requireOrg();
  const report = await getReport(org.id);
  const {
    totals,
    engagementSeries,
    audienceGrowthSeries,
    topLinks,
    topCampaigns,
    locationBreakdown,
    statusBreakdown,
    deliverability,
  } = report;

  // Net audience movement over the window — the growth chart's headline.
  const gained = audienceGrowthSeries.reduce((a, d) => a + d.gained, 0);
  const lost = audienceGrowthSeries.reduce((a, d) => a + d.lost, 0);
  const net = gained - lost;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        subtitle="Performance across campaigns and audience."
        actions={
          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-body font-medium text-ink">
            <CalendarDaysIcon
              className="h-3.5 w-3.5 text-ink/45"
              strokeWidth={1.5}
            />
            Last 30 days
          </span>
        }
      />

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Emails sent"
          value={compactNumber(totals.sent)}
          icon={PaperAirplaneIcon}
          sub="in the last 30 days"
          accent
        />
        <Stat
          label="Open rate"
          value={`${totals.openRate}%`}
          icon={EnvelopeOpenIcon}
          sub="of sent emails were opened"
          ratio={totals.openRate}
        />
        <Stat
          label="Click rate"
          value={`${totals.clickRate}%`}
          icon={CursorArrowRaysIcon}
          sub="of sent emails were clicked"
          ratio={totals.clickRate}
        />
        <Stat
          label="Replies"
          value={formatNumber(totals.replies)}
          icon={ChatBubbleLeftRightIcon}
          sub="replies received in 30 days"
        />
      </section>

      {/* Engagement — the number leads; the chart supports it. */}
      <Card className="overflow-hidden">
        <CardHeader
          icon={ChartBarIcon}
          title="Engagement"
          className="border-b border-line pb-3"
        />
        <div className="p-4 md:p-5">
          <div className="flex items-baseline gap-2">
            <span className="text-display font-semibold tracking-tightest tabular-nums text-ink">
              {compactNumber(totals.sent)}
            </span>
          </div>
          <p className="mt-1 text-caption text-muted">
            emails sent in the last 30 days — opens and clicks tracked below
          </p>
          <div className="mt-4">
            <EngagementChart data={engagementSeries} />
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader
            icon={UsersIcon}
            title="Audience growth"
            className="border-b border-line pb-3"
          />
          <div className="p-4 md:p-5">
            <div className="flex items-baseline gap-2">
              <span className="text-display font-semibold tracking-tightest tabular-nums text-ink">
                {net >= 0 ? "+" : "−"}
                {formatNumber(Math.abs(net))}
              </span>
              <span className="text-caption text-muted">net contacts</span>
            </div>
            <p className="mt-1 text-caption text-muted">
              {formatNumber(gained)} subscribed vs {formatNumber(lost)}{" "}
              unsubscribed over 30 days
            </p>
            <div className="mt-4">
              <AudienceGrowthChart data={audienceGrowthSeries} />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            icon={InboxArrowDownIcon}
            title="Deliverability"
            className="border-b border-line pb-3"
          />
          <div className="space-y-4 p-4 md:p-5">
            <MeterRow label="Delivered" value={deliverability.delivered} tone="success" />
            <MeterRow label="Bounce rate" value={deliverability.bounceRate} tone="warning" />
            <MeterRow label="Spam rate" value={deliverability.spamRate} tone="danger" />
            <MeterRow label="Unsubscribe rate" value={deliverability.unsubscribeRate} tone="neutral" />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Top campaigns */}
        <Card className="overflow-hidden">
          <CardHeader
            icon={TrophyIcon}
            title="Top campaigns"
            className="border-b border-line pb-3"
          />
          {topCampaigns.length === 0 ? (
            <p className="px-4 py-8 text-body text-muted">
              No sends recorded yet — launch a campaign to populate this list.
            </p>
          ) : (
            <table className="w-full text-body">
              <thead>
                <tr className="border-b border-line text-left text-micro font-medium text-ink/45">
                  <th className="px-4 py-2 font-medium">Campaign</th>
                  <th className="px-3 py-2 text-right font-medium">Sent</th>
                  <th className="px-3 py-2 text-right font-medium">Open</th>
                  <th className="px-4 py-2 text-right font-medium">Click</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {topCampaigns.map((c) => (
                  <tr
                    key={c.name}
                    className="transition-colors duration-fast hover:bg-hover"
                  >
                    <td className="max-w-[200px] truncate px-4 py-3 font-medium text-ink">
                      {c.name}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted">
                      {formatNumber(c.sent)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted">
                      {c.openRate}%
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-ink">
                      {c.clickRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {/* Top links */}
        <Card className="overflow-hidden">
          <CardHeader
            icon={LinkIcon}
            title="Most clicked links"
            className="border-b border-line pb-3"
          />
          {topLinks.length === 0 ? (
            <p className="px-4 py-8 text-body text-muted">
              No link clicks recorded yet.
            </p>
          ) : (
            <ul className="space-y-3 p-4 md:p-5">
              {topLinks.map((l) => (
                <li key={l.url} className="flex items-center gap-3">
                  <ArrowTopRightOnSquareIcon
                    className="h-3.5 w-3.5 shrink-0 text-ink/45"
                    strokeWidth={1.5}
                  />
                  <span className="min-w-0 flex-1 truncate text-body text-ink">
                    {l.url}
                  </span>
                  <span className="shrink-0 text-body font-medium tabular-nums text-ink">
                    {formatNumber(l.clicks)}
                  </span>
                  <span className="w-12 shrink-0 text-right text-caption tabular-nums text-faint">
                    {l.ctr}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            icon={UsersIcon}
            title="Audience by status"
            className="border-b border-line pb-3"
          />
          {statusBreakdown.length === 0 ? (
            <p className="px-4 py-8 text-body text-muted">
              No contacts yet — import contacts to see the breakdown.
            </p>
          ) : (
            <div className="space-y-4 p-4 md:p-5">
              {statusBreakdown.map((s) => (
                <MeterRow key={s.label} label={s.label} value={s.value} tone="accent" />
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardHeader
            icon={MapPinIcon}
            title="Top locations"
            className="border-b border-line pb-3"
          />
          {locationBreakdown.length === 0 ? (
            <p className="px-4 py-8 text-body text-muted">
              No contacts yet — import contacts to see the breakdown.
            </p>
          ) : (
            <div className="space-y-4 p-4 md:p-5">
              {locationBreakdown.map((l) => (
                <MeterRow key={l.label} label={l.label} value={l.value} tone="accent" />
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function MeterRow({
  label,
  value,
  tone,
  suffix = "%",
}: {
  label: string;
  value: number;
  tone: "accent" | "success" | "warning" | "danger" | "info" | "neutral";
  suffix?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-body">
        <span className="text-muted">{label}</span>
        <span className="font-medium tabular-nums text-ink">
          {value}
          {suffix}
        </span>
      </div>
      <Progress value={value} tone={tone} />
    </div>
  );
}
