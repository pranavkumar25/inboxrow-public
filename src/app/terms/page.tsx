import Link from "next/link";
import { Brand } from "@/components/layout/Brand";

export const metadata = { title: "Terms of Service — InboxRow" };

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mt-10 text-lg font-semibold tracking-tight text-ink">{children}</h2>
);
const P = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3 text-sm leading-relaxed text-muted">{children}</p>
);

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/">
        <Brand height={24} />
      </Link>
      <h1 className="mt-10 text-3xl font-semibold tracking-tight text-ink">
        Terms of Service
      </h1>
      <p className="mt-2 text-sm text-faint">Last updated: July 24, 2026</p>

      <P>
        These terms govern your use of InboxRow, an email campaign platform
        that sends mail-merge campaigns and follow-up sequences from your own
        Gmail account. By creating an account you agree to them.
      </P>

      <H>Your account &amp; organization</H>
      <P>
        You are responsible for your credentials and for activity under your
        organization. Organization owners and admins control membership,
        Google credentials, and data within their organization.
      </P>

      <H>Acceptable use</H>
      <P>
        You may only send email to recipients you are lawfully permitted to
        contact, and you must comply with applicable anti-spam law (e.g.
        CAN-SPAM, GDPR, the Google/Gmail program policies). Unsubscribe
        requests are honored automatically and must not be circumvented. We may
        suspend accounts that send spam, distribute malware, or abuse Google
        services.
      </P>

      <H>Your Google account</H>
      <P>
        Sending runs from your own Gmail account, under Google&apos;s own
        limits and policies. You can revoke InboxRow&apos;s access at any time
        from Settings or from your Google account permissions page. You are
        responsible for what you send from your account.
      </P>

      <H>Your data</H>
      <P>
        Your campaigns, contacts, and templates remain yours. We process them
        only to provide the service, as described in the{" "}
        <Link href="/privacy" className="underline">
          Privacy Policy
        </Link>
        .
      </P>

      <H>Availability &amp; changes</H>
      <P>
        The service is provided &quot;as is&quot; without warranty. We may
        change or discontinue features, and update these terms — material
        changes will be announced in the app or by email.
      </P>

      <H>Liability</H>
      <P>
        To the maximum extent permitted by law, InboxRow is not liable for
        indirect or consequential damages, lost profits, or data loss arising
        from use of the service.
      </P>

      <H>Contact</H>
      <P>
        <a className="underline" href="mailto:support@inboxrow.com">
          support@inboxrow.com
        </a>
      </P>

      <p className="mt-12 border-t border-line pt-5 text-[12px] text-faint">
        © {new Date().getFullYear()} InboxRow ·{" "}
        <Link href="/privacy" className="underline hover:text-ink">
          Privacy Policy
        </Link>
      </p>
    </main>
  );
}
