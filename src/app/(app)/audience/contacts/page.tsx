import {
  ArrowUpTrayIcon,
  UsersIcon,
  CheckBadgeIcon,
  EnvelopeOpenIcon,
  CursorArrowRaysIcon,
} from "@heroicons/react/24/outline";
import { ButtonLink, Stat } from "@/components/ui";
import { requireUser } from "@/server/auth-helpers";
import {
  listSubscribers,
  audienceStats as getAudienceStats,
} from "@/server/audience";
import { ContactsTable } from "./ContactsTable";
import { AddContactButton } from "./AddContactButton";
import { SyncAudienceButton } from "./SyncAudienceButton";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const user = await requireUser();
  const [contacts, audienceStats] = await Promise.all([
    listSubscribers(user.id),
    getAudienceStats(user.id),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">Everyone in your audience.</p>
        <div className="flex shrink-0 items-center gap-2">
          <SyncAudienceButton />
          <ButtonLink href="/audience/import" variant="secondary" size="sm">
            <ArrowUpTrayIcon className="h-4 w-4" strokeWidth={1.5} />
            Import
          </ButtonLink>
          <AddContactButton />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          accent
          label="Total contacts"
          value={audienceStats.total.toLocaleString("en-US")}
          icon={UsersIcon}
          delta={{ value: `${audienceStats.growthLast30}%`, dir: "up" }}
          sub="vs. last 30 days"
        />
        <Stat
          label="Subscribed"
          value={audienceStats.subscribed.toLocaleString("en-US")}
          icon={CheckBadgeIcon}
          sub={`${audienceStats.pending} pending · ${audienceStats.unsubscribed} unsubscribed`}
        />
        <Stat
          label="Avg. open rate"
          value={`${audienceStats.avgOpenRate}%`}
          icon={EnvelopeOpenIcon}
          sub="Across all sends"
        />
        <Stat
          label="Avg. click rate"
          value={`${audienceStats.avgClickRate}%`}
          icon={CursorArrowRaysIcon}
          sub="Across all sends"
        />
      </div>

      <ContactsTable contacts={contacts} />
    </div>
  );
}
