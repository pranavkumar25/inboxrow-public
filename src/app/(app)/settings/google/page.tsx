import type { SendingMethod } from "@prisma/client";
import { requireOrg } from "@/server/auth-helpers";
import { METHOD_LABEL, METHOD_MODE, type MethodUnavailableReason } from "@/server/sendingMethods";
import { getGoogleStatus } from "@/server/google/status";
import { isConsumerGmail } from "@/server/sendState";
import { connectRedirectUri } from "@/server/google/credentials";
import {
  saveOrgGoogleCredentialsAction,
  clearOrgGoogleCredentialsAction,
  disconnectGoogleSendingAction,
  confirmGmailTrustAction,
  clearGmailTrustAction,
} from "./actions";
import {
  Card,
  SectionTitle,
  Badge,
  Button,
  Banner,
  buttonClass,
} from "@/components/ui";

export const dynamic = "force-dynamic";

const fieldClass =
  "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent-400 focus:ring-2 focus:ring-accent-100";

const CONNECT_ERRORS: Record<string, { title: string; body: string }> = {
  missing_scopes: {
    title: "Both Gmail permissions are needed",
    body: "Direct sending needs permission to send, and to read message headers so replies and bounces stop the sequence. Connect again and leave both boxes ticked.",
  },
  personal_gmail: {
    title: "Direct sending is for Google Workspace accounts",
    body: "Personal @gmail.com accounts can't be trusted by a Workspace admin. Use the Apps Script method below for this account.",
  },
  no_refresh_token: {
    title: "Google didn't return a long-lived token",
    body: "Remove inboxrow at myaccount.google.com/permissions, then connect again.",
  },
  method_not_trusted: {
    title: "Direct sending isn't enabled for your organization yet",
    body: "An owner or admin turns it on below, once your Google Workspace admin has trusted inboxrow.",
  },
  method_not_configured: {
    title: "That sending method isn't set up on this deployment",
    body: "Pick another method below, or contact inboxrow support.",
  },
  method_not_allowed: {
    title: "That sending method isn't enabled for your organization",
    body: "Your inboxrow plan uses the methods shown below. Contact inboxrow support to change them.",
  },
  method_no_byo: {
    title: "Your organization hasn't added its own Google app",
    body: "An owner or admin adds it under Organization Google app below.",
  },
  method_personal_gmail: {
    title: "Direct sending is for Google Workspace accounts",
    body: "Use an Apps Script method for a personal @gmail.com account.",
  },
  no_method: {
    title: "No sending method is available yet",
    body: "Ask an owner or admin to finish the Google setup below, or contact inboxrow support.",
  },
};

/** What each method is, in one line, for the option cards. */
const METHOD_BLURB: Record<SendingMethod, string> = {
  DIRECT:
    "inboxrow sends through the Gmail API. One consent screen, nothing added to your Drive, replies tracked from headers only.",
  DIRECT_BYO:
    "Same as Direct, through your organization's own Google app, so it never leaves your Workspace's control.",
  SCRIPT_INDIVIDUAL:
    "One inboxrow script in your Drive sends for every campaign. Works with personal @gmail.com and without admin help.",
  SCRIPT_SHARED:
    "inboxrow's shared Google script runs as you on Google's servers. Nothing in your Drive and no Gmail tokens stored by inboxrow.",
};

const METHOD_TAG: Record<SendingMethod, string> = {
  DIRECT: "Google Workspace",
  DIRECT_BYO: "Your Google app",
  SCRIPT_INDIVIDUAL: "Any Google account",
  SCRIPT_SHARED: "Enterprise",
};

const UNAVAILABLE_TEXT: Record<MethodUnavailableReason, string> = {
  not_trusted:
    "Needs a one-time step by your Workspace admin, then an inboxrow owner or admin turns it on below.",
  not_configured: "Not available on this deployment yet.",
  no_byo: "Needs your organization's own Google app (see below).",
  not_allowed: "Not enabled for your organization.",
  personal_gmail: "Needs a Google Workspace account.",
};

