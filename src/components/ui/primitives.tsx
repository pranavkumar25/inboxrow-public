import * as React from "react";
import Link from "next/link";
import {
  ArrowPathIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
} from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import { Sparkline } from "./data";

/** Any Heroicons component (or compatible inline SVG icon). */
export type IconType = React.ForwardRefExoticComponent<
  Omit<React.SVGProps<SVGSVGElement>, "ref"> & {
    title?: string;
    titleId?: string;
  } & React.RefAttributes<SVGSVGElement>
>;

/* ─────────────────────────── Button ───────────────────────────
 * CTAs are plain solid fills in a brand hue — blue for the primary
 * action, orange for the loudest brand moments. Never black. No
 * gradient, bezel, or glow; hover/active just darken the fill.
 */

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
type Size = "xs" | "sm" | "md" | "lg";

const FLAT = "rounded-[10px] text-white";

const VARIANT: Record<Variant, string> = {
  // Brand blue — the default CTA.
  primary: cn(FLAT, "bg-accent-500 hover:bg-accent-600 active:bg-accent-700"),
  // Brand orange — hero/brand CTAs.
  accent: cn(FLAT, "bg-signal-500 hover:bg-signal-600 active:bg-signal-700"),
  secondary:
    "bg-surface text-ink border border-line hover:bg-hover hover:border-line-strong active:bg-hover-strong",
  ghost: "bg-transparent text-muted hover:bg-hover hover:text-ink",
  // Destructive — the deep end of the orange ramp.
  danger: cn(FLAT, "bg-signal-600 hover:bg-signal-700 active:bg-signal-700"),
};

const SIZE: Record<Size, string> = {
  xs: "h-7 px-2 text-caption gap-1",
  sm: "h-8 px-3 text-body gap-1.5",
  md: "h-9 px-3 text-body gap-2",
  lg: "h-11 px-4 text-card gap-2",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md") {
  return cn(
    "inline-flex select-none items-center justify-center rounded-lg font-medium transition-all duration-fast ease-quiet",
    "disabled:pointer-events-none disabled:opacity-50",
    VARIANT[variant],
    SIZE[size],
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
}) {
  return (
    <button className={cn(buttonClass(variant, size), className)} {...props} />
  );
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return (
    <Link className={cn(buttonClass(variant, size), className)} {...props} />
  );
}

/* ─────────────────────────── Card ───────────────────────────
 * The atomic unit. Definition comes from the hairline border — no shadow.
 */

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-xl border border-line bg-surface", className)}
      {...props}
    />
  );
}

/**
 * One header convention for every card in the app: a tinted icon chip +
 * a 13px/500 sentence-case label, with one optional right-side action
 * (a ghost "View all ↗" link or a ⋮ menu — not both).
 */
export function CardHeader({
  icon: Icon,
  title,
  action,
  className,
}: {
  icon?: IconType;
  title: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2 px-4 pb-3 pt-4", className)}>
      {Icon && (
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent-500/10 text-accent-600">
          <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
        </span>
      )}
      <h2 className="min-w-0 flex-1 truncate text-body font-medium text-ink">
        {title}
      </h2>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Ghost "Details ↗" affordance for card headers. */
export function CardAction({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-body font-medium text-muted transition-colors duration-fast ease-quiet hover:bg-hover hover:text-ink"
    >
      {children}
      <ArrowUpRightIcon className="h-3 w-3" strokeWidth={1.5} />
    </Link>
  );
}

export function SectionTitle({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <h2 className={cn("eyebrow", className)}>{children}</h2>;
}

export function Divider({ className }: { className?: string }) {
  return <div className={cn("h-px w-full bg-line", className)} />;
}

/* ─────────────────────────── Page header ─────────────────────────── */

export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumb,
  eyebrow,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumb && <div className="mb-1.5">{breadcrumb}</div>}
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="truncate text-title font-semibold tracking-tighter text-ink">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-body text-muted">{subtitle}</p>}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

/* ─────────────────────────── Icon tile ─────────────────────────── */

type ToneKey = "accent" | "success" | "warning" | "danger" | "info" | "neutral";

const TILE_TONE: Record<ToneKey, string> = {
  accent: "bg-accent-500/10 text-accent-600",
  success: "bg-success-tint text-success-text",
  warning: "bg-warning-tint text-warning-text",
  danger: "bg-danger-tint text-danger-text",
  info: "bg-info-tint text-info-text",
  neutral: "bg-subtle text-muted",
};

export function IconTile({
  icon: Icon,
  tone = "neutral",
  size = "md",
  className,
}: {
  icon: IconType;
  tone?: ToneKey;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex items-center justify-center",
        size === "sm" ? "h-6 w-6 rounded-md" : "h-8 w-8 rounded-lg",
        TILE_TONE[tone],
        className,
      )}
    >
      <Icon
        className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"}
        strokeWidth={1.5}
      />
    </span>
  );
}

