import Link from "next/link";
import { Brand } from "@/components/layout/Brand";

export const metadata = { title: "Privacy Policy — inboxrow" };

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

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/">
        <Brand height={24} />
      </Link>
      <h1 className="mt-10 text-3xl font-semibold tracking-tight text-ink">
        Privacy Policy
      </h1>
      <p className="mt-2 text-sm text-faint">Last updated: July 23, 2026</p>

      <P>
        inboxrow is a tool for sending cold email from your own mailboxes. This
        page explains, in plain English, what information we collect, why, and
        what we do with it.
      </P>

      <H>The short version</H>
      <UL>
        <li>
          We collect the details you give us when you request access, and the
          data you bring into the product to run your campaigns.
        </li>
        <li>We use it to run inboxrow for you — nothing else.</li>
        <li>
          We never sell your data, and we never use your contact lists or email
          content for anything except sending your campaigns.
        </li>
        <li>Ask us to delete your data and we will.</li>
      </UL>

      <H>What we collect on this website</H>
      <P>
        When you fill in the “Request access” form, we collect your name, work
        email, company, and what you plan to send. That&apos;s it — we use it to
        reply to you and set up your access.
      </P>
      <P>
        The form is delivered to our inbox by Web3Forms, a form-to-email
        service, which processes your submission for that one purpose.
      </P>
      <P>
        This website doesn&apos;t use analytics or advertising trackers, and
        doesn&apos;t set tracking cookies. The page loads its font from a
        third-party host (rsms.me), which sees a standard web request (like your
        IP address) when the font loads.
      </P>

      <H>What we collect when you use inboxrow</H>
      <P>If you become a customer, we handle:</P>
      <UL>
        <li>
          <b>Account details</b> — your name, email, and login information.
        </li>
        <li>
          <b>Mailbox connections</b> — the authorization you grant so inboxrow
          can send from your own mailboxes. We store the connection credentials
          securely and use them only to send and manage your campaigns.
        </li>
        <li>
          <b>Campaign data</b> — the contact lists you upload, the emails you
          write, and your sending settings.
        </li>
        <li>
          <b>Activity data</b> — sends, replies, and delivery status, so your
          dashboard and reports work.
        </li>
      </UL>

      <H>Google user data and Limited Use</H>
      <P>
        When you connect a Google account, inboxrow asks only for the permission
        it needs to set up sending from your own mailbox. Specifically, we
        request access to create and manage the files inboxrow itself creates in
        your Google Drive (<code>drive.file</code>), to read and write those
        spreadsheets (<code>spreadsheets</code>), and to create and deploy the
        Apps Script that sends your campaigns (<code>script.projects</code>,{" "}
        <code>script.deployments</code>). We use these solely to provision, per
        campaign, the spreadsheet and sender script that run in your own account
        so mail sends from your own Gmail on your own quota.
      </P>
      <P>
        Gmail sending itself is authorized separately by you, to your own
        script, under your own account. Our servers never read your inbox beyond
        detecting replies to your campaigns, and never send mail themselves.
        OAuth tokens are stored encrypted (AES-256-GCM) at rest and used only for
        the operations above.
      </P>
      <P>
        inboxrow&apos;s use and transfer of information received from Google APIs
        to any other app will adhere to the{" "}
        <a
          className="underline"
          href="https://developers.google.com/terms/api-services-user-data-policy"
          target="_blank"
          rel="noreferrer"
        >
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. We do not sell Google user
        data, do not use it for advertising, and do not allow humans to read it
        except with your explicit consent, for security purposes, or where
        required by law.
      </P>

      <H>Your contacts&apos; data</H>
      <P>
        The contact lists you upload belong to you. You decide who is on them; we
        process that data only on your instructions, to run your campaigns.
      </P>
      <P>
        We don&apos;t use your contacts for our own marketing, don&apos;t share
        them with other customers, and don&apos;t sell them to anyone. When you
        delete a list or close your account, we delete it.
      </P>
      <P>
        You&apos;re responsible for having a lawful basis to email the people on
        your lists — see our{" "}
        <Link href="/terms" className="underline">
          Terms of Service
        </Link>{" "}
        for what that means.
      </P>

      <H>What we never do</H>
      <UL>
        <li>Sell or rent your data. To anyone, ever.</li>
        <li>
          Read your mailbox beyond what&apos;s needed to send campaigns and
          detect replies.
        </li>
        <li>Use your lists, copy, or results to benefit other customers.</li>
      </UL>

      <H>Who we share data with</H>
      <P>
        Only the service providers we need to run inboxrow — such as hosting,
        form delivery, and your own email provider (which necessarily processes
        the mail you send through it). They may only use your data to provide
        their service to us.
      </P>
      <P>Beyond that, we&apos;d only disclose data if the law genuinely requires it.</P>

      <H>How long we keep it</H>
      <P>
        Access requests: as long as needed to respond and set you up. Customer
        data: for as long as you have an account. When you close your account —
        or just ask — we delete your data within 30 days, except the minimum we
        must keep for legal or accounting reasons.
      </P>

      <H>Security</H>
      <P>
        We keep the surface area small on purpose: few systems, few providers,
        credentials stored encrypted, and access limited to the people who run
        the service. No system is perfectly secure, but less infrastructure
        means less to go wrong — that&apos;s the whole idea behind inboxrow.
      </P>

      <H>Your rights</H>
      <P>
        You can ask us at any time to show you the data we hold about you,
        correct it, export it, or delete it. Email us and we&apos;ll sort it out
        — no forms, no runaround. Depending on where you live (for example the
        EU/UK under GDPR, or California under CCPA), these rights are also
        guaranteed by law.
      </P>

      <H>Changes to this policy</H>
      <P>
        If we change this policy in a way that matters, we&apos;ll update the
        date at the top and let active customers know by email.
      </P>

      <H>Contact</H>
      <P>
        Questions about your data? Email us at{" "}
        <a className="underline" href="mailto:pranav.kumar@inboxrow.com">
          pranav.kumar@inboxrow.com
        </a>
        . A real person reads it.
      </P>

      <p className="mt-12 border-t border-line pt-5 text-[12px] text-faint">
        © {new Date().getFullYear()} inboxrow ·{" "}
        <Link href="/terms" className="underline hover:text-ink">
          Terms of Service
        </Link>
      </p>
    </main>
  );
}
