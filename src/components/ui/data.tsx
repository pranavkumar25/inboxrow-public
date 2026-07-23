import * as React from "react";
import { cn, formatNumber } from "@/lib/utils";

/* ═══════════════════════════ The Row meter ═══════════════════════════
 * inboxrow's signature data element: a campaign rendered as one inbox row
 * filling up. Reads left→right as "how much of this row have I earned" —
 * replies first (deep blue), then shallower engagement, then machine states
 * in neutral, exits as a red notch at the end.
 *
 * Encoding (validated with the dataviz palette checker):
 *   replied #004FFF · clicked #6E99FF · opened #A8C4FF   ← engagement = blue
 *   sent    #C9D2DE · queued  #EDF0F4                    ← machine = neutral
 *   exited  #FB4B4E                                      ← status red
 * Identity never rests on color alone: fixed segment order, 2px surface
 * gaps between fills, and count labels in the legend / aria-label.
 */

export type FunnelCounts = {
  replied: number;
  clicked: number;
  opened: number;
  sent: number; // sent, no recorded engagement (incl. sequence-completed)
  queued: number;
  exited: number; // bounced + failed + unsubscribed
};

/** Fold a ContactStatus → count map into the six meter segments. */
export function funnelFromStatuses(
  byStatus: Record<string, number>,
): FunnelCounts {
  const n = (k: string) => byStatus[k] ?? 0;
  return {
    replied: n("REPLIED"),
    clicked: n("CLICKED"),
    opened: n("OPENED"),
    sent: n("SENT") + n("COMPLETED"),
    queued: n("QUEUED"),
    exited: n("BOUNCED") + n("FAILED") + n("UNSUBSCRIBED"),
  };
}

const FUNNEL_SEGMENTS: {
  key: keyof FunnelCounts;
  label: string;
  fill: string; // tailwind class (tokens in tailwind.config `funnel`)
  swatchRing?: string;
}[] = [
  { key: "replied", label: "Replied", fill: "bg-funnel-replied" },
  { key: "clicked", label: "Clicked", fill: "bg-funnel-clicked" },
  { key: "opened", label: "Opened", fill: "bg-funnel-opened" },
  { key: "sent", label: "Sent", fill: "bg-funnel-sent" },
  {
    key: "queued",
    label: "Queued",
    fill: "bg-funnel-queued",
    swatchRing: "ring-1 ring-inset ring-line",
  },
  { key: "exited", label: "Exited", fill: "bg-funnel-exited" },
];

const METER_SIZE = {
  sm: "h-1.5",
  md: "h-2",
  lg: "h-2.5",
} as const;

export function funnelLabel(counts: FunnelCounts): string {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const parts = FUNNEL_SEGMENTS.filter((s) => counts[s.key] > 0).map(
    (s) => `${formatNumber(counts[s.key])} ${s.label.toLowerCase()}`,
  );
  return `${formatNumber(total)} contacts${parts.length ? ": " + parts.join(", ") : ""}`;
}

