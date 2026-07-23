import { redirect } from "next/navigation";
import Link from "next/link";
import { StarIcon } from "@heroicons/react/24/outline";
import { getUser } from "@/server/auth-helpers";
import { AuthForm } from "@/components/auth/AuthForm";
import { Brand, Logo } from "@/components/layout/Brand";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const user = await getUser();
  if (user) redirect("/dashboard");
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );

  return (
    <main className="flex min-h-dvh flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* ── Sign-in ───────────────────────────────────────────── */}
      <div className="flex min-w-0 items-center justify-center px-6 py-16 sm:px-10">
        <div className="w-full max-w-sm">
          <Link href="/">
            <Brand height={28} />
          </Link>

          <p className="eyebrow mt-12">Welcome back</p>
          <h1 className="mt-3 text-[32px] font-semibold leading-[1.05] tracking-tightest text-ink sm:text-[40px]">
            Sign in to
            <br />
            inboxrow.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted">
            Send personalized campaigns and follow-up sequences from your team&apos;s
            own Gmail — on your real deliverability and quota.
          </p>

          <AuthForm mode="signin" googleEnabled={googleEnabled} />

          <p className="mt-10 border-t border-line pt-5 text-[12px] leading-relaxed text-faint">
            <Link href="/" className="underline hover:text-ink">
              ← Back to home
            </Link>{" "}
            · © {new Date().getFullYear()} inboxrow ·{" "}
            <Link href="/privacy" className="underline hover:text-ink">
              Privacy
            </Link>{" "}
            ·{" "}
            <Link href="/terms" className="underline hover:text-ink">
              Terms
            </Link>
          </p>
        </div>
      </div>

      {/* ── The thesis: a personal note, landing as a real inbox row ── */}
      <div className="relative hidden min-w-0 flex-col justify-center overflow-hidden bg-ink p-12 lg:flex">
        <div
          className="pointer-events-none absolute -right-32 -top-24 h-[28rem] w-[28rem] rounded-full bg-accent-500/25 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-signal-500/15 blur-3xl"
          aria-hidden
        />
        <div className="relative mx-auto w-full max-w-md">
          <Logo height={22} className="text-white/90" />
          <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-300">
            Primary · 9:41 AM
          </p>
          <InboxMock />
          <p className="mt-7 max-w-sm text-base leading-relaxed text-white/70">
            Sent from your Gmail. It lands like a note from a person — because it
            is one. Merge fields fill in, follow-ups thread, opens and replies
            come back to you.
          </p>
        </div>
      </div>
    </main>
  );
}

function InboxMock() {
  return (
    <div className="mt-4 animate-fade-up overflow-hidden rounded-2xl bg-surface shadow-pop ring-1 ring-black/5">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">
          Inbox
        </span>
        <span className="text-[11px] font-medium text-faint">3 unread</span>
      </div>
      <div className="relative flex gap-3 bg-accent-50/70 px-4 py-3.5">
        <span className="absolute inset-y-0 left-0 w-[3px] bg-accent-600" aria-hidden />
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-signal-500" aria-hidden />
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-100 text-xs font-semibold text-accent-700">
          JL
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm font-semibold text-ink">Jordan Lee</span>
            <span className="shrink-0 text-[11px] font-medium text-faint">9:41 AM</span>
          </div>
          <div className="truncate text-sm font-medium text-ink">
            Quick question,{" "}
            <span className="rounded bg-accent-100 px-1 text-accent-700">Ada</span>
          </div>
          <div className="truncate text-body text-muted">
            Saw you just shipped the new docs — wanted to ask how you…
          </div>
        </div>
        <StarIcon className="mt-0.5 h-4 w-4 shrink-0 text-signal-500" fill="currentColor" strokeWidth={1.5} />
      </div>
      {[
        { from: "GitHub", subject: "[acme/web] 3 new pull requests", time: "8:02" },
        { from: "Figma", subject: "Weekly digest for your team", time: "Tue" },
      ].map((r) => (
        <div key={r.from} className="flex gap-3 border-t border-line px-4 py-3">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-transparent" aria-hidden />
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-medium text-faint">
            {r.from[0]}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm text-muted">{r.from}</span>
              <span className="shrink-0 text-[11px] font-medium text-faint">{r.time}</span>
            </div>
            <div className="truncate text-body text-faint">{r.subject}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
