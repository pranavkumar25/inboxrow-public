import { requireOrg } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { Card, SectionTitle, buttonClass } from "@/components/ui";
import { saveNotificationPreferencesAction } from "./actions";

export const dynamic = "force-dynamic";

const OPTIONS = [
  {
    name: "notifyCampaignLaunched",
    label: "Campaign launched",
    hint: "When a campaign finishes provisioning and starts sending.",
  },
  {
    name: "notifyCampaignCompleted",
    label: "Campaign completed",
    hint: "When every contact has finished the sequence.",
  },
  {
    name: "notifyCampaignProblems",
    label: "Problems and delivery issues",
    hint: "Provisioning failures, sends failing, bounce spikes, daily send limits, and a Google connection that needs reconnecting.",
  },
] as const;

export default async function NotificationSettingsPage() {
  const { user } = await requireOrg();
  const prefs = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      notifyCampaignLaunched: true,
      notifyCampaignCompleted: true,
      notifyCampaignProblems: true,
    },
  });

  return (
    <div className="max-w-2xl space-y-6">
      <Card className="p-5">
        <SectionTitle>Campaign notifications</SectionTitle>
        <p className="mt-2 text-sm text-muted">
          Emails about campaigns you own, plus every campaign in this
          organization if you are an owner or admin. Sent to{" "}
          <span className="font-medium text-ink">{user.email}</span>.
        </p>

        <form action={saveNotificationPreferencesAction} className="mt-5">
          <div className="space-y-4">
            {OPTIONS.map((opt) => (
              <label
                key={opt.name}
                htmlFor={opt.name}
                className="flex cursor-pointer gap-3 rounded-lg border border-line p-4 transition-colors hover:bg-hover"
              >
                <input
                  id={opt.name}
                  name={opt.name}
                  type="checkbox"
                  defaultChecked={prefs?.[opt.name] ?? true}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">
                    {opt.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                    {opt.hint}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button type="submit" className={buttonClass("primary")}>
              Save preferences
            </button>
            <p className="text-xs text-faint">
              Account email — verification, password resets and invitations —
              is always sent.
            </p>
          </div>
        </form>
      </Card>
    </div>
  );
}
