import { UsersIcon } from "@heroicons/react/24/outline";
import {
  Card,
  SectionTitle,
  Badge,
  Avatar,
  Banner,
} from "@/components/ui";
import { formatDate } from "@/lib/utils";
import { requireOrg } from "@/server/auth-helpers";
import { getAccountInfo } from "@/server/settings";

export const dynamic = "force-dynamic";

export default async function TeamSettingsPage() {
  const { user } = await requireOrg();
  const account = await getAccountInfo(user.id);
  const name = user.name ?? user.email ?? "You";
  const email = user.email ?? "";

  return (
    <div className="max-w-3xl space-y-6">
      <Banner icon={UsersIcon}>
        inboxrow is a single-user workspace today. Your account owns its
        campaigns, audience, and templates on your own Gmail — shared team
        workspaces aren&apos;t available yet.
      </Banner>

      {/* Members */}
      <Card className="overflow-hidden">
        <div className="px-5 pt-5">
          <SectionTitle>Members · 1</SectionTitle>
        </div>
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-faint">
              <th className="px-5 py-2.5 font-medium">Member</th>
              <th className="px-3 py-2.5 font-medium">Role</th>
              <th className="px-3 py-2.5 font-medium">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr className="transition-colors hover:bg-hover">
              <td className="px-5 py-3">
                <div className="flex items-center gap-3">
                  <Avatar name={name} size="md" />
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink">{name}</div>
                    <div className="truncate text-xs text-muted">{email}</div>
                  </div>
                </div>
              </td>
              <td className="px-3 py-3">
                <Badge tone="neutral">Owner</Badge>
              </td>
              <td className="px-3 py-3 text-muted">
                {account ? formatDate(account.createdAt) : "—"}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}
