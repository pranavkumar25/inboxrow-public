import { cache } from "react";
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/server/db";

/**
 * Scopes the WEB APP needs to provision and manage the per-campaign Sheet.
 * Note: the Gmail SEND/READ permissions are NOT here — those are authorized
 * separately by the bound Apps Script at first run (under the sender's own
 * account), which is what lets us send on the sender's Gmail quota.
 *
 *   drive.file        create the campaign spreadsheet (per-file, least-privilege)
 *   spreadsheets      write contacts + config + read status back
 *   script.projects   create/update the bound Apps Script attached to the Sheet
 *   script.deployments deploy that script as a web app so the sender can authorize
 *                      sending from an in-app popup (no Sheet-menu detour)
 */
const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/script.projects",
  "https://www.googleapis.com/auth/script.deployments",
].join(" ");

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database" },
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      authorization: {
        params: {
          scope: GOOGLE_SCOPES,
          access_type: "offline", // get a refresh_token
          prompt: "consent", // force refresh_token issuance on re-consent
          include_granted_scopes: "true",
        },
      },
    }),
  ],
  callbacks: {
    session({ session, user }) {
      if (session.user) session.user.id = user.id;
      return session;
    },
  },
  events: {
    // NextAuth doesn't refresh a linked account's stored OAuth tokens/scopes on
    // re-login. Persist them ourselves so re-consenting to a newly-added scope
    // (e.g. script.deployments) actually reaches the server-side Google client —
    // otherwise the DB keeps the old, narrower grant and calls 403.
    async signIn({ account }) {
      if (account?.provider !== "google" || !account.providerAccountId) return;
      await prisma.account.updateMany({
        where: {
          provider: "google",
          providerAccountId: account.providerAccountId,
        },
        data: {
          access_token: account.access_token ?? undefined,
          refresh_token: account.refresh_token ?? undefined,
          expires_at:
            typeof account.expires_at === "number"
              ? account.expires_at
              : undefined,
          scope: account.scope ?? undefined,
          id_token: account.id_token ?? undefined,
          token_type: account.token_type ?? undefined,
        },
      });
    },
  },
});

/**
 * Request-deduplicated session lookup. With the database session strategy each
 * `auth()` call is a Postgres round-trip; wrapping it in React `cache()` means
 * the layout, page, and any nested server components share a single query per
 * request instead of one each. Prefer this over `auth()` in server components.
 */
export const getSession = cache(() => auth());
