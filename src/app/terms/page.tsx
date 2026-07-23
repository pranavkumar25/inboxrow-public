import Link from "next/link";
import { Brand } from "@/components/layout/Brand";

export const metadata = { title: "Terms of Service — inboxrow" };

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mt-10 text-lg font-semibold tracking-tight text-ink">{children}</h2>
);
const P = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3 text-sm leading-relaxed text-muted">{children}</p>
);
const UL = ({ children }: { children: React.ReactNode }) => (
  <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
    {children}
  </ul>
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
      <p className="mt-2 text-sm text-faint">Last updated: July 23, 2026</p>

      <P>
        These are the terms for using inboxrow. We&apos;ve kept them short and
        readable on purpose. By requesting access or using the service, you agree
        to them.
      </P>

      <H>The short version</H>
      <UL>
        <li>
          inboxrow sends cold email from your own mailboxes. Your domains, your
          reputation, your responsibility to use them lawfully.
        </li>
        <li>
          Send honest, legal email to people you&apos;re allowed to contact, and
          honor opt-outs.
        </li>
        <li>You own your lists and your copy. We just run the software.</li>
        <li>
          Deliverability is never guaranteed — by us or anyone. We give you the
          safest setup we know.
        </li>
      </UL>

      <H>The service</H>
      <P>
        inboxrow is software for sending cold email campaigns natively from
        mailboxes you own and control, with sending limits, schedules,
        follow-ups, and reporting. It is currently invite-only: we approve each
        account, and we may decline a request at our discretion.
      </P>
      <P>
        Warm-up matters. The service is built around warmed mailboxes and gradual
        ramp-up, and we expect you to follow the sending practices we set up with
        you.
      </P>

      <H>Your account</H>
      <P>
        Keep your login credentials safe — you&apos;re responsible for what
        happens under your account. Give us accurate information when you request
        access and keep it up to date. If you&apos;re an agency sending from
        client mailboxes, you&apos;re responsible for having your clients&apos;
        permission to do so.
      </P>

      <H>Acceptable use — the important part</H>
      <P>
        Cold email is legal when done right, and inboxrow only works if everyone
        on it does it right. You agree to:
      </P>
      <UL>
        <li>
          Comply with the email laws that apply to you and your recipients — such
          as CAN-SPAM (US), GDPR and PECR (EU/UK), and CASL (Canada).
        </li>
        <li>
          Only email people you have a lawful basis to contact, from lists you
          built legitimately.
        </li>
        <li>
          Identify yourself honestly — real name, real company, no fake or
          misleading sender details or subject lines.
        </li>
        <li>
          Honor opt-outs promptly and include a way to opt out or reply in your
          emails.
        </li>
        <li>
          Never send illegal, deceptive, or harmful content — no phishing, scams,
          malware, or harassment.
        </li>
      </UL>
      <P>
        If your sending draws serious spam complaints or breaks these rules, we
        may pause your campaigns or suspend your account — usually after talking
        to you first, immediately if it&apos;s serious.
      </P>

      <H>Your mailboxes and email provider</H>
      <P>
        inboxrow sends through mailboxes and domains that you own, on accounts you
        hold with your email provider. That means:
      </P>
      <UL>
        <li>
          You authorize inboxrow to connect to those mailboxes to send campaigns
          and detect replies. You can revoke that access at any time.
        </li>
        <li>
          Your provider&apos;s own terms and sending limits apply to you.
          inboxrow&apos;s controls are designed to keep you inside them, but
          staying in good standing with your provider is your responsibility.
        </li>
        <li>
          If your provider throttles, flags, or suspends a mailbox or domain,
          that&apos;s between you and them — we&apos;ll help where we can, but we
          can&apos;t control it.
        </li>
      </UL>

      <H>Your content and data</H>
      <P>
        Your contact lists, email copy, and campaign data are yours. You give us
        permission to store and process them only as needed to run the service
        for you. How we handle data is covered in our{" "}
        <Link href="/privacy" className="underline">
          Privacy Policy
        </Link>
        .
      </P>

      <H>Fees</H>
      <P>
        inboxrow is priced per setup, agreed with you when you get access.
        We&apos;ll always tell you the price before you owe anything, and give you
        notice before any price change. Costs you pay third parties — domains,
        mailbox hosting — are separate and yours.
      </P>

      <H>No deliverability guarantees</H>
      <P>
        Nothing in email is risk-free. Native sending from warmed mailboxes at a
        controlled pace is the safest approach we know, but we can&apos;t and
        don&apos;t guarantee inbox placement, reply rates, or that a domain or
        mailbox will never be flagged. Any numbers on our website describe how the
        product is configured, not a promised outcome.
      </P>

      <H>Ending things</H>
      <P>
        You can stop using inboxrow and close your account at any time. We can
        suspend or close accounts that break these terms, put other users or the
        service at risk, or don&apos;t pay. If we discontinue the service,
        we&apos;ll give you reasonable notice and a way to export your data.
      </P>

      <H>Liability, plainly</H>
      <P>
        inboxrow is provided “as is.” To the maximum extent the law allows:
        we&apos;re not liable for indirect losses (like lost profits, lost deals,
        or a burned domain), and our total liability to you is capped at what you
        paid us in the 12 months before the claim. You&apos;re responsible for the
        campaigns you send — if your sending breaks the law and someone comes
        after us for it, that&apos;s on you.
      </P>
      <P>
        Nothing here limits liability that can&apos;t legally be limited, or your
        rights as a consumer where those apply.
      </P>

      <H>Changes to these terms</H>
      <P>
        If we change these terms in a way that matters, we&apos;ll update the date
        at the top and notify active customers by email before the changes take
        effect. Continuing to use inboxrow after that means you accept the new
        terms.
      </P>

      <H>Contact</H>
      <P>
        Questions about these terms? Email{" "}
        <a className="underline" href="mailto:pranav.kumar@inboxrow.com">
          pranav.kumar@inboxrow.com
        </a>{" "}
        — we answer every message personally.
      </P>

      <p className="mt-12 border-t border-line pt-5 text-[12px] text-faint">
        © {new Date().getFullYear()} inboxrow ·{" "}
        <Link href="/privacy" className="underline hover:text-ink">
          Privacy Policy
        </Link>
      </p>
    </main>
  );
}
