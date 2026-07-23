"use client";

import Link from "next/link";
import {
  Squares2X2Icon,
  PaperAirplaneIcon,
  UsersIcon,
  DocumentDuplicateIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ShieldCheckIcon,
  PlusIcon,
  ChevronDoubleLeftIcon,
  ChevronDoubleRightIcon,
  ChevronUpDownIcon,
  ArrowRightStartOnRectangleIcon,
} from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import { Avatar, type IconType } from "@/components/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOutAction } from "@/server/actions";
import { Brand, BrandMark } from "./Brand";

export type NavItem = {
  label: string;
  href: string;
  icon: IconType;
  /** Prefix used for the active state (defaults to href). */
  match?: string;
  exact?: boolean;
};

/*
 * Grouped by mental model: the workspace you act in, then the library you
 * pull from. Settings (and Admin) pin to the footer above the user card.
 */
const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { label: "Home", href: "/dashboard", icon: Squares2X2Icon, exact: true },
      { label: "Campaigns", href: "/campaigns", icon: PaperAirplaneIcon },
      {
        label: "Audience",
        href: "/audience/contacts",
        icon: UsersIcon,
        match: "/audience",
      },
    ],
  },
  {
    label: "Library",
    items: [
      { label: "Templates", href: "/templates", icon: DocumentDuplicateIcon },
      { label: "Reports", href: "/reports", icon: ChartBarIcon },
    ],
  },
];

const FOOT_ITEMS: NavItem[] = [
  { label: "Settings", href: "/settings", icon: Cog6ToothIcon },
];

const ADMIN_ITEM: NavItem = {
  label: "Admin",
  href: "/admin",
  icon: ShieldCheckIcon,
};

export function isActive(pathname: string, item: NavItem) {
  const base = item.match ?? item.href;
  if (item.exact) return pathname === item.href;
  return pathname === base || pathname.startsWith(base + "/");
}

function NavLink({
  item,
  pathname,
  labelClass,
  rowClass,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  /** Visibility classes for the text label (rail hides it when iconized). */
  labelClass: string;
  rowClass: string;
  onNavigate?: () => void;
}) {
  const active = isActive(pathname, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={item.label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-body transition-colors duration-fast ease-quiet",
        rowClass,
        active
          ? "border border-line bg-surface font-medium text-ink shadow-segment"
          : "border border-transparent text-ink/60 hover:bg-hover hover:text-ink",
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0 transition-colors duration-fast",
          active ? "text-accent-600" : "text-ink/40 group-hover:text-ink/60",
        )}
        strokeWidth={1.5}
      />
      <span className={cn("truncate", labelClass)}>{item.label}</span>
    </Link>
  );
}

/**
 * The app sidebar — chromeless, living directly on the desk. The active item
 * is a raised white pill; the user card pins to the bottom. Two modes:
 *  - `rail` (desktop): icons-only below lg; expandable at lg+ unless the
 *    user collapsed it. Never scrolls with content.
 *  - drawer (mobile): always expanded; the parent positions it.
 */
