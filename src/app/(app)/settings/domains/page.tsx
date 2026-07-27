import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  GlobeAltIcon,
} from "@heroicons/react/24/outline";
import { requireOrg } from "@/server/auth-helpers";
import { configHealth } from "@/server/config";
import {
  Card,
  SectionTitle,
  Badge,
  Banner,
  EmptyState,
  cn,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DomainsSettingsPage() {
  await requireOrg();
  const health = configHealth();

  const checks = [
    {
      key: "TRACKING_BASE_URL",
      ok: Boolean(health.baseUrl) && health.ok,
      value: health.baseUrl || "(not set)",
      hint: "Public https domain used for the open pixel, click redirects, and the ingest callback.",
    },
    {
      key: "INGEST_SECRET",
      ok: Boolean(process.env.INGEST_SECRET),
      value: process.env.INGEST_SECRET ? "•••• set" : "(not set)",
      hint: "Shared secret the Apps Script uses to authenticate event callbacks.",
    },
    {
      key: "Google OAuth",
      ok: Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      ),
      value: process.env.GOOGLE_CLIENT_ID ? "configured" : "(not set)",
      hint: "Lets users sign in and lets the app provision the campaign Sheet + script.",
    },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      {/* Authenticated domains */}
      <Card className="p-5">
        <SectionTitle>Authenticated domains</SectionTitle>
        <p className="mt-2 text-sm text-muted">
          inboxrow sends from your own Gmail, so its existing SPF, DKIM, and
          DMARC apply automatically. Custom sending domains aren&apos;t set up
          for your account yet.
        </p>
        <div className="mt-4">
          <EmptyState
            icon={GlobeAltIcon}
            title="No custom domains"
            description="You're sending on your Gmail's authenticated domain. Add a custom domain here once domain management is available."
          />
        </div>
      </Card>

      {/* Tracking & delivery health (live env checks) */}
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <SectionTitle>Tracking &amp; delivery</SectionTitle>
          <Badge tone={health.ok ? "success" : "warning"}>
            {health.ok ? "Healthy" : "Needs attention"}
          </Badge>
        </div>

        {!health.ok && (
          <div className="mt-4">
            <Banner icon={ExclamationTriangleIcon} tone="strong">
              {health.reason}
            </Banner>
          </div>
        )}

        <ul className="mt-4 divide-y divide-line">
          {checks.map((c) => (
            <li key={c.key} className="flex items-start gap-3 py-3">
              <span
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                  c.ok
                    ? "bg-success-text text-white"
                    : "border border-line-strong text-faint",
                )}
              >
                {c.ok ? (
                  <CheckCircleIcon className="h-4 w-4" />
                ) : (
                  <ExclamationTriangleIcon className="h-3 w-3" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-body font-medium text-ink">
                    {c.key}
                  </span>
                  <span className="truncate text-body text-muted">
                    {c.value}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-faint">
                  {c.hint}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
