"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  RocketLaunchIcon,
  TrashIcon,
  DocumentDuplicateIcon,
} from "@heroicons/react/24/outline";
import { Badge, Card, EmptyState, SearchInput, cn, toast } from "@/components/ui";
import { formatDate } from "@/lib/utils";
import type { Template } from "@/data/templates";
import { duplicateTemplateAction, deleteTemplateAction } from "./actions";

export function TemplatesGallery({
  templates,
  categories,
}: {
  templates: Template[];
  categories: string[];
}) {
  const router = useRouter();
  const [active, setActive] = React.useState("All");
  const [query, setQuery] = React.useState("");

  async function onDuplicate(id: string) {
    await duplicateTemplateAction(id);
    toast({ title: "Template duplicated", tone: "success" });
    router.refresh();
  }
  async function onDelete(id: string, name: string) {
    if (!confirm(`Delete the template “${name}”?`)) return;
    await deleteTemplateAction(id);
    toast({ title: "Template deleted", description: `“${name}” is gone.` });
    router.refresh();
  }

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (active !== "All" && t.category !== active) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [templates, active, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-1 flex flex-wrap gap-1 px-1">
          {categories.map((c) => {
            const isActive = active === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setActive(c)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-body font-medium transition-colors",
                  isActive
                    ? "bg-subtle text-ink ring-1 ring-inset ring-line"
                    : "text-muted hover:bg-hover hover:text-ink",
                )}
              >
                {c}
              </button>
            );
          })}
        </div>
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search templates…"
          wrapperClassName="w-full lg:max-w-xs"
          aria-label="Search templates"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={DocumentDuplicateIcon}
          title="No templates found"
          description="Try a different category or search term."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((t) => (
            <Card
              key={t.id}
              className="group overflow-hidden transition-shadow hover:shadow-pop"
            >
              {/* Thumbnail — the template as the email it becomes. Black and
                  white set the page; the blue underline is the earned row. */}
              <div className="relative h-32 border-b border-line bg-canvas/70 px-5 pt-4">
                <div className="flex h-full flex-col rounded-t-lg border border-b-0 border-line bg-surface px-3.5 pt-3 shadow-xs">
                  <span className="eyebrow">
                    Subject
                  </span>
                  <span className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-ink">
                    {t.name}
                  </span>
                  <span className="mt-auto mb-3 block h-[3px] w-16 rounded-full bg-accent" aria-hidden />
                </div>
                {/* Hover actions */}
                <div className="absolute inset-0 flex items-center justify-center gap-2 bg-ink/30 opacity-0 backdrop-blur-[1px] transition-opacity group-hover:opacity-100">
                  <ThumbAction
                    icon={RocketLaunchIcon}
                    label="Use in campaign"
                    onClick={() =>
                      router.push(`/campaigns/new?template=${t.id}`)
                    }
                  />
                  <ThumbAction
                    icon={DocumentDuplicateIcon}
                    label="Duplicate"
                    onClick={() => onDuplicate(t.id)}
                  />
                  <ThumbAction
                    icon={TrashIcon}
                    label="Delete"
                    onClick={() => onDelete(t.id, t.name)}
                  />
                </div>
              </div>
              {/* Body */}
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-1 text-sm text-muted">
                    {t.description || "No description"}
                  </p>
                  <Badge tone="neutral">{t.category}</Badge>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-faint tabular-nums">
                  <span>Used {t.usageCount}×</span>
                  <span>Updated {formatDate(t.updatedAt)}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function ThumbAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/90 text-ink shadow-sm transition-transform hover:scale-105"
    >
      <Icon className="h-4 w-4" />
      <span className="sr-only">{label}</span>
    </button>
  );
}
