# Setup Guide

This app is a mail-merge + sequencing tool that sends from **your own Gmail**
via a Google Apps Script bound to a per-campaign Google Sheet. The Next.js app
is the control plane (upload contacts, compose, schedule, analytics); the Sheet
+ Apps Script in your Drive is the execution engine; Vercel hosts the app and
the open/click tracking endpoints.

---

## Locked configuration

| Decision | Choice |
| --- | --- |
| Senders | Small team, all on the **same Workspace org** (`inboxrow.com`) |
| Sending domain | `inboxrow.com` |
| OAuth consent screen | **Internal** — no Google verification, no token expiry |
| Hosting | Vercel |
| Database | Postgres (Vercel Postgres / Neon / Supabase) |
| Sending quota | ~1,500 recipients/day per sender (Workspace, via Apps Script) |
| Transactional email | Gmail API from a fixed Workspace address, via a service account with domain-wide delegation |

Because the app is **Internal**, you can email **any external recipients** —
"Internal" only restricts who can *sign in to the app* (your team), not who you
can mail.

---

## 1. Google Cloud project

1. **console.cloud.google.com** → create a project (e.g. `gmail-campaigns`) under
   the `inboxrow.com` organization.
2. **APIs & Services → Library** → enable:
   - Google Drive API
   - Apps Script API
   - (Gmail API — used by the bound script at runtime)

   > **Each sender must also enable the Apps Script API for their own account**
   > at <https://script.google.com/home/usersettings> (toggle on). Without this,
   > provisioning fails with *"User has not enabled the Apps Script API."*
3. **APIs & Services → OAuth consent screen**
   - User type: **Internal**
   - App name, support email, developer email.
   - Scopes — add:
     - `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
     - `.../auth/drive.file`
     - `.../auth/script.projects`
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Type: **Web application**
   - Authorized JavaScript origins: `http://localhost:3000`, `https://<your-vercel-domain>`
   - Authorized redirect URIs:
     - `http://localhost:3000/api/auth/callback/google`
     - `https://<your-vercel-domain>/api/auth/callback/google`
   - Copy the **Client ID** and **Client secret** → these become
     `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`.

> If your Workspace admin restricts third-party app access
> (Admin console → Security → Access and data control → API controls),
> mark this OAuth client **Trusted** for the org.

---

## 2. Sending-domain deliverability (`inboxrow.com`)

In **Admin console → Apps → Google Workspace → Gmail**:
- **SPF**: ensure the `inboxrow.com` TXT record includes `include:_spf.google.com`.
- **DKIM**: *Authenticate email* → generate + publish the DKIM key for `inboxrow.com`.
- **DMARC**: publish a `_dmarc.inboxrow.com` TXT record (start with `p=none`).

Each sender who will send *as* `you@inboxrow.com` must add it as a **verified
"Send mail as" alias** in Gmail → Settings → Accounts → "Send mail as".

---

## 3. Transactional email (verification, reset, invites)

These are the emails the app sends about **itself** — confirm your address,
reset your password, you've been invited to an org. They are separate from
campaign mail: campaigns send from each user's own Gmail via Apps Script, while
these send from one fixed address over the **Gmail API**, authenticated by a
Google Cloud **service account with domain-wide delegation**. There is no
refresh token to rotate and no consent screen to revisit, which is what makes it
survive on serverless.

Everything here is included with Workspace — no extra cost, and the Cloud
project needs no billing account.

### 3.1 Pick the From address

Use an address on a domain in your Workspace tenant that already has SPF, DKIM
and DMARC from step 2 — `no-reply@inboxrow.com` is the natural choice.

Impersonation requires a **real, licensed user**, so there are two ways to do
this:

| | Setup | Cost |
| --- | --- | --- |
| **Alias on an existing account** | Add `no-reply@inboxrow.com` as a verified alias under Gmail → Settings → Accounts and Import → **Send mail as** on an account you already pay for. Set `GOOGLE_MAILER_IMPERSONATE` to that account. | Free |
| **Its own mailbox** | Create `no-reply@` as a Workspace user. Leave `GOOGLE_MAILER_IMPERSONATE` blank. | One extra seat |

