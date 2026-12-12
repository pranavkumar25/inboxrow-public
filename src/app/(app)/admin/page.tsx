import {
  EyeIcon,
  UsersIcon,
  PaperAirplaneIcon,
  BuildingOffice2Icon,
} from "@heroicons/react/24/outline";
import { requireAdmin, getOrgContext } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { impersonateOrgAction, setOrgSendingPolicyAction } from "@/server/actions";
import { ALL_METHODS, METHOD_LABEL } from "@/server/sendingMethods";
import {
  PageHeader,
  Card,
  Badge,
  Button,
  Avatar,
  Banner,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requireAdmin();
  const ctx = await getOrgContext();
  const isImpersonating = ctx?.isImpersonating ?? false;

  const orgs = await prisma.organization.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      createdAt: true,
      googleClientId: true,
      gmailDirectTrustedAt: true,
      allowedSendingMethods: true,
      defaultSendingMethod: true,
      _count: { select: { members: true, campaigns: true, subscribers: true } },
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin"
        title="Organizations"
        subtitle="Open any organization to view and manage it as a member. Access is granted by the ADMIN_EMAILS allowlist."
      />

      {isImpersonating && (
        <Banner
          icon={EyeIcon}
          tone="strong"
          title={`You're viewing ${ctx?.org.name ?? "another organization"}`}
        >
          Every page now shows that organization. Use “Stop viewing” in the top
          bar to return to your own.
        </Banner>
      )}

      <Card className="overflow-hidden p-0">
        <div className="flex items-center gap-3 border-b border-line px-5 py-2.5">
          <span className="eyebrow flex-1">Organization</span>
          <span className="eyebrow hidden w-48 sm:block">Activity</span>
          <span className="eyebrow w-24 text-right">Action</span>
        </div>

        <div className="divide-y divide-line">
          {orgs.map((o) => {
            const isCurrent = ctx?.org.id === o.id;
            return (
              <div
                key={o.id}
                className="group relative flex items-center gap-4 px-5 py-3.5"
              >
                <Avatar name={o.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-ink">
                      {o.name}
                    </span>
                    <Badge tone={o.googleClientId ? "success" : "neutral"}>
                      {o.googleClientId ? "BYO Google" : "Centralized"}
                    </Badge>
                    {isCurrent && <Badge tone="neutral">Viewing</Badge>}
                    <Badge tone={o.allowedSendingMethods.length ? "accent" : "neutral"}>
                      {o.allowedSendingMethods.length ? "Managed sending" : "Automatic sending"}
                    </Badge>
                  </div>
                  <div className="truncate font-mono text-xs text-faint">
                    {o.slug ?? o.id}
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-muted hover:text-ink">
                      Sending methods
                    </summary>
                    <form action={setOrgSendingPolicyAction} className="mt-2 space-y-2 rounded-lg border border-line p-3">
                      <input type="hidden" name="organizationId" value={o.id} />
                      <p className="text-xs leading-relaxed text-faint">
                        Tick the methods this customer's members may use. None
                        ticked = automatic (self-serve: best available method,
                        never the shared script). Doesn't affect existing
                        connections or running campaigns.
                      </p>
                      {ALL_METHODS.map((m) => (
                        <label key={m} className="flex items-center gap-2 text-sm text-ink">
                          <input
                            type="checkbox"
                            name="methods"
                            value={m}
                            defaultChecked={o.allowedSendingMethods.includes(m)}
                          />
                          {METHOD_LABEL[m]}
                          {m === "DIRECT_BYO" && !o.googleClientId && (
                            <span className="text-xs text-faint">(needs their own Google app)</span>
                          )}
                          {m === "DIRECT" && !o.allowedSendingMethods.length && o.gmailDirectTrustedAt && (
                            <span className="text-xs text-faint">(trust confirmed by customer)</span>
                          )}
                        </label>
                      ))}
                      <label className="flex items-center gap-2 text-sm text-ink">
                        Default
                        <select
                          name="defaultMethod"
                          defaultValue={o.defaultSendingMethod ?? ""}
                          className="rounded border border-line bg-white px-2 py-1 text-sm"
                        >
                          <option value="">First ticked</option>
                          {ALL_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {METHOD_LABEL[m]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button type="submit" variant="secondary" size="sm">
                        Save
                      </Button>
                    </form>
                  </details>
                </div>

                <div className="hidden w-48 items-center gap-4 font-mono text-xs text-muted tabular-nums sm:flex">
                  <span className="inline-flex items-center gap-1">
                    <UsersIcon className="h-3.5 w-3.5 text-faint" strokeWidth={1.5} />
                    {o._count.members}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <PaperAirplaneIcon className="h-3.5 w-3.5 text-faint" strokeWidth={1.5} />
                    {o._count.campaigns}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <BuildingOffice2Icon className="h-3.5 w-3.5 text-faint" strokeWidth={1.5} />
                    {o._count.subscribers.toLocaleString()}
                  </span>
                </div>

                <div className="w-24 text-right">
                  {isCurrent ? (
                    <span className="font-mono text-xs text-faint">current</span>
                  ) : (
                    <form action={impersonateOrgAction}>
                      <input type="hidden" name="organizationId" value={o.id} />
                      <Button type="submit" variant="secondary" size="sm">
                        <EyeIcon className="h-4 w-4" strokeWidth={1.5} />
                        View as
                      </Button>
                    </form>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <p className="font-mono text-micro leading-relaxed text-faint">
        Grant platform admin by adding an email to ADMIN_EMAILS in the
        environment. Organizations appear here once created.
      </p>
    </div>
  );
}