/* ─────────────────────────── Badge / Tag / Kbd ─────────────────────────── */

const BADGE_TONE: Record<ToneKey, string> = {
  accent: "bg-info-tint text-info-text",
  success: "bg-success-tint text-success-text",
  warning: "bg-warning-tint text-warning-text",
  danger: "bg-danger-tint text-danger-text",
  info: "bg-info-tint text-info-text",
  neutral: "bg-neutraltone-tint text-neutraltone-text",
};

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: ToneKey;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-micro font-medium",
        BADGE_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Tag({
  children,
  onRemove,
  className,
}: {
  children: React.ReactNode;
  onRemove?: () => void;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-subtle px-2 py-0.5 text-caption font-medium text-muted",
        className,
      )}
    >
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="-mr-0.5 ml-0.5 text-faint transition-colors duration-fast hover:text-ink"
          aria-label="Remove"
        >
          ×
        </button>
      )}
    </span>
  );
}

/** Keyboard-key chip — for shortcut hints (⌘K, ↵, esc). Mono, tiny, bordered. */
export function Kbd({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-surface px-1 font-mono text-[10px] font-medium text-faint",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/* ─────────────────────────── Chip ───────────────────────────
 * Filter chip: white, hairline, leading icon at 45%, trailing chevron.
 * Renders as a button — wire it to whatever it filters.
 */

export function Chip({
  icon: Icon,
  chevron = true,
  active = false,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: IconType;
  chevron?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-body font-medium transition-colors duration-fast ease-quiet",
        active
          ? "border-line-strong bg-hover-strong text-ink"
          : "border-line bg-surface text-ink hover:bg-hover",
        className,
      )}
      {...props}
    >
      {Icon && <Icon className="h-3.5 w-3.5 text-ink/45" strokeWidth={1.5} />}
      {children}
      {chevron && (
        <ChevronDownIcon className="h-3 w-3 text-ink/35" strokeWidth={1.5} />
      )}
    </button>
  );
}

/* ─────────────────────────── Segmented control ───────────────────────────
 * Mode switch (not an action): a quiet track; the selected segment is a
 * white pill with a hairline border and a whisper of shadow.
 */

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: readonly { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex items-center rounded-lg bg-seg-track p-0.5",
        className,
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-[6px] px-3 py-1 text-caption font-medium transition-all duration-fast ease-quiet",
              active
                ? "border border-line bg-surface text-ink shadow-segment"
                : "border border-transparent text-muted hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ─────────────────────────── Avatar ─────────────────────────── */

// Identity tints only — the accent blue is reserved for data and state,
// so it stays out of this quiet decorative set.
const AVATAR_PALETTE = [
  "bg-subtle text-ink",
  "bg-emerald-50 text-emerald-700",
  "bg-amber-50 text-amber-700",
  "bg-rose-50 text-rose-700",
  "bg-violet-50 text-violet-700",
  "bg-teal-50 text-teal-700",
];

function hashIndex(s: string, mod: number) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % mod;
}

export function Avatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizes = {
    sm: "h-7 w-7 text-[11px]",
    md: "h-9 w-9 text-xs",
    lg: "h-11 w-11 text-sm",
  };
  const local = name.includes("@") ? name.split("@")[0] : name;
  const parts = local.split(/[\s._-]+/).filter(Boolean);
  const init =
    parts.length >= 2
      ? (parts[0]![0]! + parts[1]![0]!).toUpperCase()
      : (local.slice(0, 2) || "?").toUpperCase();
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        sizes[size],
        AVATAR_PALETTE[hashIndex(name, AVATAR_PALETTE.length)],
        className,
      )}
    >
      {init}
    </span>
  );
}

/* ─────────────────────────── Progress ───────────────────────────
 * Thin inline meter: 4px tall, accent fill on a 6% track.
 */

export function Progress({
  value,
  tone = "accent",
  className,
}: {
  value: number; // 0–100
  tone?: ToneKey;
  className?: string;
}) {
  const fill: Record<ToneKey, string> = {
    accent: "bg-accent",
    success: "bg-success-text",
    warning: "bg-warning-text",
    danger: "bg-danger-text",
    info: "bg-accent",
    neutral: "bg-faint",
  };
  return (
    <div
      className={cn(
        "h-1 w-full overflow-hidden rounded-[2px] bg-track",
        className,
      )}
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn("h-full rounded-[2px] transition-[width]", fill[tone])}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

/* ─────────────────────────── Delta pill ───────────────────────────
 * Direction is what colors it — green up, red down — never "good/bad"
 * guessing. Always pair it with a plain-words caption.
 */

export function DeltaPill({
  value,
  dir,
  className,
}: {
  value: string;
  dir: "up" | "down";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-micro font-medium tabular-nums",
        dir === "up"
          ? "bg-success-tint text-success-text"
          : "bg-danger-tint text-danger-text",
        className,
      )}
    >
      <span aria-hidden className="text-[9px] leading-none">
        {dir === "up" ? "▲" : "▼"}
      </span>
      {value}
      <span className="sr-only">{dir === "up" ? "up" : "down"}</span>
    </span>
  );
}

