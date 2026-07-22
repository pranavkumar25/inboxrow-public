"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  UsersIcon,
  TagIcon,
  FunnelIcon,
  NoSymbolIcon,
  ArrowDownTrayIcon,
  XMarkIcon,
  ViewColumnsIcon,
  ChevronDownIcon,
  CheckIcon,
} from "@heroicons/react/24/outline";
import {
  Card,
  Avatar,
  Tag,
  Progress,
  StatusBadge,
  EmptyState,
  SearchInput,
  Select,
  Checkbox,
  Button,
  Field,
  Input,
  SelectionBar,
  cn,
  toast,
} from "@/components/ui";
import { Modal } from "@/components/Modal";
import { relativeTime } from "@/lib/utils";
import type { Subscriber, SubscriberStatus } from "@/data/subscribers";
import { setSubscriberStatusAction, tagSubscribersAction } from "../actions";

type SortKey = "recent" | "newest" | "opens";

const PAGE_SIZE = 50;

const STATUS_FILTERS: { label: string; value: "ALL" | SubscriberStatus }[] = [
  { label: "All", value: "ALL" },
  { label: "Subscribed", value: "SUBSCRIBED" },
  { label: "Pending", value: "PENDING" },
  { label: "Unsubscribed", value: "UNSUBSCRIBED" },
  { label: "Bounced", value: "BOUNCED" },
];

const fullName = (s: Subscriber) => `${s.firstName} ${s.lastName}`;

