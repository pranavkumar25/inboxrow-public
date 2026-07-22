import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeftIcon,
  FunnelIcon,
  PaperAirplaneIcon,
} from "@heroicons/react/24/outline";
import {
  Card,
  EmptyState,
  IconTile,
  StatusBadge,
  Tag,
  buttonClass,
} from "@/components/ui";
import { formatNumber } from "@/lib/utils";
import { requireUser } from "@/server/auth-helpers";
import { getSegment, listSegmentMembers } from "@/server/audience";
import { EditSegmentButton } from "../EditSegmentButton";
import { DeleteSegmentButton } from "../DeleteSegmentButton";

export const dynamic = "force-dynamic";

export default async function SegmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const segment = await getSegment(user.id, id);
  if (!segment) notFound();

  const members = await listSegmentMembers(user.id, id);

  return (
    <div className="space-y-6">
      <Link
        href="/audience/segments"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-ink"
      >
        <ArrowLeftIcon className="h-4 w-4" strokeWidth={1.5} />
        Segments
      </Link>

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <IconTile icon={FunnelIcon} tone="accent" />
          <div>
            <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">
              {segment.name}
            </h1>
            {segment.description && (
              <p className="mt-1 text-sm text-muted">{segment.description}</p>
            )}
            <p className="mt-2 text-xs text-faint">
              Matches {segment.match === "all" ? "ALL" : "ANY"} of{" "}
              {segment.conditions.length} condition
              {segment.conditions.length === 1 ? "" : "s"} ·{" "}
              <span className="tabular-nums">{formatNumber(segment.count)}</span>{" "}
              contacts
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <EditSegmentButton segment={segment} variant="button" />
          <DeleteSegmentButton
            id={segment.id}
            name={segment.name}
            variant="button"
            redirectTo="/audience/segments"
          />
          <Link
            href={`/campaigns/new?segment=${segment.id}`}
            className={buttonClass("primary", "md")}
          >
            <PaperAirplaneIcon className="h-4 w-4" strokeWidth={1.5} />
            New campaign
          </Link>
        </div>
      </div>

      {/* Conditions */}
      {segment.conditions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {segment.conditions.map((c, i) => (
            <Tag key={i}>
              {c.field} {c.op} {c.value}
            </Tag>
          ))}
        </div>
      )}

      {/* Members */}
      {members.length === 0 ? (
        <EmptyState
          icon={FunnelIcon}
          title="No matching contacts"
          description="No one currently qualifies for this segment. As contacts meet the conditions, they'll appear here automatically."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium uppercase tracking-wide text-faint">
                  <th className="px-4 py-2.5 font-medium">Contact</th>
                  <th className="px-4 py-2.5 font-medium">Company</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Opens</th>
                  <th className="px-4 py-2.5 text-right font-medium">Clicks</th>
                  <th className="px-4 py-2.5 font-medium">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {members.map((m) => {
                  const name = [m.firstName, m.lastName]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <tr key={m.id} className="transition-colors hover:bg-hover">
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink">
                          {name || m.email}
                        </div>
                        {name && (
                          <div className="font-mono text-xs text-faint">
                            {m.email}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">{m.company || "—"}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={m.status} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted">
                        {formatNumber(m.opens)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted">
                        {formatNumber(m.clicks)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {m.tags.slice(0, 3).map((t) => (
                            <Tag key={t}>{t}</Tag>
                          ))}
                          {m.tags.length > 3 && (
                            <span className="text-xs text-faint">
                              +{m.tags.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