/* ─────────────────────────── KPI stat card ───────────────────────────
 * Line 1: icon chip + 13px muted label.
 * Line 2: the hero number (32px, tabular) + delta pill.
 * Line 3: a 12px plain-words caption — a stat without context is unfinished.
 * Optional layers: a 14-day sparkline, or the brand's underline-as-meter
 * for true ratios.
 */

export function Stat({
  label,
  value,
  sub,
  icon: Icon,
  delta,
  accent,
  ratio,
  spark,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: IconType;
  delta?: { value: string; dir: "up" | "down" };
  accent?: boolean;
  ratio?: number;
  spark?: number[];
}) {
  return (
    <Card className="group relative overflow-hidden p-5 transition-colors duration-fast ease-quiet hover:border-line-strong">
      <div className="flex items-center gap-2.5">
        {Icon && (
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-500/10 text-accent-600">
            <Icon className="h-4 w-4" strokeWidth={1.5} />
          </span>
        )}
        <div className="text-body font-medium text-muted">{label}</div>
      </div>
      <div className="mt-4 flex items-baseline gap-2">
        <div className="text-display font-semibold tracking-tightest tabular-nums text-ink">
          {value}
        </div>
        {delta && <DeltaPill value={delta.value} dir={delta.dir} />}
      </div>
      {sub != null && (
        <div className="mt-1.5 text-caption text-muted tabular-nums">{sub}</div>
      )}
      {spark && spark.length > 1 && (
        <div className="mt-4">
          <Sparkline points={spark} className="h-8 w-full" />
        </div>
      )}
      {ratio != null && (
        <div
          className="mt-4 h-1 w-full overflow-hidden rounded-[2px] bg-track"
          aria-hidden
        >
          <div
            className="h-full rounded-[2px] bg-accent transition-[width]"
            style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }}
          />
        </div>
      )}
    </Card>
  );
}

/** Deliverable-name alias — same component. */
export const StatCard = Stat;

/* ─────────────────────────── Status pill ───────────────────────────
 * 11px, leading dot, pastel tint + deep text of the same hue — from the
 * five-pair status token set. Engagement earns blue (info); machine states
 * stay neutral; exits are danger. Meaning never rests on color alone:
 * the label is always present, and in-flight states keep a spinner.
 */

type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

const STATUS_TONE_CLASS: Record<StatusTone, { pill: string; dot: string }> = {
  neutral: { pill: "bg-neutraltone-tint text-neutraltone-text", dot: "bg-faint" },
  success: { pill: "bg-success-tint text-success-text", dot: "bg-success-text" },
  warning: { pill: "bg-warning-tint text-warning-text", dot: "bg-warning-text" },
  danger: { pill: "bg-danger-tint text-danger-text", dot: "bg-danger-text" },
  info: { pill: "bg-info-tint text-info-text", dot: "bg-accent-500" },
};

const STATUS_MAP: Record<
  string,
  { tone: StatusTone; label?: string; spinning?: boolean }
> = {
  // Contact / send lifecycle
  QUEUED: { tone: "neutral" },
  SENT: { tone: "neutral" },
  OPENED: { tone: "info" },
  CLICKED: { tone: "info" },
  REPLIED: { tone: "info" },
  BOUNCED: { tone: "warning" },
  UNSUBSCRIBED: { tone: "neutral" },
  FAILED: { tone: "danger" },
  // Subscriber lifecycle
  SUBSCRIBED: { tone: "success" },
  PENDING: { tone: "warning", spinning: true },
  CLEANED: { tone: "neutral" },
  COMPLAINED: { tone: "danger" },
  // Campaign / automation status
  DRAFT: { tone: "neutral" },
  SCHEDULED: { tone: "info" },
  SENDING: { tone: "info", spinning: true },
  PROVISIONING: { tone: "info", spinning: true },
  ACTIVE: { tone: "success" },
  LIVE: { tone: "success" },
  PAUSED: { tone: "neutral" },
  COMPLETED: { tone: "neutral" },
};

export function StatusBadge({ status }: { status: string }) {
  const entry = STATUS_MAP[status] ?? { tone: "neutral" as const };
  const tone = STATUS_TONE_CLASS[entry.tone];
  const label =
    entry.label ?? status.charAt(0) + status.slice(1).toLowerCase();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-micro font-medium",
        tone.pill,
      )}
    >
      {entry.spinning ? (
        <ArrowPathIcon className="h-3 w-3 animate-spin" strokeWidth={1.5} />
      ) : (
        <span
          className={cn("h-[5px] w-[5px] rounded-full", tone.dot)}
          aria-hidden
        />
      )}
      {label}
    </span>
  );
}

/** Deliverable-name alias — same component. */
export const StatusPill = StatusBadge;