export function ContactsTable({
  contacts,
}: {
  contacts: Subscriber[];
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<"ALL" | SubscriberStatus>("ALL");
  const [tag, setTag] = React.useState("ALL");
  const [source, setSource] = React.useState("ALL");
  const [country, setCountry] = React.useState("ALL");
  const [sort, setSort] = React.useState<SortKey>("recent");
  const [visibleCols, setVisibleCols] = React.useState<Set<string>>(new Set());
  const [colMenu, setColMenu] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [pending, setPending] = React.useState(false);
  const [tagModal, setTagModal] = React.useState(false);
  const [page, setPage] = React.useState(0);

  // Any change to what's shown snaps back to the first page.
  React.useEffect(() => {
    setPage(0);
  }, [query, status, tag, source, country, sort]);

  // Everything we can categorise by is derived from the loaded rows, so the
  // filters always reflect exactly what was imported.
  const { tagOptions, sourceOptions, countryOptions, customKeys } =
    React.useMemo(() => {
      const tags = new Set<string>();
      const sources = new Set<string>();
      const countries = new Set<string>();
      const keys = new Set<string>();
      for (const s of contacts) {
        s.tags.forEach((t) => tags.add(t));
        if (s.source) sources.add(s.source);
        if (s.country) countries.add(s.country);
        Object.keys(s.fields).forEach((k) => keys.add(k));
      }
      const byName = (a: string, b: string) => a.localeCompare(b);
      return {
        tagOptions: [...tags].sort(byName),
        sourceOptions: [...sources].sort(byName),
        countryOptions: [...countries].sort(byName),
        customKeys: [...keys].sort(byName),
      };
    }, [contacts]);

  const shownCols = React.useMemo(
    () => customKeys.filter((k) => visibleCols.has(k)),
    [customKeys, visibleCols],
  );

  const activeFilters =
    (status !== "ALL" ? 1 : 0) +
    (tag !== "ALL" ? 1 : 0) +
    (source !== "ALL" ? 1 : 0) +
    (country !== "ALL" ? 1 : 0);

  function resetFilters() {
    setStatus("ALL");
    setTag("ALL");
    setSource("ALL");
    setCountry("ALL");
    setQuery("");
  }

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = contacts.filter((s) => {
      if (status === "BOUNCED") {
        if (s.status !== "BOUNCED" && s.status !== "CLEANED") return false;
      } else if (status !== "ALL" && s.status !== status) {
        return false;
      }
      if (tag !== "ALL" && !s.tags.includes(tag)) return false;
      if (source !== "ALL" && s.source !== source) return false;
      if (country !== "ALL" && s.country !== country) return false;
      if (!q) return true;
      return (
        fullName(s).toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.company.toLowerCase().includes(q) ||
        Object.values(s.fields).some((v) => v.toLowerCase().includes(q))
      );
    });

    const sorted = [...rows];
    if (sort === "recent") {
      sorted.sort(
        (a, b) => +new Date(b.lastActivityAt) - +new Date(a.lastActivityAt),
      );
    } else if (sort === "newest") {
      sorted.sort(
        (a, b) => +new Date(b.subscribedAt) - +new Date(a.subscribedAt),
      );
    } else {
      sorted.sort((a, b) => b.opens - a.opens);
    }
    return sorted;
  }, [contacts, query, status, tag, source, country, sort]);

  // One page of rows renders at a time; selection persists across pages.
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = React.useMemo(
    () => filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE),
    [filtered, currentPage],
  );

  // Keep selection scoped to currently-visible rows.
  const pageIds = React.useMemo(
    () => new Set(pageRows.map((s) => s.id)),
    [pageRows],
  );
  const visibleSelected = React.useMemo(
    () => filtered.filter((s) => selected.has(s.id)),
    [filtered, selected],
  );
  const pageSelected = React.useMemo(
    () => pageRows.filter((s) => selected.has(s.id)),
    [pageRows, selected],
  );
  const allSelected =
    pageRows.length > 0 && pageSelected.length === pageRows.length;
  const someSelected = pageSelected.length > 0 && !allSelected;

  const headerRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (headerRef.current) headerRef.current.indeterminate = someSelected;
  }, [someSelected]);

  // Close the column menu on outside click / Escape.
  const colMenuRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!colMenu) return;
    function onDown(e: MouseEvent) {
      if (!colMenuRef.current?.contains(e.target as Node)) setColMenu(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setColMenu(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [colMenu]);

  const toggleCol = (key: string) =>
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelected(new Set());

  const selectedIds = React.useMemo(
    () => visibleSelected.map((s) => s.id),
    [visibleSelected],
  );

  async function onUnsubscribe() {
    if (selectedIds.length === 0) return;
    setPending(true);
    await setSubscriberStatusAction(selectedIds, "UNSUBSCRIBED");
    setPending(false);
    toast({
      title: `Unsubscribed ${selectedIds.length} ${selectedIds.length === 1 ? "contact" : "contacts"}`,
      tone: "success",
    });
    clearSelection();
    router.refresh();
  }

  async function onApplyTag(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("tag") ?? "").trim();
    if (!name || selectedIds.length === 0) return;
    setPending(true);
    await tagSubscribersAction(selectedIds, name);
    setPending(false);
    setTagModal(false);
    toast({
      title: `Tagged ${selectedIds.length} ${selectedIds.length === 1 ? "contact" : "contacts"}`,
      description: `“${name}” applied.`,
      tone: "success",
    });
    clearSelection();
    router.refresh();
  }

  function onExport() {
    const header = [
      "email", "firstName", "lastName", "company", "country",
      "status", "opens", "clicks", "tags", "source", "subscribedAt",
      ...customKeys,
    ];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [header.join(",")];
    for (const s of visibleSelected) {
      lines.push(
        [
          s.email, s.firstName, s.lastName, s.company, s.country,
          s.status, String(s.opens), String(s.clicks),
          s.tags.join("; "), s.source, s.subscribedAt,
          ...customKeys.map((k) => s.fields[k] ?? ""),
        ]
          .map((v) => esc(String(v)))
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "contacts.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, company, or any field…"
              wrapperClassName="w-full sm:max-w-xs"
              aria-label="Search contacts"
            />
            <div className="flex items-center rounded-lg bg-seg-track p-0.5">
              {STATUS_FILTERS.map((f) => {
                const active = status === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setStatus(f.value)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-caption font-medium transition-all duration-fast ease-quiet",
                      active
                        ? "border border-line bg-surface text-ink shadow-segment"
                        : "border border-transparent text-muted hover:text-ink",
                    )}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {customKeys.length > 0 && (
              <div className="relative" ref={colMenuRef}>
                <button
                  type="button"
                  onClick={() => setColMenu((o) => !o)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-body font-medium text-ink transition-colors duration-fast hover:bg-hover",
                    colMenu && "bg-hover-strong",
                  )}
                  aria-haspopup="true"
                  aria-expanded={colMenu}
                >
                  <ViewColumnsIcon className="h-4 w-4" strokeWidth={1.5} />
                  Columns
                  {shownCols.length > 0 && (
                    <span className="tabular-nums text-accent-700">
                      ({shownCols.length})
                    </span>
                  )}
                  <ChevronDownIcon className="h-3.5 w-3.5 text-faint" strokeWidth={1.5} />
                </button>
                {colMenu && (
                  <div className="absolute right-0 z-20 mt-1.5 w-60 origin-top-right animate-scale-in rounded-lg border border-line bg-elevated p-1 shadow-pop">
                    <p className="px-2 py-1.5 text-caption font-medium text-muted">
                      Show imported fields as columns
                    </p>
                    <div className="max-h-64 overflow-y-auto">
                      {customKeys.map((k) => {
                        const on = visibleCols.has(k);
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => toggleCol(k)}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-body text-ink transition-colors duration-fast hover:bg-hover-strong"
                          >
                            <span
                              className={cn(
                                "flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                                on
                                  ? "border-accent-600 bg-accent-600 text-white"
                                  : "border-line-strong bg-surface",
                              )}
                            >
                              {on && <CheckIcon className="h-3 w-3" strokeWidth={3} />}
                            </span>
                            <span className="truncate">{k}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
            <FunnelIcon className="h-4 w-4 shrink-0 text-faint" strokeWidth={1.5} />
            <div className="w-44">
              <Select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sort contacts"
                className="h-9 py-0"
              >
                <option value="recent">Recently active</option>
                <option value="newest">Newest</option>
                <option value="opens">Most opens</option>
              </Select>
            </div>
          </div>
        </div>

        {/* Categorise-by filters, populated from the imported data */}
        {(tagOptions.length > 0 ||
          sourceOptions.length > 1 ||
          countryOptions.length > 1) && (
          <div className="flex flex-wrap items-center gap-2">
            {tagOptions.length > 0 && (
              <div className="w-40">
                <Select
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  aria-label="Filter by tag"
                  className="h-9 py-0"
                >
                  <option value="ALL">All tags</option>
                  {tagOptions.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </Select>
              </div>
            )}
            {sourceOptions.length > 1 && (
              <div className="w-40">
                <Select
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  aria-label="Filter by source"
                  className="h-9 py-0"
                >
                  <option value="ALL">All sources</option>
                  {sourceOptions.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              </div>
            )}
            {countryOptions.length > 1 && (
              <div className="w-40">
                <Select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  aria-label="Filter by country"
                  className="h-9 py-0"
                >
                  <option value="ALL">All countries</option>
                  {countryOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
            )}
            {activeFilters > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-body font-medium text-muted transition-colors hover:text-ink"
              >
                <XMarkIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bulk actions — the dark pill rises from the bottom when rows are checked. */}
      <SelectionBar
        count={visibleSelected.length}
        noun={
          visibleSelected.length === 1
            ? "contact selected"
            : "contacts selected"
        }
        onClear={clearSelection}
        actions={[
          {
            label: "Add tag",
            icon: TagIcon,
            onClick: () => {
              if (!pending) setTagModal(true);
            },
          },
          { label: "Export", icon: ArrowDownTrayIcon, onClick: onExport },
          {
            label: "Unsubscribe",
            icon: NoSymbolIcon,
            tone: "danger",
            onClick: () => {
              if (!pending) void onUnsubscribe();
            },
          },
        ]}
      />

      {/* Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title="No contacts found"
            description="Try a different search term or clear your filters to see everyone in your audience."
            className="border-0 shadow-none"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="border-b border-line text-left text-micro font-medium text-ink/45">
                  <th className="w-10 py-2.5 pl-4 pr-2">
                    <Checkbox
                      ref={headerRef}
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all contacts"
                    />
                  </th>
                  <th className="px-3 py-2.5 font-medium">Contact</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Tags</th>
                  <th className="px-3 py-2.5 font-medium">Engagement</th>
                  <th className="px-3 py-2.5 font-medium">Country</th>
                  {shownCols.map((k) => (
                    <th
                      key={k}
                      className="max-w-[12rem] truncate px-3 py-2.5 font-medium normal-case"
                      title={k}
                    >
                      {k}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 pr-4 text-right font-medium">
                    Subscribed
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {pageRows.map((s) => {
                  const isSelected = selected.has(s.id);
                  const extraTags = s.tags.length - 2;
                  return (
                    <tr
                      key={s.id}
                      className={cn(
                        "group transition-colors hover:bg-hover",
                        isSelected && "bg-accent-soft/40",
                      )}
                    >
                      <td className="py-3 pl-4 pr-2 align-middle">
                        <Checkbox
                          checked={isSelected}
                          onChange={() => toggleOne(s.id)}
                          aria-label={`Select ${fullName(s)}`}
                        />
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <div className="flex items-center gap-3">
                          <Avatar name={fullName(s)} size="md" />
                          <div className="min-w-0">
                            <Link
                              href={`/audience/contacts/${s.id}`}
                              className="block truncate font-medium text-ink transition-colors hover:text-accent-700"
                            >
                              {fullName(s)}
                            </Link>
                            <div className="truncate text-xs text-muted">
                              {s.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          {s.tags.slice(0, 2).map((t) => (
                            <Tag key={t}>{t}</Tag>
                          ))}
                          {extraTags > 0 && (
                            <span className="text-xs font-medium text-faint">
                              +{extraTags}
                            </span>
                          )}
                          {s.tags.length === 0 && (
                            <span className="text-xs text-faint">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <div className="w-32 max-w-full">
                          <Progress value={s.rating * 20} />
                          <div className="mt-1 text-xs tabular-nums text-muted">
                            {s.opens} opens · {s.clicks} clicks
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle text-muted">
                        {s.country || <span className="text-faint">—</span>}
                      </td>
                      {shownCols.map((k) => (
                        <td
                          key={k}
                          className="max-w-[12rem] truncate px-3 py-3 align-middle text-muted"
                          title={s.fields[k] ?? ""}
                        >
                          {s.fields[k] || <span className="text-faint">—</span>}
                        </td>
                      ))}
                      <td className="px-3 py-3 pr-4 text-right align-middle text-muted tabular-nums">
                        {relativeTime(s.subscribedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {filtered.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <p className="text-caption text-muted tabular-nums">
            {(currentPage * PAGE_SIZE + 1).toLocaleString()}–
            {Math.min((currentPage + 1) * PAGE_SIZE, filtered.length).toLocaleString()}{" "}
            of {filtered.length.toLocaleString()} contacts
            {filtered.length !== contacts.length &&
              ` (filtered from ${contacts.length.toLocaleString()})`}
          </p>
          {pageCount > 1 && (
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="xs"
                disabled={currentPage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <span className="px-1 text-xs text-faint tabular-nums">
                {currentPage + 1} / {pageCount}
              </span>
              <Button
                variant="secondary"
                size="xs"
                disabled={currentPage >= pageCount - 1}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <Modal
        open={tagModal}
        onClose={() => setTagModal(false)}
        title="Add tag"
        description={`Apply a tag to ${selectedIds.length} contact${selectedIds.length === 1 ? "" : "s"}.`}
      >
        <form onSubmit={onApplyTag} className="space-y-4">
          <Field label="Tag name" required>
            <Input name="tag" placeholder="VIP" autoFocus required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setTagModal(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Applying…" : "Apply tag"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
