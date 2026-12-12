import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowTopRightOnSquareIcon,
  ExclamationTriangleIcon,
  EnvelopeIcon,
  ArrowUturnRightIcon,
  ArrowLeftIcon,
  CheckIcon,
  CheckCircleIcon,
  RocketLaunchIcon,
  InboxIcon,
  ChartBarIcon,
  QueueListIcon,
  CpuChipIcon,
  ArrowRightStartOnRectangleIcon,
} from "@heroicons/react/24/outline";
import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { configHealth } from "@/server/config";
import { isConsumerGmail } from "@/server/sendState";
import { cn, formatNumber, pct } from "@/lib/utils";
import {
  Stat,
  Card,
  CardHeader,
  StatusBadge,
  Banner,
  ButtonLink,
  PageHeader,
  RowMeter,
  funnelFromStatuses,
} from "@/components/ui";
import { ProvisionButton } from "./ProvisionButton";
import { AuthorizeButton } from "./AuthorizeButton";
import { ResyncButton } from "./ResyncButton";
import { CampaignActions } from "./CampaignActions";
import { ContactsTable, type ContactRow } from "./ContactsTable";
import { EventsChart, type ChartPoint } from "./EventsChart";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";

export const dynamic = "force-dynamic";

export default async function CampaignDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { org } = await requireOrg();
  const { id } = await params;

  // Activity over the last 30 days, aggregated per day for the chart.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // One parallel batch — the campaign, its aggregates, and the chart events all
  // fetch together rather than in sequential round-trips.
  const [
    campaign,
    statusGroups,
    contacts,
    openedRows,
    clickedRows,
    recentEvents,
  ] = await Promise.all([
    prisma.campaign.findFirst({
      where: { id, organizationId: org.id },
      include: { steps: { orderBy: { stepOrder: "asc" } } },
    }),
    prisma.contact.groupBy({
      by: ["status"],
      where: { campaignId: id },
      _count: { _all: true },
    }),
    prisma.contact.findMany({
      where: { campaignId: id },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
    prisma.event.findMany({
      where: { campaignId: id, type: "OPEN" },
      distinct: ["contactId"],
      select: { contactId: true },
    }),
    prisma.event.findMany({
      where: { campaignId: id, type: "CLICK" },
      distinct: ["contactId"],
      select: { contactId: true },
    }),
    prisma.event.findMany({
      where: { campaignId: id, createdAt: { gte: since } },
      select: { createdAt: true, type: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  if (!campaign) notFound();

  const byStatus = Object.fromEntries(
    statusGroups.map((g) => [g.status, g._count._all]),
  ) as Record<string, number>;
  const counts = funnelFromStatuses(byStatus);
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const sent = total - (byStatus.QUEUED ?? 0);
  const replied = byStatus.REPLIED ?? 0;
  const opened = openedRows.filter((r) => r.contactId).length;
  const clicked = clickedRows.filter((r) => r.contactId).length;

  // Who has left the follow-up sequence, and why. REPLIED/FAILED/BOUNCED/
  // UNSUBSCRIBED auto-exit; COMPLETED means they finished every step.
  const exits = [
    { label: "Replied", n: byStatus.REPLIED ?? 0, dot: "bg-funnel-replied" },
    { label: "Failed", n: byStatus.FAILED ?? 0, dot: "bg-signal-500" },
    { label: "Bounced", n: byStatus.BOUNCED ?? 0, dot: "bg-warning-text" },
    { label: "Unsubscribed", n: byStatus.UNSUBSCRIBED ?? 0, dot: "bg-faint" },
    { label: "Completed all steps", n: byStatus.COMPLETED ?? 0, dot: "bg-line-strong" },
  ].filter((e) => e.n > 0);
  const removedTotal =
    (byStatus.REPLIED ?? 0) +
    (byStatus.FAILED ?? 0) +
    (byStatus.BOUNCED ?? 0) +
    (byStatus.UNSUBSCRIBED ?? 0);

  const byDay = new Map<string, ChartPoint>();
  for (const e of recentEvents) {
    const day = e.createdAt.toISOString().slice(0, 10);
    const p =
      byDay.get(day) ?? { date: day, SENT: 0, OPEN: 0, CLICK: 0, REPLY: 0 };
    if (
      e.type === "SENT" ||
      e.type === "OPEN" ||
      e.type === "CLICK" ||
      e.type === "REPLY"
    ) {
      p[e.type] += 1;
    }
    byDay.set(day, p);
  }
  const chartData = Array.from(byDay.values());

  // "Provisioned" = the sending script exists, or the campaign went live on a
  // method with no per-campaign setup (Direct, or the shared script), which
  // also needs no separate authorization.
  const directCampaign = campaign.transport !== "APPS_SCRIPT";
  const provisioned = Boolean(campaign.scriptId) || (directCampaign && campaign.status !== "DRAFT");
  const authorized = Boolean(campaign.authorizedAt);
  const live = authorized && campaign.status === "ACTIVE";
  const setupPending = !provisioned || !authorized;
  const health = configHealth();

  // The owner's Google sending connection — provisioning + sending run under it.
  // Surfaced BEFORE the user hits "Provision" so a missing connection is a
  // guided setup step, and consumer @gmail.com senders see their real quota.
  const senderConn = campaign.createdById
    ? await prisma.googleSendingConnection.findUnique({
        where: {
          organizationId_userId: {
            organizationId: org.id,
            userId: campaign.createdById,
          },
        },
        select: { googleEmail: true, transport: true, brokenAt: true },
      })
    : null;
  const googleMissing = !provisioned && !senderConn;
  // How this campaign sends (or will send, once set up).
  const senderTransport = provisioned ? campaign.transport : senderConn?.transport;
  const sendsDirect = senderTransport === "GMAIL_API" || senderTransport === "SHARED_SCRIPT";
  const senderBroken = Boolean(sendsDirect && senderConn?.brokenAt);
  const consumerSender = senderConn
    ? isConsumerGmail(senderConn.googleEmail)
    : false;

  const contactRows: ContactRow[] = contacts.map((c) => ({
    id: c.id,
    email: c.email,
    name: [c.firstName, c.lastName].filter(Boolean).join(" "),
    company: c.company ?? "",
    status: c.status,
    step: c.currentStep,
  }));

  return (
    <div className="space-y-6">
      {/* Live metrics via Supabase Realtime — instant on each recorded event,
          with a slow fallback poll for resilience. */}
      <RealtimeRefresh campaignId={campaign.id} />

      <PageHeader
        breadcrumb={
          <Link
            href="/campaigns"
            className="inline-flex items-center gap-1 text-body font-medium text-muted transition-colors hover:text-ink"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
            Campaigns
          </Link>
        }
        title={campaign.name}
        actions={
          <>
            <CampaignActions campaignId={campaign.id} status={campaign.status} />
          </>
        }
      />

      {/* Meta */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-body text-muted">
        <StatusBadge status={campaign.status} />
        <span className="text-line-strong">·</span>
        <span className="tabular-nums">{formatNumber(total)} contacts</span>
        <span className="text-line-strong">·</span>
        <span>{campaign.steps.length + 1}-step sequence</span>
        <span className="text-line-strong">·</span>
        <span>
          {campaign.fromAlias
            ? `from ${campaign.fromAlias}`
            : "from your primary address"}
        </span>
      </div>

      {/* Config health */}
      {!health.ok && (
        <Banner
          icon={ExclamationTriangleIcon}
          tone="strong"
          title="Tracking is not configured — analytics won't update"
          action={
            provisioned && !directCampaign ? <ResyncButton campaignId={campaign.id} /> : undefined
          }
        >
          {health.reason}
          {provisioned && !directCampaign &&
            " Once the live domain is set, click Re-sync settings to push it into this campaign's Sheet."}
        </Banner>
      )}

      {/* Google not connected — the blocking setup step, surfaced with a CTA
          before the user ever hits Provision and gets a raw error. */}
      {googleMissing && (
        <Banner
          icon={ExclamationTriangleIcon}
          tone="strong"
          title="Connect your Google account to go live"
          action={
            <ButtonLink href="/settings/google" variant="accent" size="sm">
              Connect Google
              <ArrowTopRightOnSquareIcon className="h-4 w-4" strokeWidth={1.5} />
            </ButtonLink>
          }
        >
          Provisioning creates this campaign's Sheet + sender script in your
          Drive and sends from your own Gmail. Link your Google account once in
          Settings → Google, then come back and provision.
        </Banner>
      )}

      {/* Direct sender whose Google grant died — nothing sends until reconnect. */}
      {senderBroken && (
        <Banner
          icon={ExclamationTriangleIcon}
          tone="strong"
          title="Sending is paused: reconnect Gmail"
          action={
            <ButtonLink href="/settings/google" variant="accent" size="sm">
              Reconnect
              <ArrowTopRightOnSquareIcon className="h-4 w-4" strokeWidth={1.5} />
            </ButtonLink>
          }
        >
          Google stopped accepting inboxrow's access to {senderConn?.googleEmail}.
          Queued contacts resume where they left off once it's reconnected.
        </Banner>
      )}

      {/* Consumer @gmail.com sender — set the real quota expectation. */}
      {consumerSender && (
        <Banner
          icon={EnvelopeIcon}
          tone="strong"
          title="Personal Gmail account — around 100 emails/day"
        >
          {senderConn?.googleEmail} is a personal @gmail.com account, which
          Google limits to roughly 100 recipients per day from Apps Script (we
          pace to 90 to protect the account). The 1,500/day limit requires
          sending from a Google Workspace account.
        </Banner>
      )}

      {/* Setup — the blocking path to live, front and center until done. */}
      {setupPending && (
        <Card className="overflow-hidden">
          <CardHeader
            icon={RocketLaunchIcon}
            title="Go live"
            action={
              <span className="text-caption text-faint">One-time setup</span>
            }
            className="border-b border-line pb-3"
          />
          <ol className="grid gap-4 p-4 md:grid-cols-3 md:p-5">
            <SetupStep
              n={1}
              state={provisioned ? "done" : "current"}
              title={sendsDirect ? "Go live" : "Set up sending"}
              description={
                senderTransport === "SHARED_SCRIPT"
                  ? "Sends through inboxrow's shared script, which you authorized when you connected. Nothing is added to your Drive."
                  : sendsDirect
                  ? "Sends directly through your connected Gmail. Nothing is added to your Drive."
                  : "Connects this campaign to your sending script in Google Apps Script. Your first campaign creates it; later ones reuse it."
              }
              action={!provisioned && <ProvisionButton campaignId={campaign.id} />}
            />
            <SetupStep
              n={2}
              state={authorized ? "done" : provisioned ? "current" : "todo"}
              title="Authorize Gmail"
              description={
                sendsDirect
                  ? "Already done when you connected your Gmail."
                  : "Once per Google account — later campaigns skip this step. Sending runs on your own account and quota."
              }
              action={
                provisioned &&
                !authorized && <AuthorizeButton campaignId={campaign.id} />
              }
            />
            <SetupStep
              n={3}
              state="todo"
              title="Watch replies land"
              description="Mail goes out inside your send window; opens and replies stream back onto this page."
            />
          </ol>
        </Card>
      )}

      {/* The row — this campaign as one inbox row filling up. */}
      <Card className="overflow-hidden">
        <CardHeader
          icon={InboxIcon}
          title="The row"
          action={
            live ? (
              <span className="inline-flex items-center gap-1.5 text-caption font-medium text-success-text">
                <span
                  className="h-1.5 w-1.5 animate-pulse-glow rounded-full bg-success-text"
                  aria-hidden
                />
                Live
              </span>
            ) : undefined
          }
        />
        <RowMeter counts={counts} size="lg" legend className="px-4 pb-4 md:px-5 md:pb-5" />
      </Card>

      {/* Rates */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label="Sent"
          value={formatNumber(sent)}
          sub={`of ${formatNumber(total)} contacts`}
          ratio={pct(sent, total)}
        />
        <Stat
          label="Open rate"
          value={`${pct(opened, sent)}%`}
          sub={`${formatNumber(opened)} opened`}
          ratio={pct(opened, sent)}
        />
        <Stat
          label="Click rate"
          value={`${pct(clicked, sent)}%`}
          sub={`${formatNumber(clicked)} clicked`}
          ratio={pct(clicked, sent)}
        />
        <Stat
          label="Reply rate"
          value={`${pct(replied, sent)}%`}
          sub={`${formatNumber(replied)} replied`}
          ratio={pct(replied, sent)}
          accent
        />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Monitor column */}
        <div className="min-w-0 space-y-6">
          <Card className="overflow-hidden">
            <CardHeader
              icon={ChartBarIcon}
              title="Activity"
              action={
                <span className="text-caption text-faint">Last 30 days</span>
              }
              className="border-b border-line pb-3"
            />
            <div className="p-4 md:p-5">
              <EventsChart data={chartData} />
            </div>
          </Card>

          <ContactsTable rows={contactRows} total={total} />
        </div>

        {/* Manage column */}
        <div className="min-w-0 space-y-6">
          {/* Sequence timeline */}
          <Card className="overflow-hidden">
            <CardHeader icon={QueueListIcon} title="Sequence" />
            <ol className="px-4 pb-4 md:px-5 md:pb-5">
              <SequenceStep
                icon={EnvelopeIcon}
                caption="Day 0 · everyone"
                title={
                  campaign.subject === "{{__subject}}"
                    ? "Per-recipient subject (from CSV)"
                    : campaign.subject
                }
                muted={campaign.subject === "{{__subject}}"}
                first
                last={campaign.steps.length === 0}
              />
              {campaign.steps.map((s, i) => (
                <SequenceStep
                  key={s.id}
                  icon={ArrowUturnRightIcon}
                  caption={`+${s.delayDays}d · ${s.condition
                    .replace("_", " ")
                    .toLowerCase()}`}
                  title={s.subject || "Replies in the same thread"}
                  muted={!s.subject}
                  last={i === campaign.steps.length - 1}
                />
              ))}
            </ol>
          </Card>

          {/* Engine — quiet once setup is complete */}
          {provisioned && authorized && (
            <Card className="overflow-hidden">
              <CardHeader icon={CpuChipIcon} title="Engine" />
              <div className="px-4 pb-4 md:px-5 md:pb-5">
                <div className="flex items-start gap-2.5 text-body">
                  <CheckCircleIcon
                    className="mt-0.5 h-4 w-4 shrink-0 text-success-text"
                    strokeWidth={1.5}
                  />
                  <p className="text-muted">
                    Gmail authorized{" "}
                    {campaign.authorizedAt!.toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                    . Mail goes out on your account automatically.
                  </p>
                </div>
                {health.ok && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <ResyncButton campaignId={campaign.id} />
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Exits */}
          {(removedTotal > 0 || exits.length > 0) && (
            <Card className="overflow-hidden">
              <CardHeader
                icon={ArrowRightStartOnRectangleIcon}
                title="Out of sequence"
              />
              <div className="px-4 pb-4 md:px-5 md:pb-5">
              <p className="text-body leading-relaxed text-muted">
                {formatNumber(removedTotal)}{" "}
                {removedTotal === 1 ? "contact" : "contacts"} will receive no
                further follow-ups.
              </p>
              <ul className="mt-3 space-y-2">
                {exits.map((e) => (
                  <li
                    key={e.label}
                    className="flex items-center gap-2.5 text-body"
                  >
                    <span
                      className={cn("h-2 w-2 rounded-[3px]", e.dot)}
                      aria-hidden
                    />
                    <span className="flex-1 text-muted">{e.label}</span>
                    <span className="font-medium tabular-nums text-ink">
                      {formatNumber(e.n)}
                    </span>
                  </li>
                ))}
              </ul>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Setup step ──────────────────────────────────────────────────────── */

function SetupStep({
  n,
  state,
  title,
  description,
  action,
}: {
  n: number;
  state: "done" | "current" | "todo";
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "rounded-xl border p-4 transition-colors",
        state === "current"
          ? "border-accent-200 bg-accent-50/40"
          : "border-line bg-canvas/50",
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
            state === "done" && "bg-accent-700 text-white",
            state === "current" &&
              "bg-surface text-accent-700 ring-2 ring-accent-500",
            state === "todo" && "border border-line bg-surface text-faint",
          )}
        >
          {state === "done" ? (
            <CheckIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
          ) : (
            n
          )}
        </span>
        <span
          className={cn(
            "text-body font-semibold",
            state === "todo" ? "text-muted" : "text-ink",
          )}
        >
          {title}
        </span>
      </div>
      <p className="mt-2 text-body leading-relaxed text-muted">
        {description}
      </p>
      {action && <div className="mt-3">{action}</div>}
    </li>
  );
}

/* ── Sequence timeline row ───────────────────────────────────────────── */

function SequenceStep({
  icon: Icon,
  caption,
  title,
  first = false,
  last = false,
  muted = false,
}: {
  icon: typeof EnvelopeIcon;
  caption: string;
  title: string;
  first?: boolean;
  last?: boolean;
  muted?: boolean;
}) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {/* rail */}
      {!last && (
        <span
          className="absolute left-[13px] top-8 h-[calc(100%-24px)] w-px bg-line"
          aria-hidden
        />
      )}
      <span
        className={cn(
          "z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
          first
            ? "bg-accent-soft text-accent-700 ring-accent-500/20"
            : "bg-surface text-muted ring-line",
        )}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="eyebrow">{caption}</div>
        <div
          className={cn(
            "mt-0.5 truncate text-body",
            muted ? "italic text-muted" : "font-medium text-ink",
          )}
          title={title}
        >
          {title}
        </div>
      </div>
    </li>
  );
}
