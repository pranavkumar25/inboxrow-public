import { redirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowRightIcon,
  InboxArrowDownIcon,
  ArrowPathRoundedSquareIcon,
  ChartBarIcon,
} from "@heroicons/react/24/outline";
import { getUser } from "@/server/auth-helpers";
import { Brand } from "@/components/layout/Brand";
import { buttonClass } from "@/components/ui";

export const metadata = {
  title: "inboxrow — email campaigns from your own Gmail",
  description:
    "inboxrow is an email campaign platform: send personalized mail-merge campaigns and automated follow-up sequences from your own Gmail, with open, click, and reply tracking.",
};

// Public, informational home page. Signed-in users are sent to the app; everyone
// else sees what inboxrow is (name + purpose + how it works), with sign-in /
// sign-up as links — the actual auth form lives at /login.
export default async function Home() {
  const user = await getUser();
  if (user) redirect("/dashboard");

  return (
    <div className="min-h-dvh bg-desk text-ink">
      {/* Header */}
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Brand height={26} />
        <nav className="flex items-center gap-3">
          <Link
            href="/login"
            className="text-sm font-medium text-muted transition-colors hover:text-ink"
          >
            Sign in
          </Link>
          <Link href="/signup" className={buttonClass("accent", "sm")}>
            Get started
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <main className="mx-auto max-w-5xl px-6">
        <section className="pt-16 sm:pt-24">
          <p className="eyebrow">Mail-merge &amp; sequencing</p>
          {/* The app name as a literal H1 — matches the OAuth consent screen name. */}
          <h1 className="mt-3 text-5xl font-semibold tracking-tightest text-ink sm:text-6xl">
            inboxrow
          </h1>
          <p className="mt-4 max-w-2xl text-xl font-medium leading-snug text-ink">
            Earn a row in the inbox.
          </p>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted">
            inboxrow is an email campaign platform for teams. It sends
            personalized mail-merge campaigns and automated follow-up sequences
            from your own Gmail account — on your real deliverability and sending
            quota, never a third-party relay — and tracks opens, clicks, and
            replies in one dashboard. Every message goes out from your mailbox, so
            it lands like a note from a person, because it is one.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/signup" className={buttonClass("accent", "lg") + " group"}>
              Create your account
              <ArrowRightIcon
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                strokeWidth={1.5}
              />
            </Link>
            <Link href="/login" className={buttonClass("secondary", "lg")}>
              Sign in
            </Link>
          </div>
        </section>

        {/* What it does */}
        <section className="grid gap-6 py-20 sm:grid-cols-3">
          <Feature
            icon={InboxArrowDownIcon}
            title="Your own mailbox"
            body="Campaigns send from your own Gmail on your real sending quota — up to ~1,500/day on Google Workspace — not a shared relay."
          />
          <Feature
            icon={ArrowPathRoundedSquareIcon}
            title="Sequences that thread"
            body="Multi-step follow-ups reply into the original conversation and stop automatically when someone responds."
          />
          <Feature
            icon={ChartBarIcon}
            title="Real analytics"
            body="Opens, clicks, replies, and bounces come back to a single dashboard so you can see what's landing."
          />
        </section>

        {/* How it works */}
        <section className="border-t border-line py-16">
          <h2 className="text-2xl font-semibold tracking-tight text-ink">
            How it works
          </h2>
          <ol className="mt-6 grid gap-6 sm:grid-cols-3">
            <Step n={1} title="Connect your Google account">
              inboxrow creates a private spreadsheet and sender script in your own
              Google Drive. You authorize sending once, from your own account.
            </Step>
            <Step n={2} title="Build a campaign">
              Upload your contacts, write your email with merge fields, and set the
              schedule, send window, and daily cap.
            </Step>
            <Step n={3} title="Send from your Gmail">
              Messages send from your mailbox, paced safely. Replies and opens
              flow back into your reports.
            </Step>
          </ol>
        </section>
      </main>

      {/* Footer */}
      <footer className="mx-auto max-w-5xl px-6 py-10 text-sm text-faint">
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6">
          <span>© {new Date().getFullYear()} inboxrow</span>
          <nav className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-ink">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-ink">
              Terms of Service
            </Link>
            <a href="mailto:pranav.kumar@inboxrow.com" className="hover:text-ink">
              Contact
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Feature({
  icon: Icon,
  title,
  body,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <Icon className="h-6 w-6 text-accent-600" strokeWidth={1.5} />
      <h3 className="mt-3 text-base font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="list-none">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-100 text-sm font-semibold text-accent-700">
        {n}
      </span>
      <h3 className="mt-3 text-base font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{children}</p>
    </li>
  );
}
