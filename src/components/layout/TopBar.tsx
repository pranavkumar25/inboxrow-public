"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bars3Icon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  Squares2X2Icon,
  PaperAirplaneIcon,
  UsersIcon,
  DocumentDuplicateIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { Kbd, type IconType } from "@/components/ui";

/* Route segment → crumb label. Unknown segments (ids) read as "Details". */
const CRUMB_LABELS: Record<string, string> = {
  dashboard: "Home",
  campaigns: "Campaigns",
  new: "New campaign",
  audience: "Audience",
  contacts: "Contacts",
  segments: "Segments",
  tags: "Tags",
  import: "Import",
  templates: "Templates",
  reports: "Reports",
  settings: "Settings",
  api: "API",
  billing: "Billing",
  domains: "Domains",
  team: "Team",
  admin: "Admin",
};

const ROOT_ICONS: Record<string, IconType> = {
  dashboard: Squares2X2Icon,
  campaigns: PaperAirplaneIcon,
  audience: UsersIcon,
  templates: DocumentDuplicateIcon,
  reports: ChartBarIcon,
  settings: Cog6ToothIcon,
  admin: ShieldCheckIcon,
};

function Breadcrumb({ pathname }: { pathname: string }) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const RootIcon = ROOT_ICONS[segments[0]!];
  const crumbs = segments.map((seg, i) => ({
    label: CRUMB_LABELS[seg] ?? "Details",
    href: "/" + segments.slice(0, i + 1).join("/"),
    last: i === segments.length - 1,
  }));

  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 md:block">
      <ol className="flex items-center gap-1 text-body">
        {crumbs.map((crumb, i) => (
          <li key={crumb.href} className="flex min-w-0 items-center gap-1">
            {i > 0 && (
              <ChevronRightIcon
                className="h-3 w-3 shrink-0 text-faint"
                strokeWidth={1.5}
                aria-hidden
              />
            )}
            {crumb.last ? (
              <span className="flex items-center gap-1.5 truncate font-medium text-ink">
                {i === 0 && RootIcon && (
                  <RootIcon
                    className="h-3.5 w-3.5 text-ink/45"
                    strokeWidth={1.5}
                  />
                )}
                {crumb.label}
              </span>
            ) : (
              <Link
                href={crumb.href}
                className="flex items-center gap-1.5 truncate rounded text-muted transition-colors duration-fast hover:text-ink"
              >
                {i === 0 && RootIcon && (
                  <RootIcon
                    className="h-3.5 w-3.5 text-ink/45"
                    strokeWidth={1.5}
                  />
                )}
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * The content window's top bar: breadcrumb on the left, global search (⌘K)
 * on the right. Hairline bottom edge, no shadow — identity lives in the
 * sidebar's user card.
 */
export function TopBar({
  pathname,
  onOpenDrawer,
  onOpenSearch,
}: {
  pathname: string;
  onOpenDrawer: () => void;
  onOpenSearch: () => void;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 md:px-6">
      <button
        type="button"
        onClick={onOpenDrawer}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors duration-fast hover:bg-hover hover:text-ink md:hidden"
        aria-label="Open menu"
      >
        <Bars3Icon className="h-5 w-5" strokeWidth={1.5} />
      </button>

      <Breadcrumb pathname={pathname} />

      <div className="flex-1" />

      {/* Global search — opens the command palette. */}
      <button
        type="button"
        onClick={onOpenSearch}
        className="flex h-8 w-full max-w-[240px] items-center gap-2 rounded-lg border border-line bg-recess px-2.5 text-body text-faint transition-colors duration-fast ease-quiet hover:border-line-strong hover:text-muted sm:max-w-[280px]"
      >
        <MagnifyingGlassIcon
          className="h-4 w-4 shrink-0 text-ink/40"
          strokeWidth={1.5}
        />
        <span className="min-w-0 flex-1 truncate text-left">
          Search anything
        </span>
        <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
      </button>
    </header>
  );
}
