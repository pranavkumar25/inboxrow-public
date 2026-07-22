import { requireOrg } from "@/server/auth-helpers";
import { getAccountInfo } from "@/server/settings";
import { formatDate } from "@/lib/utils";
import { Card, SectionTitle, Avatar, Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AccountSettingsPage() {
  const { user } = await requireOrg();
  const account = await getAccountInfo(user.id);
  const name = user.name ?? "";
  const email = user.email ?? "";
  const connected = account?.googleConnected ?? false;

  return (
    <div className="max-w-2xl space-y-6">
      {/* Profile — managed by Google, so shown, not edited. */}
      <Card className="p-5">
        <SectionTitle>Profile</SectionTitle>
        <div className="mt-4 flex items-center gap-4">
          <Avatar name={email || name || "?"} size="lg" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink">
              {name || "Unnamed"}
            </div>
            <div className="truncate font-mono text-xs text-muted">{email}</div>
          </div>
        </div>
        <p className="mt-4 text-xs text-faint">
          Name and email come from your Google account.
          {account && <> Member since {formatDate(account.createdAt)}.</>}
        </p>
      </Card>

      {/* Sending model */}
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <SectionTitle>Sending model</SectionTitle>
          <Badge tone={connected ? "success" : "warning"}>
            {connected ? "Connected" : "Not connected"}
          </Badge>
        </div>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Provider</dt>
            <dd className="font-medium text-ink">Your Gmail · via Apps Script</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Account</dt>
            <dd className="font-medium text-ink">{email || "—"}</dd>
          </div>
        </dl>
        <p className="mt-4 text-xs leading-relaxed text-faint">
          Campaigns send from your own Gmail on your own quota — schedule,
          send window, and daily cap are set per campaign when you create it.
        </p>
      </Card>
    </div>
  );
}
