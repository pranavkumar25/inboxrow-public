import { InformationCircleIcon } from "@heroicons/react/24/outline";
import {
  Card,
  SectionTitle,
  Stat,
  Banner,
} from "@/components/ui";
import { formatNumber } from "@/lib/utils";
import { requireOrg } from "@/server/auth-helpers";
import { getUsageStats } from "@/server/settings";

export const dynamic = "force-dynamic";

export default async function BillingSettingsPage() {
  const { org } = await requireOrg();
  const usage = await getUsageStats(org.id);

  return (
    <div className="max-w-3xl space-y-6">
      <Banner icon={InformationCircleIcon}>
        inboxrow sends through your own Gmail, so there&apos;s no metered plan or
        invoice. Your only sending limit is Gmail&apos;s own daily quota
        (~500/day on personal accounts, ~2,000/day on Workspace).
      </Banner>

      {/* Usage to date — real, DB-backed counts */}
      <Card className="p-5">
        <SectionTitle>Usage to date</SectionTitle>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label="Emails sent" value={formatNumber(usage.emailsSent)} />
          <Stat label="Contacts" value={formatNumber(usage.subscribers)} />
          <Stat label="Campaigns" value={formatNumber(usage.campaigns)} />
        </div>
      </Card>
    </div>
  );
}
