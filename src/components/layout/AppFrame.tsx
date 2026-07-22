"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { EyeIcon } from "@heroicons/react/24/outline";
import { Toaster } from "@/components/ui";
import { CommandPalette } from "@/components/CommandPalette";
import { stopImpersonationAction } from "@/server/actions";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

/**
 * The shell: a chromeless sidebar living directly on the desk, and the
 * content as the one floating white window — rounded, hairline-bordered,
 * softly shadowed. The window scrolls internally; the sidebar never moves.
 *
 * Below lg the sidebar collapses to an icon rail; below md it becomes a
 * drawer behind the top-bar menu button.
 */
export function AppFrame({
  email,
  name = null,
  isAdmin = false,
  viewingAs = null,
  children,
}: {
  email: string | null;
  name?: string | null;
  isAdmin?: boolean;
  viewingAs?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // ⌘K / Ctrl+K opens the palette from anywhere in the app.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close the drawer on navigation.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  return (
    <div className="flex h-dvh bg-desk">
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        isAdmin={isAdmin}
      />
      <Toaster />

      {/* Desktop rail — chromeless, on the desk; never scrolls with content. */}
      <Sidebar
        pathname={pathname}
        email={email}
        name={name}
        isAdmin={isAdmin}
        rail
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((v) => !v)}
        className="hidden md:flex"
      />

      {/* The floating content window. */}
      <div className="min-w-0 flex-1 p-2 md:p-3 md:pl-0">
        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-recess shadow-shell">
          {/* Admin "view as" bar — present on every page while impersonating. */}
          {viewingAs && (
            <div className="flex shrink-0 items-center gap-3 border-b border-danger-text/20 bg-danger-tint px-4 py-2 md:px-6">
              <EyeIcon
                className="h-4 w-4 shrink-0 text-danger-text"
                strokeWidth={1.5}
              />
              <p className="min-w-0 flex-1 truncate text-body text-ink">
                Viewing{" "}
                <span className="font-mono font-medium text-danger-text">
                  {viewingAs}
                </span>{" "}
                <span className="text-muted">as admin</span>
              </p>
              <form action={stopImpersonationAction}>
                <button
                  type="submit"
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-body font-medium text-ink transition-colors duration-fast hover:bg-hover"
                >
                  Stop viewing
                </button>
              </form>
            </div>
          )}

          <TopBar
            pathname={pathname}
            onOpenDrawer={() => setDrawerOpen(true)}
            onOpenSearch={() => setPaletteOpen(true)}
          />

          <main className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="absolute bottom-0 left-0 top-0 animate-fade-in">
            <Sidebar
              pathname={pathname}
              email={email}
              name={name}
              isAdmin={isAdmin}
              onNavigate={() => setDrawerOpen(false)}
              className="rounded-r-2xl border-r border-line bg-desk shadow-pop"
            />
          </div>
        </div>
      )}
    </div>
  );
}
