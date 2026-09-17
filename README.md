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
- **Sending stays on each user's Gmail.** When a member provisions a campaign,
  inboxrow creates a Google Sheet + a bound **Apps Script** in *their* Drive; the
  script sends from *their* Gmail on *their* daily quota (~1,500/day on
  Workspace). inboxrow's server never sends mail itself.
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
separately by the bound Apps Script under each sender's own account.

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
