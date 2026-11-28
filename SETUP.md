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