/** Which method the member's current connection corresponds to. */
function currentMethod(transport: string | null, clientSource: string | null): SendingMethod | null {
  if (transport === "GMAIL_API") return clientSource === "byo" ? "DIRECT_BYO" : "DIRECT";
  if (transport === "SHARED_SCRIPT") return "SCRIPT_SHARED";
  if (transport === "APPS_SCRIPT") return "SCRIPT_INDIVIDUAL";
  return null;
}

const MODE_LABEL: Record<string, string> = {
  byo: "Your own Google app (BYO)",
  central: "inboxrow's shared Google app",
  none: "No Google app configured",
};

export default async function GoogleSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string; error?: string; mode?: string; welcome?: string }>;
}) {
  const { org, user, role } = await requireOrg();
  const status = await getGoogleStatus(org.id, user.id, user.email);
  const canManage = role === "owner" || role === "admin" || role === "platform";
  const redirectUri = connectRedirectUri();
  const sp = await searchParams;
  const { policy } = status;

  const current = currentMethod(status.memberTransport, status.memberClientSource);
  const directOption = policy.options.find((o) => o.method === "DIRECT");
  // Self-serve orgs on the individual script get nudged to Direct once their
  // Workspace admin trusts inboxrow; this card shows owners how.
  const showTrustCard =
    !policy.managed && Boolean(status.gmailClientId) && directOption !== undefined;
  const otherMethods = policy.options.filter((o) => o.method !== current && o.available);
  const liveOnCurrent = status.memberTransport ? status.memberCampaigns[status.memberTransport] : 0;
  const liveElsewhere =
    status.memberCampaigns.APPS_SCRIPT +
    status.memberCampaigns.GMAIL_API +
    status.memberCampaigns.SHARED_SCRIPT -
    liveOnCurrent;
  const connectHref = (m: SendingMethod) => `/api/google/connect?mode=${METHOD_MODE[m]}`;
  const showUpgradeNudge =
    !policy.managed &&
    current === "SCRIPT_INDIVIDUAL" &&
    !isConsumerGmail(status.memberEmail) &&
    directOption?.reason === "not_trusted";

  return (
    <div className="max-w-2xl space-y-6">
      {sp.welcome && !status.memberConnected && (
        <Banner tone="neutral" title="Last step: connect the Gmail you'll send from">
          {policy.recommended
            ? `We've picked the best way for your account: ${METHOD_LABEL[policy.recommended]}. Click Connect Gmail below; you can switch later.`
            : "An owner or admin needs to finish the Google setup below first."}
        </Banner>
      )}
      {sp.google === "connected" && (
        <Banner tone="success" title="Google connected">
          {sp.mode === "direct" || sp.mode === "direct_byo"
            ? "Your Gmail is connected for direct sending. New campaigns you own go live without anything being added to your Drive."
            : sp.mode === "shared"
              ? "Your Gmail is linked to inboxrow's shared sending script. New campaigns you own go live with no further steps."
              : "Your Gmail is linked. Campaigns you own will provision and send from it."}
        </Banner>
      )}
      {(sp.google === "denied" || sp.google === "error") && (
        <Banner tone="strong" title="Google connection didn't finish">
          The consent was cancelled or failed. You can try connecting again below.
        </Banner>
      )}
      {(() => {
        const e = CONNECT_ERRORS[sp.google ?? ""] ?? CONNECT_ERRORS[sp.error ?? ""];
        return e ? (
          <Banner tone="strong" title={e.title}>
            {e.body}
          </Banner>
        ) : null;
      })()}
      {sp.error === "no_google_client" && (
        <Banner tone="strong" title="No Google app configured">
          Add your organization's Google credentials below (or ask an admin to),
          then connect your Gmail.
        </Banner>
      )}

      {/* ── This member's sending connection ─────────────────────── */}
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <SectionTitle>Your Gmail connection</SectionTitle>
          <Badge
            tone={
              !status.memberConnected
                ? "warning"
                : status.memberBrokenAt
                  ? "danger"
                  : "success"
            }
          >
            {!status.memberConnected
              ? "Not connected"
              : status.memberBrokenAt
                ? "Needs reconnecting"
                : `Connected · ${current ? METHOD_LABEL[current] : "Gmail"}`}
          </Badge>
        </div>

        {status.memberConnected ? (
          <>
            <p className="mt-4 text-sm text-muted">
              Sending as{" "}
              <span className="font-medium text-ink">{status.memberEmail}</span>
              {status.memberTransport === "GMAIL_API"
                ? ", directly through the Gmail API. Nothing is stored in your Drive; inboxrow can send and read message headers, never message bodies."
                : status.memberTransport === "SHARED_SCRIPT"
                  ? ", through inboxrow's shared Google script, which runs as you on Google's servers. Nothing is in your Drive and inboxrow holds no Gmail tokens."
                  : ", through one inboxrow script in your Drive that every campaign you own reuses."}
            </p>
            {status.memberBrokenAt && (
              <div className="mt-4 rounded-lg border border-signal-600/20 bg-signal-50 px-3 py-2.5 text-sm leading-relaxed text-ink">
                <span className="font-semibold">Sending is paused.</span>{" "}
                Google stopped accepting inboxrow's access to this account
                (for example after a password change, or your admin removing
                trust). Reconnect to resume; queued contacts pick up where they
                left off.
                {status.memberBrokenReason && (
                  <span className="mt-1 block font-mono text-[11px] text-muted">
                    {status.memberBrokenReason}
                  </span>
                )}
              </div>
            )}
            {status.memberTransport !== "APPS_SCRIPT" && status.memberLastSyncAt && !status.memberBrokenAt && (
              <p className="mt-2 text-xs text-faint">
                {status.memberTransport === "SHARED_SCRIPT" ? "Script last checked in " : "Replies and bounces last checked "}
                {status.memberLastSyncAt.toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
                .
              </p>
            )}
            {isConsumerGmail(status.memberEmail) && (
              <div className="mt-4 rounded-lg border border-warning-text/20 bg-warning-tint px-3 py-2.5 text-sm leading-relaxed text-ink">
                <span className="font-semibold">
                  Personal Gmail: ~100 emails/day.
                </span>{" "}
                Google limits personal @gmail.com accounts to roughly 100
                recipients per day from Apps Script (we pace to 90 to protect
                your account). The 1,500/day limit requires a{" "}
                <span className="font-medium">Google Workspace</span> account —
                connect one to raise your quota.
              </div>
            )}
            {showUpgradeNudge && (
              <div className="mt-4 rounded-lg border border-line bg-subtle/60 px-3 py-2.5 text-sm leading-relaxed text-ink">
                <span className="font-semibold">Upgrade to Direct sending.</span>{" "}
                Once your Google Workspace admin trusts inboxrow (2 minutes,
                steps below), you can switch: no script in your Drive and faster
                reply detection.
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {current && (
                <a
                  href={connectHref(current)}
                  className={buttonClass(status.memberBrokenAt ? "accent" : "secondary", "sm")}
                >
                  Reconnect
                </a>
              )}
              {otherMethods.map((o) => (
                <a key={o.method} href={connectHref(o.method)} className={buttonClass("ghost", "sm")}>
                  Switch to {METHOD_LABEL[o.method]}
                </a>
              ))}
              <form action={disconnectGoogleSendingAction}>
                <Button type="submit" variant="ghost" size="sm">
                  Disconnect
                </Button>
              </form>
            </div>
            {liveOnCurrent > 0 && (
              <p className="mt-3 text-xs text-faint">
                {liveOnCurrent} running campaign{liveOnCurrent === 1 ? " uses" : "s use"} this
                method. Switching or disconnecting pauses {liveOnCurrent === 1 ? "it" : "them"} until
                you reconnect this way.
              </p>
            )}
            {liveElsewhere > 0 && (
              <p className="mt-2 text-xs text-faint">
                {liveElsewhere} other running campaign{liveElsewhere === 1 ? " was" : "s were"} launched
                on a different method and {liveElsewhere === 1 ? "needs" : "need"} that connection to keep sending.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Your emails send from your own Gmail, on your own daily limit (up
              to ~1,500/day on Workspace).
            </p>
            {policy.recommended ? (
              <a
                href="/api/google/connect?mode=best"
                className={buttonClass("accent", "md") + " mt-4 inline-flex"}
              >
                Connect Gmail
              </a>
            ) : (
              <p className="mt-4 rounded-lg bg-subtle px-3 py-2 text-sm text-muted">
                No sending method is available yet — set up a Google app below
                first{policy.managed ? ", or contact inboxrow support" : ""}.
              </p>
            )}
            {policy.options.length > 1 && (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {policy.options.map((o) => (
                  <div key={o.method} className="rounded-xl border border-line p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {METHOD_LABEL[o.method]}
                      </span>
                      <Badge tone={o.method === policy.recommended ? "accent" : "neutral"}>
                        {o.method === policy.recommended ? "Recommended" : METHOD_TAG[o.method]}
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-muted">
                      {METHOD_BLURB[o.method]}
                    </p>
                    {o.available ? (
                      <a
                        href={connectHref(o.method)}
                        className={
                          buttonClass(o.method === policy.recommended ? "accent" : "secondary", "sm") +
                          " mt-3 inline-flex"
                        }
                      >
                        Connect this way
                      </a>
                    ) : (
                      <p className="mt-3 text-xs leading-relaxed text-faint">
                        {o.reason ? UNAVAILABLE_TEXT[o.reason] : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      {/* ── Direct sending: Workspace admin trust (self-serve orgs) ── */}
      {showTrustCard && (
        <TrustCard
          title="Direct sending for your Workspace"
          on={Boolean(status.directTrustedAt)}
          clientId={status.gmailClientId}
          canManage={canManage}
          showToggle
        />
      )}

      {/* ── Managed orgs: the client IDs their admin must trust ── */}
      {policy.managed &&
        policy.options.some((o) => o.method === "DIRECT" && o.available) && (
          <TrustCard
            title="Direct sending: Workspace admin step"
            on
            clientId={status.gmailClientId}
            canManage={canManage}
            showToggle={false}
          />
        )}
      {policy.managed &&
        policy.options.some((o) => o.method === "SCRIPT_SHARED" && o.available) &&
        status.sharedScriptClientId && (
          <TrustCard
            title="Shared script: Workspace admin step"
            on
            clientId={status.sharedScriptClientId}
            canManage={canManage}
            showToggle={false}
          />
        )}

      {/* ── Org-level Google app (BYO vs centralized) ────────────── */}
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <SectionTitle>Organization Google app</SectionTitle>
          <Badge tone={status.mode === "byo" ? "success" : status.mode === "central" ? "info" : "warning"}>
            {MODE_LABEL[status.mode]}
          </Badge>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-muted">
          {status.mode === "central" ? (
            <>
              You're using inboxrow's shared Google app — no setup needed. For full
              isolation (your own Cloud project, no shared quota), you can bring
              your own credentials below.
            </>
          ) : status.mode === "byo" ? (
            <>
              This organization uses its own Google Cloud OAuth client. Because the
              app stays “Internal” to your Workspace, no Google verification is
              required.
            </>
          ) : (
            <>
              To send, this organization needs a Google OAuth client. Create one in
              your own Google Cloud project (recommended for Workspace teams) and
              paste it below.
            </>
          )}
        </p>

        {/* Setup guide */}
        <div className="mt-5 rounded-xl border border-line bg-subtle/50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            One-time setup (an admin does this once)
          </p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted">
            <li>
              In{" "}
              <a
                className="text-accent-700 hover:underline"
                href="https://console.cloud.google.com/projectcreate"
                target="_blank"
                rel="noreferrer"
              >
                Google Cloud Console
              </a>
              , create a project.
            </li>
            <li>
              Enable the <b>Google Drive API</b> and <b>Apps Script API</b>. For
              Direct sending, also enable the <b>Gmail API</b>.
            </li>
            <li>
              Configure the OAuth consent screen as <b>Internal</b>. For Direct
              sending, add the scopes <code className="font-mono text-[12px]">gmail.send</code> and{" "}
              <code className="font-mono text-[12px]">gmail.metadata</code> on its Data
              Access page.
            </li>
            <li>
              Create an <b>OAuth client ID</b> (type: Web application) and add this
              exact <b>Authorized redirect URI</b>:
              <code className="mt-1 block break-all rounded bg-ink/90 px-2 py-1 font-mono text-[11px] text-white">
                {redirectUri}
              </code>
            </li>
            <li>Paste the client ID and secret below.</li>
          </ol>
        </div>

        {canManage ? (
          <>
            <form
              action={saveOrgGoogleCredentialsAction}
              className="mt-5 space-y-4"
            >
              <label className="block">
                <span className="text-sm font-medium text-ink">Client ID</span>
                <input
                  name="clientId"
                  required
                  placeholder="xxxxxx.apps.googleusercontent.com"
                  className={fieldClass}
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink">Client secret</span>
                <input
                  name="clientSecret"
                  required
                  type="password"
                  placeholder="GOCSPX-…"
                  className={fieldClass}
                />
              </label>
              <div className="flex items-center gap-2">
                <Button type="submit" variant="accent" size="md">
                  {status.mode === "byo" ? "Update credentials" : "Save credentials"}
                </Button>
              </div>
            </form>

            {status.mode === "byo" && (
              <form
                action={clearOrgGoogleCredentialsAction}
                className="mt-3"
              >
                <Button type="submit" variant="ghost" size="sm">
                  Remove & use shared app
                </Button>
              </form>
            )}
          </>
        ) : (
          <p className="mt-5 text-sm text-faint">
            Only organization owners or admins can change these credentials.
          </p>
        )}
      </Card>
    </div>
  );
}

/** The Workspace admin's one-time "trust this client" steps. */
function TrustCard({
  title,
  on,
  clientId,
  canManage,
  showToggle,
}: {
  title: string;
  on: boolean;
  clientId: string | null;
  canManage: boolean;
  showToggle: boolean;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <SectionTitle>{title}</SectionTitle>
        {showToggle && <Badge tone={on ? "success" : "warning"}>{on ? "On" : "Off"}</Badge>}
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted">
        Your Google Workspace admin approves inboxrow once for your whole domain.
        After that, members connect with a single consent screen, without
        Google's "unverified app" warning, and no file is created in anyone's
        Drive.
      </p>
      <div className="mt-5 rounded-xl border border-line bg-subtle/50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          For your Google Workspace admin (about 2 minutes)
        </p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted">
          <li>
            Open the{" "}
            <a
              className="text-accent-700 hover:underline"
              href="https://admin.google.com/ac/owl/list?tab=configuredApps"
              target="_blank"
              rel="noreferrer"
            >
              Google Admin console → Security → API controls → Manage
              third-party app access
            </a>
            .
          </li>
          <li>
            Click <b>Configure new app</b> and search for this client ID:
            {clientId ? (
              <code className="mt-1 block break-all rounded bg-ink/90 px-2 py-1 font-mono text-[11px] text-white">
                {clientId}
              </code>
            ) : null}
          </li>
          <li>
            Select <b>inboxrow</b>, choose who it applies to, and set access to{" "}
            <b>Trusted</b>.
          </li>
        </ol>
      </div>
      {showToggle &&
        (canManage ? (
          on ? (
            <form action={clearGmailTrustAction} className="mt-4">
              <Button type="submit" variant="ghost" size="sm">
                Turn off for new connections
              </Button>
            </form>
          ) : (
            <form action={confirmGmailTrustAction} className="mt-4">
              <Button type="submit" variant="accent" size="md">
                Our admin has trusted inboxrow, turn it on
              </Button>
            </form>
          )
        ) : (
          <p className="mt-4 text-sm text-faint">
            An organization owner or admin turns this on once your Workspace
            admin has done the step above.
          </p>
        ))}
    </Card>
  );
}
