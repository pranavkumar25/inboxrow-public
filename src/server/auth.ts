import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { organization } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/server/db";
import {
  sendVerificationEmail,
  sendResetPasswordEmail,
  sendInvitationEmail,
} from "@/server/email";

/**
 * BetterAuth server instance — inboxrow's identity + organization layer.
 *
 * Two things are deliberately DECOUPLED here:
 *
 *  1. LOGIN (this file): email/password, plus an optional "Sign in with Google"
 *     that requests only openid/email/profile — all NON-sensitive scopes, so
 *     the centralized inboxrow Google client needs no Google verification.
 *
 *  2. The Google SENDING connection (server/google/*): a SEPARATE OAuth grant
 *     that asks for the sensitive Sheets/Drive/Apps Script scopes, using either
 *     the org's own BYO OAuth client or the centralized one. That flow stores
 *     its tokens in GoogleSendingConnection, NOT in the BetterAuth account row.
 *
 * The organization plugin owns organization/member/invitation and stamps the
 * session's activeOrganizationId (the tenant the request is acting in).
 */

const googleLogin =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          // Login only — no sensitive scopes. The sending connection asks for
          // Sheets/Drive/Apps Script separately (see server/google/connect.ts).
          scope: ["openid", "email", "profile"],
        },
      }
    : undefined;

export const auth = betterAuth({
  appName: "inboxrow",
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  emailAndPassword: {
    enabled: true,
    // Gated by env so we don't lock users out before the Loops verification
    // template is live. Set REQUIRE_EMAIL_VERIFICATION=true to enforce it.
    requireEmailVerification: process.env.REQUIRE_EMAIL_VERIFICATION === "true",
    sendResetPassword: async ({ user, url }) => {
      await sendResetPasswordEmail(user.email, user.name ?? "", url);
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendVerificationEmail(user.email, user.name ?? "", url);
    },
  },
  ...(googleLogin ? { socialProviders: googleLogin } : {}),
  session: {
    // Cache the session in a signed cookie to avoid a DB round-trip on every
    // request; still backed by the Session table for revocation.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  plugins: [
    organization({
      // A brand-new signup has no org yet; the onboarding flow creates one and
      // sets it active. Members can belong to more than one org and switch.
      allowUserToCreateOrganization: true,
      async sendInvitationEmail(data) {
        const base = process.env.BETTER_AUTH_URL ?? "";
        await sendInvitationEmail({
          to: data.email,
          inviterName:
            data.inviter.user.name || data.inviter.user.email || "A teammate",
          orgName: data.organization.name,
          role: data.role,
          inviteLink: `${base}/accept-invitation/${data.id}`,
        });
      },
    }),
    // Must be last — flushes Set-Cookie headers on Next.js server actions.
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