A Google **Group** cannot be the impersonation target — it has no mailbox. It
can be the From address only as a verified send-as alias.

### 3.2 Create the service account

In the **same Cloud project** as step 1:

1. **APIs & Services → Library** → enable the **Gmail API** (if you haven't).
2. **IAM & Admin → Service Accounts → Create service account**
   - Name it something like `inboxrow-mailer`. It needs **no IAM role** — its
     power comes from the delegation in 3.3, not from project permissions.
3. Open it → **Keys → Add key → Create new key → JSON**. Download it.
4. Copy its **Unique ID** (a long number, shown on the service-account list as
   `OAuth 2 Client ID`) — you need it in the next step.

> The JSON key can send mail as any delegated mailbox in the domain. Treat it
> like `TOKEN_ENCRYPTION_KEY`: never commit it, and store it only in
> `.env.local` and Vercel's encrypted env vars. `.gitignore` carries patterns
> for the usual key filenames, but the safest move is to base64 it straight
> into `.env.local` and delete the download.

**If key creation is blocked.** New Cloud organizations ship with Google's
"Secure by Default" org policy enforced, and step 3 fails with:

```
An Organization Policy that blocks service accounts key creation has been
enforced on your organization.
Enforced Organization Policies IDs: iam.managed.disableServiceAccountKeyCreation
```

Override it **for this project only** — never org-wide:

1. Grant yourself **Organization Policy Administrator**
   (`roles/orgpolicy.policyAdmin`). This must be granted at the **organization**
   node, not the project: switch the Cloud Console resource picker from the
   project to the org, then IAM → Grant access.
2. Switch the picker back to the project → **IAM & Admin → Organization
   policies**.
3. Search `iam.managed.disableServiceAccountKeyCreation` → open it → **Manage
   policy** → **Override parent's policy** → add a rule with **Enforcement:
   Off** → **Set policy**.
4. Repeat for the legacy constraint `iam.disableServiceAccountKeyCreation` if it
   is also listed as enforced.

Give it a couple of minutes to propagate, then create the key. The override is
scoped to this one project, so every other project in the org keeps the
protection.

> This is a deliberate trade: you are switching off a control that exists to
> prevent exactly the risk this key carries. The alternative — a single-mailbox
> OAuth refresh token, which needs no key and no override — has a smaller blast
> radius but breaks whenever that mailbox's password changes, because Google
> revokes refresh tokens carrying Gmail scopes on password change.

### 3.3 Authorize domain-wide delegation

In **Admin console → Security → Access and data control → API controls →
Domain-wide delegation → Add new**:

- **Client ID**: the Unique ID from 3.2.4
- **OAuth scopes**: `https://www.googleapis.com/auth/gmail.send`

Send-only. This key cannot read, search or delete anyone's mail. The scope
string must match exactly, and changes take a few minutes to propagate.

### 3.4 Configure and verify

Base64 the key so it survives copy-paste into a shell or Vercel field:

```bash
base64 -i ~/Downloads/inboxrow-mailer-*.json | tr -d '\n'
```

Put it in `.env.local` as `GOOGLE_MAILER_KEY_JSON`, along with
`GOOGLE_MAILER_FROM`, `GOOGLE_MAILER_FROM_NAME` and — only if you took the alias
route — `GOOGLE_MAILER_IMPERSONATE`.

Verify in two steps, because the two halves fail independently. First check that
delegation works, which sends nothing:

```bash
npm run email:test -- --check
npm run email:test -- --check someone@inboxrow.com   # or probe a specific mailbox
```

That proves the service account can mint a `gmail.send` token for the mailbox.
Once it passes, send a real message to confirm the send-as alias:

```bash
npm run email:test -- you@example.com
```

On failure each step names the specific misconfiguration — delegation not
authorized, mailbox not impersonable, From address not verified — instead of a
raw Google error.

Once it passes, set `REQUIRE_EMAIL_VERIFICATION=true` to enforce verified
addresses at sign-in. Leave it `false` until then, or new signups get locked
out behind an email that never arrives.

> If the mailer is left unconfigured the app still runs — sends log a warning
> and no-op, so local signup works and the verification link appears in the
> server log rather than an inbox.

### Campaign notifications

Beyond account email, the app notifies a campaign's owner and the org's
owners/admins when a campaign launches, completes, or gets stuck (provisioning
failed, sends failing, bounces spiking, daily quota reached, Google connection
broken, or sending never authorized).

Two things make this safe to leave on:

- **Dedupe.** Problem signals arrive *per contact* from `/api/ingest`, so a
  campaign failing 500 sends would otherwise send 500 emails. Every notification
  is claimed against the `CampaignNotification` ledger first — one-shot kinds
  fire once, recurring kinds respect a cooldown (see `server/notifications.ts`).
- **Preferences.** Each user controls what they receive at
  **Settings › Notifications**, and the mail carries `List-Unsubscribe`.
  Account email (verification, reset, invitations) is not opt-out.

The "sending never authorized" check needs the `campaign-health` cron, which
requires `CRON_SECRET` — without it both crons 401 silently.

### Editing the emails

Subjects and bodies live in `src/server/emailTemplates.ts` as HTML + plain-text
pairs, styled to match the in-app auth shell. They are plain TypeScript
functions, so changes are reviewed in a PR like any other code.

---

## 4. Database

Create a Postgres database (Vercel Postgres, Neon, or Supabase) and copy its
pooled connection string into `DATABASE_URL`.

```bash
pnpm install
cp .env.example .env.local       # then fill in the values
pnpm db:migrate:deploy           # apply prisma/migrations to the database
```

### Changing the schema

The schema is tracked by migrations in `prisma/migrations`, and `pnpm build`
runs `prisma migrate deploy`, so a deploy applies any pending migration
automatically. **Editing `prisma/schema.prisma` is not enough** — you must
commit a migration alongside it, or production will run new code against an old
database and every affected page will 500.

```bash
# 1. edit prisma/schema.prisma, then generate the SQL for the delta:
npx prisma migrate diff \
  --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel  prisma/schema.prisma \
  --script > prisma/migrations/$(date +%Y%m%d%H%M%S)_describe_change/migration.sql

# 2. review the SQL, then apply and verify:
pnpm db:migrate:deploy
pnpm db:migrate:status
```

Commit the migration directory with the schema change.

> `pnpm db:push` still exists for scratch databases, but do **not** point it at
> production — it syncs by diffing and will drop columns to match the schema.
> There is deliberately no `migrate dev` script, because `.env.local` may hold
> production credentials and `migrate dev` can offer to reset the database.

Generate the remaining secrets:

```bash
openssl rand -base64 32   # AUTH_SECRET
openssl rand -base64 32   # TOKEN_ENCRYPTION_KEY
openssl rand -hex 24      # INGEST_SECRET
```

---

## 5. Run locally

```bash
pnpm dev
# open http://localhost:3000 and sign in with an inboxrow.com account
```

---

## 6. Deploy to Vercel

1. Push the repo to GitHub and import it into Vercel.
2. Add all `.env.local` values as Vercel environment variables. `DATABASE_URL`
   **and `DIRECT_URL`** must both be present: the build runs
   `prisma migrate deploy`, which connects over the direct (non-pooled) URL, and
   the build fails if it is missing.
3. Set `BETTER_AUTH_URL` and `TRACKING_BASE_URL` to your Vercel URL — these must
   be the live `https://` origin in production, and `http://localhost:3000`
   locally. `BETTER_AUTH_URL` decides the OAuth `redirect_uri` *and* whether
   session cookies are issued `Secure`, so a production value in a local
   `.env.local` breaks sign-in: the browser silently drops the `__Secure-`
   cookie over plain HTTP.
4. Add the Vercel callback URL to the Google OAuth client (step 1.4).
5. Redeploy.

---

## 7. How a campaign runs (first-run authorize)

1. In the app: upload CSV → map fields → write subject/body → define follow-ups
   → **Set up sending**.
2. The sender's first campaign creates one standalone Apps Script
   (`apps-script/Code.gs`, titled "inboxrow sending") in their Drive and deploys
   it as a web app. Later campaigns are added to the same script.
3. **One-time per Google account:** click **Authorize sending** on the campaign
   page. The popup runs Google's consent (personal Gmail: Advanced → Go to
   inboxrow sending; then Select all). That installs the triggers. Campaigns
   added later go live with no popup.
