/**
 * Pending-signup handling.
 *
 * An account whose address has never been verified is NOT a user — it is an
 * unfinished signup. Someone who never received the activation email (it was
 * slow, it went to spam, they closed the tab) must be able to simply sign up
 * again with the same address and get a fresh activation link.
 *
 * BetterAuth's own `signUp.email` treats any existing row as taken and returns
 * a success-shaped response without creating anything, which is deliberate
 * anti-enumeration behaviour but leaves the person stuck: no new mail, no error,
 * no way forward. This module resolves that case explicitly BEFORE the normal
 * signup runs — refreshing the pending record and re-sending activation — and
 * hands back which of the three situations applied.
 *
 * A verified account is never touched here: that is a real user, and quietly
 * resetting their password from an unauthenticated form would be account
 * takeover.
 */
import { prisma } from "@/server/db";
import { auth } from "@/server/auth";

export type PendingSignupResult =
  /** No account with this address — the caller should run the normal signup. */
  | { status: "none" }
  /** Unfinished signup refreshed and a new activation email sent. */
  | { status: "restarted" }
  /** A real, verified account — the caller should send them to sign in. */
  | { status: "active" };

/** BetterAuth's email/password provider id, and the row that holds the hash. */
const CREDENTIAL_PROVIDER = "credential";

export async function restartPendingSignup(input: {
  name: string;
  email: string;
  password: string;
}): Promise<PendingSignupResult> {
  const email = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true },
  });

  if (!user) return { status: "none" };
  if (user.emailVerified) return { status: "active" };

  // Unverified ⇒ an unfinished signup. Let them take it over with whatever
  // name and password they just typed: nobody can have used this account for
  // anything, because sign-in is gated on verification.
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(input.password);
  const name = input.name.trim();

  await prisma.$transaction(async (tx) => {
    if (name) {
      await tx.user.update({ where: { id: user.id }, data: { name } });
    }
    const credential = await tx.account.findFirst({
      where: { userId: user.id, providerId: CREDENTIAL_PROVIDER },
      select: { id: true },
    });
    if (credential) {
      await tx.account.update({
        where: { id: credential.id },
        data: { password: hashed },
      });
    } else {
      // Signed up through Google first and never verified — give them the
      // credential row so the password they just chose actually works.
      await tx.account.create({
        data: {
          id: crypto.randomUUID(),
          accountId: user.id,
          providerId: CREDENTIAL_PROVIDER,
          userId: user.id,
          password: hashed,
        },
      });
    }
  });

  // Fresh activation link. Throwing here would lose the password we just set,
  // so a mail failure is logged and reported as a restart — the user can retry,
  // and the mailer logs the real cause.
  try {
    await auth.api.sendVerificationEmail({
      body: {
        email,
        callbackURL: `${(process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "")}/login`,
      },
    });
  } catch (err) {
    console.error(
      "[pendingSignup] could not resend activation to",
      email,
      err instanceof Error ? err.message : err,
    );
  }

  return { status: "restarted" };
}