export function Sidebar({
  pathname,
  email,
  name,
  isAdmin = false,
  rail = false,
  collapsed = false,
  onToggleCollapse,
  onNavigate,
  className,
}: {
  pathname: string;
  email: string | null;
  name: string | null;
  isAdmin?: boolean;
  rail?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  className?: string;
}) {
  // In rail mode the label/eyebrow visibility is CSS-driven: hidden below
  // lg (icons only), shown at lg+ unless the user collapsed the rail.
  const labelClass = rail ? cn("hidden", !collapsed && "lg:inline") : "inline";
  const eyebrowClass = rail ? cn("hidden", !collapsed && "lg:block") : "block";
  const rowClass = rail
    ? cn("justify-center", !collapsed && "lg:justify-start")
    : "justify-start";
  const wideOnly = rail ? cn("hidden", !collapsed && "lg:flex") : "flex";

  const footItems = isAdmin ? [...FOOT_ITEMS, ADMIN_ITEM] : FOOT_ITEMS;
  const displayName =
    name?.trim() || (email ? email.split("@")[0] : null) || "Account";

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col transition-[width] ease-quiet",
        rail ? cn("w-[60px]", !collapsed && "lg:w-[240px]") : "w-[280px]",
        className,
      )}
    >
      {/* Sign-out target for the user menu (Radix items aren't forms). */}
      <form id="sidebar-signout" action={signOutAction} className="hidden" />

      {/* Brand row — wordmark when expanded, the mark when iconized. */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center px-4",
          rail && cn("justify-center px-2", !collapsed && "lg:justify-start lg:px-4"),
        )}
      >
        <Link
          href="/dashboard"
          onClick={onNavigate}
          aria-label="inboxrow — go to home"
          className="flex min-w-0 items-center rounded-lg"
        >
          {rail ? (
            <>
              <BrandMark
                size={26}
                className={cn("block", !collapsed && "lg:hidden")}
              />
              <Brand
                height={19}
                className={cn("hidden", !collapsed && "lg:block")}
              />
            </>
          ) : (
            <Brand height={19} />
          )}
        </Link>
        {rail && onToggleCollapse && !collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Collapse sidebar"
            className="ml-auto hidden h-7 w-7 items-center justify-center rounded-lg text-ink/35 transition-colors duration-fast hover:bg-hover hover:text-ink lg:flex"
          >
            <ChevronDoubleLeftIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="sr-only">Collapse sidebar</span>
          </button>
        )}
      </div>

      {/* The one global action. */}
      <div className={cn("px-3 pt-1", rail && cn("px-2", !collapsed && "lg:px-3"))}>
        <Link
          href="/campaigns/new"
          onClick={onNavigate}
          title="New campaign"
          className={cn(
            "flex h-8 items-center gap-2 rounded-[10px] bg-accent-500 px-2.5 text-body font-medium text-white transition-colors duration-fast ease-quiet",
            "hover:bg-accent-600 active:bg-accent-700",
            rowClass,
          )}
        >
          <PlusIcon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span className={cn("truncate", labelClass)}>New campaign</span>
        </Link>
        {rail && onToggleCollapse && collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand sidebar"
            className="mt-1 hidden h-8 w-full items-center justify-center rounded-lg text-ink/35 transition-colors duration-fast hover:bg-hover hover:text-ink lg:flex"
          >
            <ChevronDoubleRightIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="sr-only">Expand sidebar</span>
          </button>
        )}
      </div>

      {/* Grouped nav — the sidebar's own scroll region. */}
      <nav
        className={cn(
          "min-h-0 flex-1 overflow-y-auto px-3 pb-3",
          rail && cn("px-2", !collapsed && "lg:px-3"),
        )}
      >
        {GROUPS.map((group) => (
          <div key={group.label} className="pt-5">
            <div className={cn("eyebrow mb-1.5 px-2.5", eyebrowClass)}>
              {group.label}
            </div>
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.href}
                  item={item}
                  pathname={pathname}
                  labelClass={labelClass}
                  rowClass={rowClass}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer — Settings/Admin, then the user card. */}
      <div
        className={cn(
          "shrink-0 px-3 pb-3",
          rail && cn("px-2", !collapsed && "lg:px-3"),
        )}
      >
        <div className="flex flex-col gap-0.5">
          {footItems.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              pathname={pathname}
              labelClass={labelClass}
              rowClass={rowClass}
              onNavigate={onNavigate}
            />
          ))}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={email ?? "Account"}
              className={cn(
                "mt-3 flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface p-2 text-left shadow-segment transition-colors duration-fast ease-quiet hover:border-line-strong",
                rail && cn("justify-center", !collapsed && "lg:justify-start"),
              )}
            >
              <Avatar name={email ?? "?"} size="sm" />
              <span className={cn("min-w-0 flex-1 flex-col", wideOnly)}>
                <span className="truncate text-body font-medium leading-4 text-ink">
                  {displayName}
                </span>
                <span className="truncate text-micro leading-4 text-muted">
                  {email ?? "Not signed in"}
                </span>
              </span>
              <ChevronUpDownIcon
                className={cn("h-3.5 w-3.5 shrink-0 text-ink/35", wideOnly)}
                strokeWidth={1.5}
                aria-hidden
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-56">
            <DropdownMenuLabel className="truncate">
              {email ?? "Not signed in"}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings" className="w-full cursor-pointer">
                <Cog6ToothIcon className="h-4 w-4 text-ink/45" strokeWidth={1.5} />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <button
                type="submit"
                form="sidebar-signout"
                className="w-full cursor-pointer"
              >
                <ArrowRightStartOnRectangleIcon
                  className="h-4 w-4 text-ink/45"
                  strokeWidth={1.5}
                />
                Sign out
              </button>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