4. From then on the script sends within the configured window, threads follow-ups,
   detects replies (stopping the sequence), and posts events back to the app.
   Completed campaigns are detached from the script after the grace period; the
   script itself stays, so the next campaign needs no new consent.
5. Engine changes ship via the campaign's **Resync** button. A resync never
   changes the scopes of an existing script (that would force re-consent), and
   `pnpm check:script` exercises the engine locally.

---

## 8. Direct Gmail sending (no Apps Script)

Direct sending is the second way a member's campaigns can reach Gmail. inboxrow's
server calls the Gmail API itself with two scopes: `gmail.send` (send only) and
`gmail.metadata` (headers and labels, never message bodies). Nothing is created
in the member's Drive and there is one consent screen. It is for **Google
Workspace** accounts; personal @gmail.com accounts keep using the Apps Script
method in section 7. Both methods share the same claim, caps, rendering and
event code (`src/server/sendBatch.ts`), so sequences, reports and notifications
behave the same.

### 8.1 Create the Gmail client (a separate Cloud project)

Use a **new** Google Cloud project, not the one from section 1. This client is
unverified on purpose (verifying `gmail.metadata` would require a CASA
assessment), and keeping it apart means its user cap or status can never affect
sign-in or Apps Script provisioning.

1. Create a project, e.g. `inboxrow-gmail`, and enable the **Gmail API**.
2. **OAuth consent screen**: User type **External**. Fill in app name
   (`inboxrow`), support email, logo, home page and privacy policy.
