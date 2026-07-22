import * as React from "react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import type { IconType } from "./primitives";

/* ─────────────────────────── Banner ─────────────────────────── */

export function Banner({
  icon: Icon,
  title,
  children,
  action,
  tone = "neutral",
}: {
  icon?: IconType;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  tone?: "neutral" | "strong" | "danger" | "success";
}) {
  const tones = {
    neutral: "border-line bg-surface",
    strong: "border-warning-text/20 bg-warning-tint",
    danger: "border-danger-text/20 bg-danger-tint",
    success: "border-success-text/20 bg-success-tint",
  };
  const iconTone = {
    neutral: "text-muted",
    strong: "text-warning-text",
    danger: "text-danger-text",
    success: "text-success-text",
  };
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-body",
        tones[tone],
      )}
    >
      {Icon && (
        <Icon
          className={cn("mt-0.5 h-4 w-4 shrink-0", iconTone[tone])}
          strokeWidth={1.5}
        />
      )}
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium text-ink">{title}</div>}
        {children && <div className="mt-0.5 text-muted">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ─────────────────────────── Empty state ─────────────────────────── */

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: IconType;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface px-6 py-16 text-center",
        className,
      )}
    >
      {Icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-subtle text-muted ring-1 ring-inset ring-line">
          <Icon className="h-5 w-5" strokeWidth={1.5} />
        </div>
      )}
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ─────────────────────────── Skeleton / Spinner ─────────────────────────── */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <ArrowPathIcon
      className={cn("h-4 w-4 animate-spin text-muted", className)}
      strokeWidth={1.5}
    />
  );
}
