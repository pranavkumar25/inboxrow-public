"use client";

import * as React from "react";
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import type { IconType } from "./primitives";

/* ─────────────────────────── Selection bar ───────────────────────────
 * Bulk-action pill: when rows are checked, a dark bar rises from the
 * bottom center — count, divider, icon+label actions, and an × to clear.
 */

export function SelectionBar({
  count,
  noun = "selected",
  actions = [],
  onClear,
}: {
  count: number;
  /** Plain-words unit: `3 contacts selected`. */
  noun?: string;
  actions?: Array<{
    label: string;
    icon?: IconType;
    onClick: () => void;
    tone?: "default" | "danger";
  }>;
  onClear: () => void;
}) {
  if (count <= 0) return null;
  return (
    <div className="fixed bottom-6 left-1/2 z-50 animate-bar-in">
      <div className="flex items-center rounded-[10px] bg-control py-1.5 pl-3 pr-1.5 text-white shadow-bar">
        <span className="whitespace-nowrap text-body font-medium tabular-nums">
          {count} {noun}
        </span>
        {actions.length > 0 && (
          <span className="mx-2.5 h-4 w-px bg-white/20" aria-hidden />
        )}
        <div className="flex items-center gap-0.5">
          {actions.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.label}
                type="button"
                onClick={a.onClick}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-lg px-2 text-body font-medium transition-colors duration-fast hover:bg-white/10",
                  a.tone === "danger" ? "text-signal-300" : "text-white",
                )}
              >
                {Icon && <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />}
                {a.label}
              </button>
            );
          })}
        </div>
        <span className="mx-2.5 h-4 w-px bg-white/20" aria-hidden />
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-white/70 transition-colors duration-fast hover:bg-white/10 hover:text-white"
        >
          <XMarkIcon className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

/* ─────────────────────────── Toasts ───────────────────────────
 * Fire-and-forget feedback for completed actions. Call `toast({...})` from
 * any client code; `<Toaster />` (mounted once, in the app shell) renders
 * the stack bottom-right. Verbs match their buttons: "Publish" → "Published".
 */

export type ToastInput = {
  title: string;
  description?: string;
  tone?: "success" | "danger" | "neutral";
};

type ToastItem = ToastInput & { id: number };

type Listener = (t: ToastItem) => void;
let nextId = 1;
const listeners = new Set<Listener>();

export function toast(input: ToastInput) {
  const item: ToastItem = { id: nextId++, tone: "neutral", ...input };
  listeners.forEach((l) => l(item));
}

const TONE_ICON = {
  success: { icon: CheckCircleIcon, className: "text-success-text" },
  danger: { icon: ExclamationTriangleIcon, className: "text-danger-text" },
  neutral: { icon: InformationCircleIcon, className: "text-muted" },
} as const;

const TOAST_TTL = 4200;

export function Toaster() {
  const [items, setItems] = React.useState<ToastItem[]>([]);

  React.useEffect(() => {
    const onToast: Listener = (t) => {
      setItems((prev) => [...prev.slice(-3), t]); // keep the stack short
      window.setTimeout(
        () => setItems((prev) => prev.filter((x) => x.id !== t.id)),
        TOAST_TTL,
      );
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2"
    >
      {items.map((t) => {
        const tone = TONE_ICON[t.tone ?? "neutral"];
        const Icon = tone.icon;
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-pop"
          >
            <Icon
              className={cn("mt-0.5 h-4 w-4 shrink-0", tone.className)}
              strokeWidth={1.5}
            />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-ink">{t.title}</div>
              {t.description && (
                <div className="mt-0.5 text-body text-muted">
                  {t.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => prev.filter((x) => x.id !== t.id))
              }
              className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-faint transition-colors hover:bg-hover hover:text-ink"
              aria-label="Dismiss"
            >
              <XMarkIcon className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