3. **Data Access**: add `openid`, `.../auth/userinfo.email`,
   `.../auth/userinfo.profile`, `.../auth/gmail.send`, `.../auth/gmail.metadata`.
4. **Publishing status: In production.** Do not leave it in Testing: refresh
   tokens for Testing apps expire after 7 days and every mailbox would break
   weekly. Do **not** submit it for verification.
5. **Credentials → Create OAuth client ID → Web application.** Authorized
   redirect URI: `{BETTER_AUTH_URL}/api/google/connect/callback`
   (same path as the main client).
6. Set `GOOGLE_GMAIL_CLIENT_ID` and `GOOGLE_GMAIL_CLIENT_SECRET` in Vercel.

BYO orgs (section 1, Settings → Google) don't need this client: Direct uses
their own Internal client, which only needs the Gmail API enabled and the two
Gmail scopes added on its Data Access page.

### 8.2 Run the dispatcher every minute

Direct campaigns are sent by `GET /api/cron/dispatch` (bearer `CRON_SECRET`).
Each call works for up to ~50 s and leases each mailbox, so overlapping calls
are harmless. **Nothing sends until one of these is set up.**

**Option A, Vercel Pro:** add to `vercel.json` → `crons`:

```json
{ "path": "/api/cron/dispatch", "schedule": "* * * * *" }
```

