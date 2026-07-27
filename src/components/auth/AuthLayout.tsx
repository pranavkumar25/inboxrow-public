import Link from "next/link";
import { StarIcon } from "@heroicons/react/24/outline";
import { Brand, Logo } from "@/components/layout/Brand";

/**
 * The shared split-screen shell behind /login and /signup — one layout so the
 * two pages read as a single, deliberate product. Left: a calm white form
 * panel on the brand surface. Right (lg+): the ink brand panel that shows the
 * product's whole promise — a personal note landing as a real inbox row, plus
 * the funnel language the app is built around.
 *
 * On-brand by construction: hairline borders over shadows, the one blue
 * accent spent on data/state, the brand red kept to the mark. No glow blobs.
 */
export function AuthLayout({
  eyebrow,
  title,
  subtitle,
  children,
  footer,
}: {
  eyebrow: string;
  title: React.ReactNode;
  subtitle: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="grid min-h-dvh grid-cols-1 bg-surface lg:grid-cols-2">
      {/* ── Form panel ─────────────────────────────────────────── */}
      <div className="flex min-w-0 flex-col px-6 py-10 sm:px-10">
        <Link href="/" className="inline-flex w-fit">
          <Brand height={26} />
        </Link>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="mt-3 text-display font-semibold tracking-tightest text-ink">
              {title}
            </h1>
            <p className="mt-3 text-card leading-relaxed text-muted">
              {subtitle}
            </p>

            {children}
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-wrap items-center gap-x-3 gap-y-1 text-caption text-faint">
          {footer}
        </div>
      </div>

      {/* ── Brand panel ────────────────────────────────────────── */}
      <BrandPanel />
    </main>
  );
}

function BrandPanel() {
  return (
    <div className="relative hidden min-w-0 flex-col justify-center overflow-hidden bg-ink p-12 lg:flex">
      {/* Fine engineering grid — texture, not decoration. Fades out at the edges. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.55]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage:
            "radial-gradient(120% 90% at 70% 30%, #000 30%, transparent 78%)",
          WebkitMaskImage:
            "radial-gradient(120% 90% at 70% 30%, #000 30%, transparent 78%)",
        }}
      />
      {/* One restrained accent wash — the blue, quiet, behind the card. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-16 h-[26rem] w-[26rem] rounded-full bg-accent-500/10 blur-[100px]"
      />

      <div className="relative mx-auto w-full max-w-md">
        <Logo height={22} className="text-white/95" />

        <h2 className="mt-10 text-[30px] font-semibold leading-[1.1] tracking-tightest text-white">
          Earn a row
          <br />
          in the inbox.
        </h2>
        <p className="mt-4 max-w-sm text-card leading-relaxed text-white/60">
          Personalized campaigns and follow-up sequences, sent from your team&apos;s
          own Gmail — on your real deliverability and quota.
        </p>

        <InboxMock />
        <FunnelStrip />

        <figure className="mt-9 border-l-2 border-white/15 pl-4">
          <blockquote className="text-card leading-relaxed text-white/70">
            &ldquo;It reads like a note from a person, because it is one. Our
            reply rate more than doubled.&rdquo;
          </blockquote>
          <figcaption className="mt-2 text-caption font-medium text-white/45">
            Maya R. · Head of Growth
          </figcaption>
        </figure>
      </div>
    </div>
  );
}

/* The thesis, made literal: a merged personal note landing at the top of a
   real inbox, ahead of the machine mail. */
function InboxMock() {
  return (
    <div className="mt-8 animate-fade-up overflow-hidden rounded-2xl bg-surface shadow-pop ring-1 ring-white/10">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="text-micro font-semibold uppercase tracking-eyebrow text-faint">
          Inbox
        </span>
        <span className="text-micro font-medium text-faint">3 unread</span>
      </div>

      {/* The earned row. */}
      <div className="relative flex gap-3 bg-accent-50/70 px-4 py-3.5">
        <span
          className="absolute inset-y-0 left-0 w-[3px] bg-accent-600"
          aria-hidden
        />
        <span
          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent-500"
          aria-hidden
        />
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-100 text-caption font-semibold text-accent-700">
          JL
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-card font-semibold text-ink">
              Jordan Lee
            </span>
            <span className="shrink-0 text-micro font-medium text-faint">
              9:41 AM
            </span>
          </div>
          <div className="truncate text-card font-medium text-ink">
            Quick question,{" "}
            <span className="rounded bg-accent-100 px-1 text-accent-700">
              Ada
            </span>
          </div>
          <div className="truncate text-body text-muted">
            Saw you just shipped the new docs — wanted to ask how you…
          </div>
        </div>
        <StarIcon
          className="mt-0.5 h-4 w-4 shrink-0 text-signal-500"
          fill="currentColor"
          strokeWidth={1.5}
        />
      </div>

      {/* The machine mail below it. */}
      {[
        { from: "GitHub", subject: "[acme/web] 3 new pull requests", time: "8:02" },
        { from: "Figma", subject: "Weekly digest for your team", time: "Tue" },
      ].map((r) => (
        <div
          key={r.from}
          className="flex gap-3 border-t border-line px-4 py-3"
        >
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-transparent" aria-hidden />
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle text-caption font-medium text-faint">
            {r.from[0]}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-card text-muted">{r.from}</span>
              <span className="shrink-0 text-micro font-medium text-faint">
                {r.time}
              </span>
            </div>
            <div className="truncate text-body text-faint">{r.subject}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* The product's data language — the funnel, encoded in the same colors the
   app uses everywhere else. */
function FunnelStrip() {
  const stages = [
    { label: "Sent", value: "2,410", dot: "bg-funnel-sent" },
    { label: "Opened", value: "71%", dot: "bg-funnel-opened" },
    { label: "Clicked", value: "34%", dot: "bg-funnel-clicked" },
    { label: "Replied", value: "18%", dot: "bg-funnel-replied" },
  ];
  return (
    <div className="mt-4 grid grid-cols-4 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10">
      {stages.map((s) => (
        <div key={s.label} className="bg-ink px-3 py-3">
          <div className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden />
            <span className="text-micro font-medium uppercase tracking-eyebrow text-white/45">
              {s.label}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[15px] font-medium tabular-nums text-white">
            {s.value}
          </div>
        </div>
      ))}
    </div>
  );
}
