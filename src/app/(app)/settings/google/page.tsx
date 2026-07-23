import { requireOrg } from "@/server/auth-helpers";
import { getGoogleStatus } from "@/server/google/status";
import { isConsumerGmail } from "@/server/sendState";
import { connectRedirectUri } from "@/server/google/credentials";
import {
  saveOrgGoogleCredentialsAction,
  clearOrgGoogleCredentialsAction,
  disconnectGoogleSendingAction,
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

const MODE_LABEL: Record<string, string> = {
  byo: "Your own Google app (BYO)",
  central: "InboxRow's shared Google app",
  none: "No Google app configured",
};

export default async function GoogleSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string; error?: string }>;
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
          Your Gmail is linked. Campaigns you own will provision and send from it.
        </Banner>
      )}
      {(sp.google === "denied" || sp.google === "error") && (
        <Banner tone="strong" title="Google connection didn't finish">
          The consent was cancelled or failed. You can try connecting again below.
        </Banner>
      )}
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
          <Badge tone={status.memberConnected ? "success" : "warning"}>
            {status.memberConnected ? "Connected" : "Not connected"}
          </Badge>
        </div>

        {status.memberConnected ? (
          <>
            <p className="mt-4 text-sm text-muted">
              Sending as{" "}
              <span className="font-medium text-ink">{status.memberEmail}</span>.
              Campaigns you own send from this mailbox, on its own daily quota.
            </p>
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
            <div className="mt-4 flex gap-2">
              <a href="/api/google/connect" className={buttonClass("secondary", "sm")}>
                Reconnect
              </a>
              <form action={disconnectGoogleSendingAction}>
                <Button type="submit" variant="ghost" size="sm">
                  Disconnect
                </Button>
              </form>
            </div>
          </>
        ) : (
          <>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Connect your Google account so InboxRow can create each campaign's
              Sheet + sender script in your Drive. Your emails then send from your
              own Gmail, on your own daily limit (up to ~1,500/day on Workspace).
            </p>
            {status.mode === "none" ? (
              <p className="mt-4 rounded-lg bg-subtle px-3 py-2 text-sm text-muted">
                No Google app is configured for this organization yet — set one up
                below first.
              </p>
            ) : (
              <a
                href="/api/google/connect"
                className={buttonClass("accent", "md") + " mt-4 inline-flex"}
              >
                Connect Google
              </a>
            )}
          </>
        )}
      </Card>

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
              You're using InboxRow's shared Google app — no setup needed. For full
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
              Enable the <b>Google Sheets API</b>, <b>Google Drive API</b>, and{" "}
              <b>Apps Script API</b>.
            </li>
            <li>
              Configure the OAuth consent screen as <b>Internal</b>.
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
