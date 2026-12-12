# inboxrow

Multi-organization mail-merge + sequencing that sends from **each user's own
Gmail** via a bound Apps Script, with a Next.js control plane. Deployed at
**app.inboxrow.com**.

## How it works

- **Tenancy.** An **Organization** is a customer. Each org has many **members**
  (roles: owner / admin / member). Campaigns, audience, and templates are
  **shared across the org** (scoped by `organizationId`).
- **Auth.** [BetterAuth](https://better-auth.com) — email/password plus an
  optional "Continue with Google" (login only, non-sensitive scopes). The
  organization plugin owns org / member / invitation.
- **Sending stays on each user's Gmail**, on *their* daily quota (~1,500/day on
  Workspace). There are four methods; self-serve orgs get the best available
  one automatically, and you pick per customer in `/admin`
  ([SETUP.md §10](SETUP.md)). The two main ones:
  - **Direct** (Google Workspace): inboxrow's server sends through the Gmail
    API with `gmail.send` + `gmail.metadata` (headers only). One consent
    screen, nothing in the user's Drive. Needs the customer's Workspace admin
    to trust inboxrow's Gmail client once (or a BYO client). Driven by the
    per-minute `/api/cron/dispatch`. See [SETUP.md §8](SETUP.md).
  - **Apps Script** (any account, incl. personal @gmail.com): one standalone
    script in the sender's Drive, created with their first campaign and reused
    by every later one, so they authorize Gmail once per Google account.
  - Plus **Direct (your Google app)** through an org's own client, and the
    **Shared Apps Script** enterprise option (one inboxrow-owned script, no
    Gmail tokens stored; [SETUP.md §9](SETUP.md)).
  All share the same claim/caps/render/event code (`src/server/sendBatch.ts`).
- **Two Google connection modes (per org):**
  - **Centralized** (default) — all orgs use inboxrow's one OAuth client
    (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`). Zero setup for customers;
    needs a one-time light Google review for the sensitive Sheets/Drive/Script
    scopes.
  - **BYO** — an org pastes its own Google Cloud OAuth client (Settings →
    Google). Stored AES-256-GCM encrypted; the app stays "Internal" to their
    Workspace, so **no Google verification is ever required**. Fully isolated
    quota + consent screen.
  - The choice is per-org and switchable at any time — `googleClientId` /
    `googleClientSecret` on `Organization` are nullable; null ⇒ centralized.

The web-app OAuth client only *provisions*; Gmail send/read are authorized
separately by the sender's Apps Script under their own account (`gmail.modify`,
not full `mail.google.com`). Personal @gmail.com senders see Google's
"unverified app" screen on that one-time consent; Workspace senders don't,
because the script's owner and user are in the same domain.

## Stack

- Next.js 15 (App Router) · React 19 · TypeScript · Tailwind
- Prisma over Postgres (hosted on Supabase — Postgres only, not Supabase Auth)
- BetterAuth (identity + organizations) · googleapis (provisioning)
- Supabase Realtime for live campaign metrics

## Getting started

```bash
pnpm install
cp .env.example .env.local     # fill in a NEW Supabase project + secrets
pnpm db:migrate:deploy         # apply prisma/migrations to the database
pnpm dev
```

Then, in the app: **sign up → create your organization → Settings → Google**
(connect your Gmail; an admin optionally pastes the org's own credentials).
Optionally `pnpm db:seed` to populate demo audience/templates per org.

See [SETUP.md](SETUP.md) for the Google Cloud + deployment details.
