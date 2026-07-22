"use client";

import { useMemo, useState } from "react";
import {
  SearchInput,
  Select,
  StatusBadge,
  Table,
  TableShell,
  TBody,
  TD,
  TH,
  THead,
} from "@/components/ui";

export type ContactRow = {
  id: string;
  email: string;
  name: string;
  company: string;
  status: string;
  step: number;
};

const STATUS_LABEL: Record<string, string> = {
  QUEUED: "Queued",
  SENT: "Sent",
  OPENED: "Opened",
  CLICKED: "Clicked",
  REPLIED: "Replied",
  BOUNCED: "Bounced",
  UNSUBSCRIBED: "Unsubscribed",
  FAILED: "Failed",
  COMPLETED: "Completed",
};

export function ContactsTable({
  rows,
  total,
}: {
  rows: ContactRow[];
  total: number;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ALL");

  const statuses = useMemo(
    () => Array.from(new Set(rows.map((r) => r.status))),
    [rows],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (status !== "ALL" && r.status !== status) return false;
      if (
        needle &&
        !`${r.email} ${r.name} ${r.company}`.toLowerCase().includes(needle)
      )
        return false;
      return true;
    });
  }, [rows, q, status]);

  return (
    <TableShell
      toolbar={
        <>
          <SearchInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search contacts"
            aria-label="Search contacts"
            wrapperClassName="w-full sm:max-w-[240px]"
            className="h-8 border-transparent bg-subtle/70 shadow-none focus:border-accent-500 focus:bg-surface"
          />
          <div className="ml-auto w-40">
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Filter by status"
              className="h-8 border-transparent bg-subtle/70 shadow-none focus:border-accent-500 focus:bg-surface"
            >
              <option value="ALL">All statuses</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s] ?? s}
                </option>
              ))}
            </Select>
          </div>
        </>
      }
      footer={
        <p className="tabular-nums">
          Showing {filtered.length.toLocaleString()}
          {total > rows.length
            ? ` of the first ${rows.length.toLocaleString()} (${total.toLocaleString()} total)`
            : ` of ${total.toLocaleString()}`}
        </p>
      }
    >
      <Table>
        <THead>
          <TH className="pl-5">Email</TH>
          <TH>Name</TH>
          <TH>Company</TH>
          <TH>Status</TH>
          <TH align="right" className="pr-5">
            Step
          </TH>
        </THead>
        <TBody>
          {filtered.length === 0 ? (
            <tr>
              <td
                colSpan={5}
                className="px-4 py-10 text-center text-body text-faint"
              >
                No contacts match — clear the search or pick another status.
              </td>
            </tr>
          ) : (
            filtered.map((c) => (
              <tr key={c.id}>
                <TD className="py-2.5 pl-5 font-medium text-ink">{c.email}</TD>
                <TD className="py-2.5 text-muted">{c.name || "—"}</TD>
                <TD className="py-2.5 text-muted">{c.company || "—"}</TD>
                <TD className="py-2.5">
                  <StatusBadge status={c.status} />
                </TD>
                <TD align="right" className="py-2.5 pr-5 tabular-nums text-faint">
                  {c.step}
                </TD>
              </tr>
            ))
          )}
        </TBody>
      </Table>
    </TableShell>
  );
}
