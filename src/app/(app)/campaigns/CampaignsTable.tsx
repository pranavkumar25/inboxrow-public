"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pct } from "@/lib/utils";
import {
  RowMeter,
  SearchInput,
  StatusBadge,
  Table,
  TableShell,
  TBody,
  TD,
  TH,
  THead,
  cn,
  type FunnelCounts,
} from "@/components/ui";

export type CampaignRow = {
  id: string;
  name: string;
  status: string;
  contacts: number;
  replied: number;
  counts: FunnelCounts;
  created: string;
};

const FILTERS = ["All", "Draft", "Active", "Paused", "Completed"] as const;

export function CampaignsTable({ campaigns }: { campaigns: CampaignRow[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (filter !== "All" && c.status !== filter.toUpperCase()) return false;
      if (needle && !c.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [campaigns, q, filter]);

  const countFor = (f: (typeof FILTERS)[number]) =>
    f === "All"
      ? campaigns.length
      : campaigns.filter((c) => c.status === f.toUpperCase()).length;

  return (
    <TableShell
      toolbar={
        <>
          <SearchInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search campaigns"
            aria-label="Search campaigns"
            wrapperClassName="w-full sm:max-w-[240px]"
            className="h-8 border-transparent bg-subtle/70 shadow-none focus:border-accent-500 focus:bg-surface"
          />
          <div className="ml-auto flex flex-wrap gap-1">
            {FILTERS.map((f) => {
              const n = countFor(f);
              const active = filter === f;
              return (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-body font-medium transition-colors duration-fast",
                    active
                      ? "bg-hover-strong text-ink"
                      : "text-muted hover:bg-hover hover:text-ink",
                    n === 0 && !active && "opacity-50",
                  )}
                >
                  {f}
                  <span
                    className={cn(
                      "tabular-nums text-xs",
                      active ? "text-muted" : "text-faint",
                    )}
                  >
                    {n}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      }
      footer={
        <span className="tabular-nums">
          Showing {rows.length} of {campaigns.length} campaigns
        </span>
      }
    >
      <Table>
        <THead>
          <TH className="pl-5">Campaign</TH>
          <TH className="w-[34%] min-w-[180px]">The row</TH>
          <TH align="right">Replied</TH>
          <TH>Status</TH>
          <TH align="right" className="pr-5">
            Created
          </TH>
        </THead>
        <TBody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={5}
                className="px-4 py-12 text-center text-sm text-faint"
              >
                No campaigns match.
              </td>
            </tr>
          ) : (
            rows.map((c) => (
              <tr
                key={c.id}
                onClick={() => router.push(`/campaigns/${c.id}`)}
                className="group cursor-pointer"
              >
                <TD className="max-w-[280px] pl-5">
                  <Link
                    href={`/campaigns/${c.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="block truncate font-medium text-ink transition-colors group-hover:text-accent-600"
                  >
                    {c.name}
                  </Link>
                  <div className="mt-0.5 text-micro text-faint tabular-nums">
                    {c.contacts.toLocaleString()} contacts
                  </div>
                </TD>
                <TD>
                  <RowMeter counts={c.counts} size="sm" />
                </TD>
                <TD align="right">
                  <span className="font-medium tabular-nums text-ink">
                    {c.replied.toLocaleString()}
                  </span>
                  <span className="ml-1.5 text-micro tabular-nums text-faint">
                    {pct(c.replied, c.contacts)}%
                  </span>
                </TD>
                <TD>
                  <StatusBadge status={c.status} />
                </TD>
                <TD align="right" className="pr-5 tabular-nums text-faint">
                  {c.created}
                </TD>
              </tr>
            ))
          )}
        </TBody>
      </Table>
    </TableShell>
  );
}