export function RowMeter({
  counts,
  size = "md",
  legend = false,
  className,
}: {
  counts: FunnelCounts;
  size?: keyof typeof METER_SIZE;
  /** Show the count legend underneath (detail hero, home). Tables omit it. */
  legend?: boolean;
  className?: string;
}) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const label = funnelLabel(counts);

  return (
    <div className={cn("min-w-0", className)}>
      <div
        role="img"
        aria-label={label}
        title={legend ? undefined : label}
        className={cn(
          "flex w-full items-stretch gap-[2px] overflow-hidden rounded-full",
          METER_SIZE[size],
        )}
      >
        {total === 0 ? (
          <span className="w-full rounded-full bg-subtle ring-1 ring-inset ring-line" />
        ) : (
          FUNNEL_SEGMENTS.map((s) => {
            const n = counts[s.key];
            if (n <= 0) return null;
            return (
              <span
                key={s.key}
                className={cn(
                  "rounded-[3px] transition-[width] duration-500 first:rounded-l-full last:rounded-r-full",
                  s.fill,
                  s.key === "queued" && "ring-1 ring-inset ring-line/80",
                )}
                style={{ width: `${(n / total) * 100}%`, minWidth: 3 }}
              />
            );
          })
        )}
      </div>
      {legend && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {total === 0 ? (
            <span className="text-xs text-faint">No contacts yet</span>
          ) : (
            FUNNEL_SEGMENTS.filter((s) => counts[s.key] > 0).map((s) => (
              <span
                key={s.key}
                className="inline-flex items-center gap-1.5 text-xs text-muted"
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-[3px]",
                    s.fill,
                    s.swatchRing,
                  )}
                  aria-hidden
                />
                <span className="tabular-nums font-medium text-ink">
                  {formatNumber(counts[s.key])}
                </span>
                {s.label.toLowerCase()}
              </span>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Vertical funnel breakdown — dot · label ····· count rows, one per stage
 * with contacts in it. Pairs with a RowMeter for the full picture.
 */
export function RowBreakdown({
  counts,
  className,
}: {
  counts: FunnelCounts;
  className?: string;
}) {
  const stages = FUNNEL_SEGMENTS.filter((s) => counts[s.key] > 0);
  if (stages.length === 0) return null;
  return (
    <ul className={cn("space-y-2", className)}>
      {stages.map((s) => (
        <li key={s.key} className="flex items-center gap-2 text-body">
          <span
            className={cn("h-2 w-2 shrink-0 rounded-[3px]", s.fill, s.swatchRing)}
            aria-hidden
          />
          <span className="text-muted">{s.label}</span>
          <span
            className="mx-1 min-w-3 flex-1 border-b border-dotted border-ink/10"
            aria-hidden
          />
          <span className="font-medium tabular-nums text-ink">
            {formatNumber(counts[s.key])}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ─────────────────────────── Sparkline ───────────────────────────
 * Single-series micro trend for stat tiles. One hue (the action blue),
 * no axes — the tile's number is the value; this is only its shape.
 */

export function Sparkline({
  points,
  className,
}: {
  points: number[];
  className?: string;
}) {
  const gradientId = React.useId();
  const W = 100;
  const H = 28;
  const PAD = 2;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = max - min || 1;
  const step = (W - PAD * 2) / (points.length - 1 || 1);
  const coords = points.map((p, i) => {
    const x = PAD + i * step;
    const y = PAD + (1 - (p - min) / span) * (H - PAD * 2);
    return [Number(x.toFixed(2)), Number(y.toFixed(2))] as const;
  });
  const line = coords.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  const area = `${line} L${coords[coords.length - 1]![0]} ${H} L${coords[0]![0]} ${H} Z`;
  const flat = points.every((p) => p === points[0]);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={cn(
        "block",
        flat ? "text-line-strong" : "text-accent-500",
        className,
      )}
      aria-hidden
    >
      {/* Area: a vertical fade from 12% accent to nothing. */}
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.12} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
      {!flat && <path d={area} fill={`url(#${gradientId})`} />}
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/* ─────────────────────────── Table primitives ───────────────────────────
 * One table voice for the whole app: hairline card shell, eyebrow headers,
 * hover rows. Compose freely — these are just consistently-styled tags.
 */

export function TableShell({
  children,
  className,
  toolbar,
  footer,
}: {
  children: React.ReactNode;
  className?: string;
  /** Optional row pinned above the table (search, filters, count). */
  toolbar?: React.ReactNode;
  /** Optional row pinned below (pagination, totals). */
  footer?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-line bg-surface",
        className,
      )}
    >
      {toolbar && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          {toolbar}
        </div>
      )}
      <div className="overflow-x-auto">{children}</div>
      {footer && (
        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2 text-caption text-muted">
          {footer}
        </div>
      )}
    </div>
  );
}

export function Table({
  children,
  className,
}: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <table className={cn("w-full text-body", className)}>{children}</table>
  );
}

export function THead({ children }: { children: React.ReactNode }) {
  return (
    <thead>
      <tr className="border-b border-line text-left">{children}</tr>
    </thead>
  );
}

export function TH({
  children,
  align = "left",
  className,
}: {
  children?: React.ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
}) {
  return (
    <th
      className={cn(
        "whitespace-nowrap px-4 py-2 text-micro font-medium text-ink/45",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function TBody({ children }: { children: React.ReactNode }) {
  return (
    <tbody className="divide-y divide-line [&>tr]:transition-colors [&>tr]:duration-fast [&>tr:hover]:bg-hover">
      {children}
    </tbody>
  );
}

export function TD({
  children,
  align = "left",
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement> & {
  align?: "left" | "right" | "center";
}) {
  return (
    <td
      className={cn(
        "px-4 py-3.5",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
      {...props}
    >
      {children}
    </td>
  );
}
