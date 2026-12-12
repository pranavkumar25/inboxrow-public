import { requireOrg } from "@/server/auth-helpers";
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
  direct_not_trusted: {
    title: "Direct sending isn't enabled for your organization yet",
    body: "An owner or admin turns it on below, once your Google Workspace admin has trusted inboxrow.",
  },
  direct_not_configured: {
    title: "Direct sending isn't available on this deployment",
    body: "inboxrow's Gmail client isn't configured. Use the Apps Script method, or bring your own Google client below.",
  },
};

const MODE_LABEL: Record<string, string> = {
  byo: "Your own Google app (BYO)",
  central: "inboxrow's shared Google app",
  none: "No Google app configured",
};

export default async function GoogleSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string; error?: string; mode?: string }>;
}) {
  const { org, user, role } = await requireOrg();
  const status = await getGoogleStatus(org.id, user.id);
  const canManage = role === "owner" || role === "admin" || role === "platform";
  const redirectUri = connectRedirectUri();
  const sp = await searchParams;

  return (
    <div className="max-w-2xl space-y-6">
      {sp.google === "connected" && (
        <Banner tone="success" title="Google connected">
          {sp.mode === "direct"
            ? "Your Gmail is connected for direct sending. New campaigns you own go live without anything being added to your Drive."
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
                : status.memberTransport === "GMAIL_API"
                  ? "Connected · Direct"
                  : "Connected · Apps Script"}
          </Badge>
        </div>

        {status.memberConnected ? (
          <>
            <p className="mt-4 text-sm text-muted">
              Sending as{" "}
              <span className="font-medium text-ink">{status.memberEmail}</span>
              {status.memberTransport === "GMAIL_API"
                ? ", directly through the Gmail API. Nothing is stored in your Drive; inboxrow can send and read message headers, never message bodies."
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
            {status.memberTransport === "GMAIL_API" && status.memberLastSyncAt && !status.memberBrokenAt && (
              <p className="mt-2 text-xs text-faint">
                Replies and bounces last checked{" "}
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
            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href={
                  status.memberTransport === "GMAIL_API"
                    ? "/api/google/connect?mode=direct"
                    : "/api/google/connect"
                }
                className={buttonClass(status.memberBrokenAt ? "accent" : "secondary", "sm")}
              >
                Reconnect
              </a>
              {status.memberTransport === "APPS_SCRIPT" && status.direct.allowed && (
                <a href="/api/google/connect?mode=direct" className={buttonClass("secondary", "sm")}>
                  Switch to Direct sending
                </a>
              )}
              {status.memberTransport === "GMAIL_API" && (
                <a href="/api/google/connect" className={buttonClass("ghost", "sm")}>
                  Switch to Apps Script
                </a>
              )}
              <form action={disconnectGoogleSendingAction}>
                <Button type="submit" variant="ghost" size="sm">
                  Disconnect
                </Button>
              </form>
            </div>
            {status.memberTransport === "GMAIL_API" && status.memberDirectCampaigns > 0 && (
              <p className="mt-3 text-xs text-faint">
                {status.memberDirectCampaigns} live campaign
                {status.memberDirectCampaigns === 1 ? " sends" : "s send"} directly. Switching
                to Apps Script or disconnecting pauses {status.memberDirectCampaigns === 1 ? "it" : "them"} until
                you reconnect with Direct sending.
              </p>
            )}
            {status.memberTransport === "APPS_SCRIPT" && status.memberScriptCampaigns > 0 && status.direct.allowed && (
              <p className="mt-3 text-xs text-faint">
                Switching only affects new campaigns. Your{" "}
                {status.memberScriptCampaigns} running campaign
                {status.memberScriptCampaigns === 1 ? "" : "s"} keep sending
                through the script until {status.memberScriptCampaigns === 1 ? "it finishes" : "they finish"}.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Your emails send from your own Gmail, on your own daily limit (up
              to ~1,500/day on Workspace). Choose how inboxrow reaches it:
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">Direct</span>
                  <Badge tone="accent">Google Workspace</Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  inboxrow sends through the Gmail API. One consent screen,
                  nothing added to your Drive, replies tracked from headers only.
                </p>
                {status.direct.allowed ? (
                  <a
                    href="/api/google/connect?mode=direct"
                    className={buttonClass("accent", "sm") + " mt-3 inline-flex"}
                  >
                    Connect directly
                  </a>
                ) : (
                  <p className="mt-3 text-xs leading-relaxed text-faint">
                    {status.direct.reason === "not_trusted"
                      ? "Needs a one-time step by your Workspace admin, then an inboxrow owner or admin turns it on below."
                      : "Not available on this deployment yet."}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-line p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">Apps Script</span>
                  <Badge tone="neutral">Any Google account</Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  One inboxrow script in your Drive sends for every campaign.
                  Works with personal @gmail.com and without admin help.
                </p>
                {status.mode === "none" ? (
                  <p className="mt-3 text-xs text-faint">
                    No Google app is configured for this organization yet — set
                    one up below first.
                  </p>
                ) : (
                  <a
                    href="/api/google/connect"
                    className={buttonClass("secondary", "sm") + " mt-3 inline-flex"}
                  >
                    Connect with Apps Script
                  </a>
                )}
              </div>
            </div>
          </>
        )}
      </Card>

      {/* ── Direct sending: Workspace admin trust (centralized client) ── */}
      {status.direct.via === "central_gmail" && (
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <SectionTitle>Direct sending for your Workspace</SectionTitle>
            <Badge tone={status.directTrustedAt ? "success" : "warning"}>
              {status.directTrustedAt ? "On" : "Off"}
            </Badge>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Your Google Workspace admin approves inboxrow once for your whole
            domain. After that, every member connects with a single consent
            screen and no script or file is created in anyone's Drive.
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
                {status.gmailClientId ? (
                  <code className="mt-1 block break-all rounded bg-ink/90 px-2 py-1 font-mono text-[11px] text-white">
                    {status.gmailClientId}
                  </code>
                ) : null}
              </li>
              <li>
                Select <b>inboxrow</b>, choose who it applies to, and set access
                to <b>Trusted</b>.
              </li>
            </ol>
          </div>
          {canManage ? (
            status.directTrustedAt ? (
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
          )}
        </Card>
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
