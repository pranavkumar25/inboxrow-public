import Link from "next/link";
import { Brand } from "@/components/layout/Brand";

export const metadata = { title: "Privacy Policy — InboxRow" };

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mt-10 text-lg font-semibold tracking-tight text-ink">{children}</h2>
);
const P = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3 text-sm leading-relaxed text-muted">{children}</p>
);

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/">
        <Brand height={24} />
      </Link>
      <h1 className="mt-10 text-3xl font-semibold tracking-tight text-ink">
        Privacy Policy
      </h1>
      <p className="mt-2 text-sm text-faint">Last updated: July 24, 2026</p>

      <P>
        InboxRow (&quot;we&quot;, &quot;us&quot;) is an email campaign platform
        that sends personalized mail-merge campaigns and follow-up sequences
        from your own Gmail account. This policy explains what we collect, why,
        and how we handle it.
      </P>

      <H>Information we collect</H>
      <P>
        <b>Account information.</b> Your name, email address, and password hash
        (or Google profile basics if you sign in with Google), plus the
        organization you create or join.
      </P>
      <P>
        <b>Campaign and audience data.</b> The campaigns, templates, contact
        lists, and tags you upload or create. This data belongs to your
        organization and is only used to run your campaigns.
      </P>
      <P>
        <b>Engagement events.</b> Open, click, reply, bounce, and unsubscribe
        events for mail you send, used to power your analytics.
      </P>

      <H>Google user data</H>
      <P>
        When you connect a Google account for sending, we request permission to
        create a spreadsheet and an Apps Script project in your Google Drive
        (scopes: <code>drive.file</code>, <code>spreadsheets</code>,{" "}
        <code>script.projects</code>, <code>script.deployments</code>). These
        are used solely to provision, per campaign, the Sheet and script that
        send your mail from your own Gmail account. Gmail sending itself is
        authorized separately by you, to your own script, under your own
        account — our servers never read your inbox and never send mail
        themselves.
      </P>
      <P>
        OAuth tokens are stored encrypted (AES-256-GCM) at rest and are used
        only for the operations above. We do not sell Google user data, do not
        use it for advertising, and do not allow humans to read it except with
        your explicit consent, for security purposes, or where required by law.
      </P>
      <P>
        InboxRow&apos;s use and transfer of information received from Google
        APIs adheres to the{" "}
        <a
          className="underline"
          href="https://developers.google.com/terms/api-services-user-data-policy"
          target="_blank"
          rel="noreferrer"
        >
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements.
      </P>

      <H>How we use information</H>
      <P>
        To operate the service: run your campaigns, show your analytics, manage
        your team, and send you transactional emails (verification, password
        reset, invitations). We do not sell your data or use it for
        third-party advertising.
      </P>

      <H>Sharing</H>
      <P>
        We share data only with the infrastructure providers needed to run the
        service — hosting (Vercel), database (Supabase), and transactional
        email (Loops) — each bound by their own security and privacy
        obligations. We disclose data if required by law.
      </P>

      <H>Retention &amp; deletion</H>
      <P>
        Your data is retained while your account is active. You can disconnect
        your Google account at any time in Settings (which deletes the stored
        tokens), and you can request deletion of your account and all
        associated data by contacting us.
      </P>

      <H>Security</H>
      <P>
        All traffic is encrypted in transit (TLS). OAuth tokens and
        organization credentials are encrypted at rest. Access to production
        systems is restricted.
      </P>

      <H>Contact</H>
      <P>
        Questions or deletion requests:{" "}
        <a className="underline" href="mailto:support@inboxrow.com">
          support@inboxrow.com
        </a>
        .
      </P>

      <p className="mt-12 border-t border-line pt-5 text-[12px] text-faint">
        © {new Date().getFullYear()} InboxRow ·{" "}
        <Link href="/terms" className="underline hover:text-ink">
          Terms of Service
        </Link>
      </p>
    </main>
  );
}
