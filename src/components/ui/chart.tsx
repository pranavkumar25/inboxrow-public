import * as React from "react";
import { cn } from "@/lib/utils";

/* ─────────────────────────── Chart chrome ───────────────────────────
 * Shared Recharts styling: no vertical gridlines, dashed horizontal
 * hairlines only, 11px axis labels at 40% ink, no axis lines or ticks.
 * SVG presentation attributes can't read CSS variables reliably, so these
 * literals mirror tokens.css — change them together.
 */

export const CHART = {
  /** Axis label text — 11px at 40% ink. */
  axis: { fontSize: 11, fill: "rgba(16, 16, 20, 0.4)" },
  /** Horizontal hairlines only: 1px dashed at 6% ink. */
  grid: {
    stroke: "rgba(16, 16, 20, 0.06)",
    strokeDasharray: "3 3",
    vertical: false,
  },
  /** Hover crosshair — a 1px vertical accent line through the plot. */
  cursor: { stroke: "rgb(53, 171, 255)", strokeWidth: 1 },
  /** Series palette: accent + neutral grays. Never more than three series. */
  series: {
    accent: "rgb(29, 147, 232)", // accent-600
    accentSoft: "rgb(92, 186, 255)", // accent-400
    neutral: "rgb(151, 151, 155)", // faint
    neutralFill: "rgb(237, 235, 229)", // funnel-queued
  },
} as const;

/* ─────────────────────────── ChartTooltip ───────────────────────────
 * The signature detail: a floating white card with an 11px muted date
 * header, then `● series ......... value` rows — dot in the series color,
 * value right-aligned in tabular mono. Pass `derive` to append a divider
 * and one derived stat (margin, % change) when one exists.
 *
 * Use as a Recharts custom tooltip: <Tooltip content={<ChartTooltip />} />.
 */

type TooltipEntry = {
  name?: string | number;
  value?: number | string;
  color?: string;
  stroke?: string;
  fill?: string;
};

export function ChartTooltip({
  active,
  payload,
  label,
  formatLabel,
  formatValue = (v) =>
    typeof v === "number" ? v.toLocaleString("en-US") : String(v),
  derive,
  className,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  formatLabel?: (label: string | number) => string;
  formatValue?: (value: number | string) => string;
  /** Optional derived row (e.g. reply rate) appended after a divider. */
  derive?: (payload: TooltipEntry[]) => { name: string; value: string } | null;
  className?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const derived = derive?.(payload) ?? null;
  return (
    <div
      className={cn(
        "min-w-[160px] rounded-[10px] border border-line bg-surface px-3 py-2.5 shadow-pop",
        className,
      )}
    >
      {label != null && (
        <div className="mb-1.5 text-micro text-muted">
          {formatLabel ? formatLabel(label) : label}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ background: p.color ?? p.stroke ?? p.fill }}
              aria-hidden
            />
            <span className="text-caption text-muted">{p.name}</span>
            <span
              className="mx-1 min-w-3 flex-1 border-b border-dotted border-ink/15"
              aria-hidden
            />
            <span className="font-mono text-caption font-medium tabular-nums text-ink">
              {formatValue(p.value ?? "")}
            </span>
          </div>
        ))}
      </div>
      {derived && (
        <div className="mt-1.5 border-t border-line pt-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-caption text-muted">{derived.name}</span>
            <span
              className="mx-1 min-w-3 flex-1 border-b border-dotted border-ink/15"
              aria-hidden
            />
            <span className="font-mono text-caption font-medium tabular-nums text-ink">
              {derived.value}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
