"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  MagnifyingGlassIcon,
  Squares2X2Icon,
  PaperAirplaneIcon,
  UsersIcon,
  FunnelIcon,
  TagIcon,
  DocumentDuplicateIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ShieldCheckIcon,
  PlusIcon,
  ArrowUpTrayIcon,
} from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import { Kbd, type IconType } from "@/components/ui";

type Command = {
  label: string;
  href: string;
  icon: IconType;
  section: "Create" | "Navigate";
  keywords?: string;
};

const COMMANDS: Command[] = [
  { label: "New campaign", href: "/campaigns/new", icon: PlusIcon, section: "Create", keywords: "create send outreach" },
  { label: "Import contacts", href: "/audience/import", icon: ArrowUpTrayIcon, section: "Create", keywords: "csv upload contacts" },
  { label: "Home", href: "/dashboard", icon: Squares2X2Icon, section: "Navigate", keywords: "dashboard overview" },
  { label: "Campaigns", href: "/campaigns", icon: PaperAirplaneIcon, section: "Navigate", keywords: "sequences sending" },
  { label: "Contacts", href: "/audience/contacts", icon: UsersIcon, section: "Navigate", keywords: "audience subscribers people" },
  { label: "Segments", href: "/audience/segments", icon: FunnelIcon, section: "Navigate", keywords: "audience filters lists" },
  { label: "Tags", href: "/audience/tags", icon: TagIcon, section: "Navigate", keywords: "audience labels" },
  { label: "Templates", href: "/templates", icon: DocumentDuplicateIcon, section: "Navigate", keywords: "content email" },
  { label: "Reports", href: "/reports", icon: ChartBarIcon, section: "Navigate", keywords: "analytics insights charts" },
  { label: "Settings", href: "/settings", icon: Cog6ToothIcon, section: "Navigate", keywords: "account domains api team billing" },
];

const ADMIN_COMMAND: Command = {
  label: "Admin",
  href: "/admin",
  icon: ShieldCheckIcon,
  section: "Navigate",
  keywords: "users impersonate system",
};

export function CommandPalette({
  open,
  onClose,
  isAdmin = false,
}: {
  open: boolean;
  onClose: () => void;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);

  const commands = React.useMemo(
    () => (isAdmin ? [...COMMANDS, ADMIN_COMMAND] : COMMANDS),
    [isAdmin],
  );

  const results = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((c) =>
      `${c.label} ${c.keywords ?? ""}`.toLowerCase().includes(needle),
    );
  }, [commands, query]);

  // Fresh state each time it opens; lock page scroll while it is up.
  React.useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  React.useEffect(() => setActive(0), [query]);

  // Keep the active row in view as arrows move it.
  React.useEffect(() => {
    listRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function go(cmd: Command) {
    onClose();
    router.push(cmd.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      go(results[active]!);
    }
  }

  if (!open) return null;

  // Group while preserving filter order inside each section.
  const sections = ["Create", "Navigate"] as const;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto p-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onKeyDown={onKeyDown}
    >
      <div
        className="fixed inset-0 bg-ink/30 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />
      <div className="relative z-10 mx-auto w-full max-w-lg animate-scale-in overflow-hidden rounded-2xl border border-line bg-surface shadow-pop">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <MagnifyingGlassIcon
            className="h-4 w-4 shrink-0 text-ink/45"
            strokeWidth={1.5}
          />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Where to?"
            aria-label="Search commands"
            className="h-12 w-full bg-transparent text-body text-ink placeholder:text-faint focus:outline-none focus-visible:outline-none"
            style={{ boxShadow: "none" }}
          />
          <Kbd>esc</Kbd>
        </div>

        <div ref={listRef} className="max-h-[320px] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <p className="px-3 py-8 text-center text-body text-faint">
              Nothing matches “{query}” — try a page or action name.
            </p>
          ) : (
            sections.map((section) => {
              const items = results.filter((r) => r.section === section);
              if (items.length === 0) return null;
              return (
                <div key={section} className="mb-1 last:mb-0">
                  <div className="eyebrow px-2.5 pb-1 pt-2">{section}</div>
                  {items.map((cmd) => {
                    const i = results.indexOf(cmd);
                    const isActive = i === active;
                    return (
                      <button
                        key={cmd.href + cmd.label}
                        type="button"
                        data-active={isActive}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => go(cmd)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-body transition-colors duration-fast",
                          isActive ? "bg-hover-strong text-ink" : "text-muted",
                        )}
                      >
                        <cmd.icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            isActive ? "text-accent-600" : "text-ink/45",
                          )}
                          strokeWidth={1.5}
                        />
                        <span className="flex-1 truncate font-medium">
                          {cmd.label}
                        </span>
                        {isActive && <Kbd>↵</Kbd>}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