(Hobby plans reject per-minute crons at deploy time, so don't add it there.)

**Option B, any plan: Supabase pg_cron.** In the Supabase SQL editor:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Keep the secret out of the job definition.
select vault.create_secret('<CRON_SECRET value>', 'inboxrow_cron_secret');

select cron.schedule(
  'inboxrow-dispatch',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://app.inboxrow.com/api/cron/dispatch',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                    where name = 'inboxrow_cron_secret')
    ),
    timeout_milliseconds := 60000
  );
  $$
);
```

Check it with `select * from cron.job_run_details order by start_time desc limit 5;`
and `select * from net._http_response order by created desc limit 5;`.
The daily `campaign-health` cron logs a warning if a direct mailbox hasn't
synced for an hour, which almost always means the dispatcher isn't running.

### 8.3 Turning it on for a customer

1. Their **Google Workspace admin** opens Admin console → Security → API
   controls → Manage third-party app access → **Configure new app**, searches
   for the `GOOGLE_GMAIL_CLIENT_ID`, and sets it to **Trusted**. (Settings →
   Google shows them these steps and the client ID.)
2. An inboxrow **owner/admin** clicks **"Our admin has trusted inboxrow"** in
   Settings → Google. This only unlocks the button; it's there so members of
   untrusted domains never reach the unverified consent screen.
3. Each member clicks **Connect directly**. New campaigns they own then go live
   with **Go live**, with no script and no authorize popup. Campaigns already
   running on the script keep using it until they finish.

### 8.4 How it behaves

- **Sending:** every minute, per mailbox: sync replies first, then claim due
  contacts and send one at a time with the usual 10 s gap, within the same
  per-campaign and per-account (1,200 / 90) caps.
- **Replies and bounces:** polled from Gmail history every 2 minutes (headers
  only). If the history cursor has expired, it re-checks the in-sequence
  threads directly, like the script's `checkReplies`.
- **No duplicate sends:** each message carries an `X-Inboxrow-Send` key. If a
  send times out with no answer, the retry looks for that key in Sent mail
  first and records it as sent if found.
- **Revoked access** (password reset, admin removes trust, user removes the app)
  pauses that mailbox, emails the campaign owner and admins
  (`CONNECTION_BROKEN`), and shows **Reconnect** in Settings and on the campaign.
  Reconnecting resumes where it left off.
- **Disconnect** revokes the direct grant at Google.

### 8.5 Limits to know

- Users who connect **without** their domain trusting the client see Google's
  unverified warning and count toward a lifetime cap of 100 users for the
  client. The Settings gate exists to prevent that.
- Google's developer docs discourage unverified apps with restricted scopes.
  If Google ever asks for verification, that means CASA for `gmail.metadata`;
  the code doesn't change, only the client's status.

---

## 9. Shared Apps Script (enterprise option)

One Apps Script owned by inboxrow, used by every sender of the customers you
enable it for. Each sender authorizes it once; their own triggers then run as
them on Google's servers. inboxrow stores **no Gmail tokens** for them and
nothing is created in their Drive. Source: `apps-script/shared/`.

It is unverified under inboxrow's name, so outside a domain whose Workspace
admin has trusted it, users see Google's warning and count toward a lifetime
cap of 100 users. That's why it is never offered to self-serve orgs: you turn
it on per customer in `/admin` (section 10).

### 9.1 Deploy it once

1. Use a Google account inboxrow controls long-term (e.g. a
   `sending@inboxrow.com` Workspace user). It owns the script; if the account is
   deleted, every shared-script sender stops.
2. Create a Cloud project (e.g. `inboxrow-shared-script`), enable the **Gmail
   API**, and set up the OAuth consent screen: **External**, **In production**,
   app name `inboxrow`, scopes `gmail.send`, `gmail.metadata`,
   `script.scriptapp`, `script.external_request`. Don't submit for verification.
3. As that account, create a new Apps Script project. **Project Settings →
   Google Cloud Platform project → Change project**, and enter the project
   number from step 2, so the script uses a client you control (and that admins
   can trust).
4. Copy `apps-script/shared/Code.gs` and `apps-script/shared/appsscript.json`
   into it (turn on "Show appsscript.json" in Project Settings), or
   `clasp push` from `apps-script/shared/`.
5. **Project Settings → Script properties:** `INBOXROW_BASE_URL` =
   `https://app.inboxrow.com`.
6. **Deploy → New deployment → Web app.** Execute as: **User accessing the web
   app**. Who has access: **Anyone with a Google account**. Copy the `/exec` URL.
7. Set in Vercel:
   - `SHARED_SCRIPT_WEBAPP_URL` = the `/exec` URL
   - `SHARED_SCRIPT_CLIENT_ID` = the OAuth client ID Apps Script created in the
     step 2 project (Credentials page, the "Apps Script" client). Customers'
     Workspace admins trust this ID.

### 9.2 Updating it

- Time-driven triggers run the project's **latest saved code**, so saving a
  change reaches every sender at once. For changes to `doGet` (the connect
  page), also publish a new version: Deploy → Manage deployments → Edit → New
  version, keeping the same deployment so the URL doesn't change.
- **Never add a scope.** That forces every shared-script sender to re-authorize.

### 9.3 How a sender connects

Settings → Google → **Connect** (shared script) mints a single-use link valid
for 15 minutes and opens the web app. After Google's consent, the script
posts the link and the Gmail address it runs as to `/api/shared-script/register`,
gets a per-sender secret (only its hash is stored), saves it in that user's
UserProperties, and installs that user's two triggers. Disconnecting deletes
the secret on our side; the script's next call gets `revoked` and removes its
own triggers. The daily health cron emails the owner if a shared-script sender
with live campaigns hasn't checked in for an hour (usually: they removed
inboxrow's access in their Google account).

---

## 10. Choosing sending methods per customer

| Method | Transport | For | Admin step | Files in Drive | Gmail tokens held by inboxrow |
| --- | --- | --- | --- | --- | --- |
| **Direct** | Gmail API | Workspace | Trust `GOOGLE_GMAIL_CLIENT_ID` | None | Yes (encrypted) |
| **Direct (your Google app)** | Gmail API | Workspace, BYO client | None (their Internal app) | None | Yes (encrypted) |
| **Apps Script in your Drive** | Individual script | Anyone, incl. @gmail.com | None | One script per sender | No (provisioning token only) |
| **Shared Apps Script** | Shared script | Enterprise | Trust `SHARED_SCRIPT_CLIENT_ID` | None | No |

**Automatic (default, self-serve signups).** An org with no methods set in
`/admin` gets the self-serve policy. New signups land on Settings → Google
right after creating their org, with the best method preselected:
1. Direct (your Google app), if the org added its own client;
2. Direct, once an owner/admin confirms their Workspace admin trusted inboxrow;
3. otherwise Apps Script in your Drive, which works immediately (no warning on
   Workspace), plus an "upgrade to Direct" prompt with the admin steps.
The shared script is never offered automatically.

**Managed (customers you deploy).** In `/admin`, open an org's **Sending
methods**, tick the methods its members may use and pick a default. Members
then see only those, default first, and "Connect Gmail" uses the default. For
a managed org, ticking Direct means you've confirmed their Workspace admin
trusted the client, so the self-serve trust button isn't needed. Changing the
list never touches existing connections or running campaigns; it only changes
what members can connect next.

Every connect request is checked against the policy server-side, so a member
can't reach a method that isn't allowed or isn't set up.

---

## Quotas & limits (read before scaling)

- **Apps Script email quota** is the real ceiling: ~**1,500 recipients/day** on
  Workspace (vs ~100/day on consumer Gmail). The script checks
  `MailApp.getRemainingDailyQuota()` and stops when exhausted.
- **Transactional email** (verify / reset / invite, section 3) runs on a
  *separate* quota from campaigns: ~2,000 messages/day for the impersonated
  Workspace mailbox, via the Gmail API. Campaign volume cannot exhaust it, and
  it cannot exhaust any sender's campaign quota. It is sized for account mail,
  not bulk — if signups ever approach that ceiling, move it to a dedicated
  email provider rather than raising it.
- **Open tracking is approximate** — image proxies / Apple Mail Privacy Protection
  inflate or hide opens. **Reply rate** (tracked natively from Gmail threads) is the
  trustworthy metric.
- Keep volumes sane and include an unsubscribe footer to protect domain reputation.
