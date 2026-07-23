import { cache } from "react";
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { IMPERSONATION_COOKIE, isAdminEmail } from "@/server/admin";

export type SessionUser = {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
};

export type OrgSummary = {
  id: string;
  name: string;
  slug: string | null;
};

export type OrgContext = {
  /** The signed-in user. */
  user: SessionUser;
  /** The organization (tenant) the request is acting in. */
  org: OrgSummary;
  /** Role of the user in this org: owner | admin | member — or "platform" when
   *  an inboxrow platform admin is viewing an org they don't belong to. */
  role: string;
  /** Platform admin (ADMIN_EMAILS) — cross-org support access, not an org role. */
  isPlatformAdmin: boolean;
  /** True when a platform admin is "viewing as" an org they aren't a member of. */
  isImpersonating: boolean;
};

/** Request-deduplicated BetterAuth session lookup (user + active org id). */
export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

function toSessionUser(u: {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
}): SessionUser {
  return { id: u.id, name: u.name, email: u.email ?? null, image: u.image ?? null };
}

/** The signed-in user, or null. */
export async function getUser(): Promise<SessionUser | null> {
  const session = await getSession();
  return session?.user ? toSessionUser(session.user) : null;
}

/** For pages/actions that only need a signed-in user (e.g. onboarding). */
export async function requireUser(): Promise<SessionUser> {
  const user = await getUser();
  if (!user?.id) redirect("/login");
  return user;
}

/**
 * Resolve which organization the request is acting in:
 *   1. platform-admin "view as org" cookie (only honored for platform admins),
 *   2. the session's active organization (set by the org plugin / switcher),
 *   3. the user's first membership as a fallback.
 * Returns null if the user is signed out or has no organization yet.
 */
export const getOrgContext = cache(async (): Promise<OrgContext | null> => {
  const session = await getSession();
  if (!session?.user?.id) return null;
  const user = toSessionUser(session.user);
  const isPlatformAdmin = isAdminEmail(user.email);

  let orgId: string | null = null;
  let isImpersonating = false;

  if (isPlatformAdmin) {
    const target = (await cookies()).get(IMPERSONATION_COOKIE)?.value;
    if (target) {
      orgId = target;
      isImpersonating = true;
    }
  }

  if (!orgId) {
    orgId =
      (session.session as { activeOrganizationId?: string | null })
        .activeOrganizationId ?? null;
  }

  if (!orgId) {
    const first = await prisma.member.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      select: { organizationId: true },
    });
    orgId = first?.organizationId ?? null;
  }

  if (!orgId) return null;

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true, slug: true },
  });
  if (!org) return null;

  const membership = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId: orgId, userId: user.id } },
    select: { role: true },
  });

  // A non-member (only possible for a platform admin viewing as an org) has no
  // org role; anyone else must be a member to act in the org.
  if (!membership && !isImpersonating) return null;

  return {
    user,
    org,
    role: membership?.role ?? "platform",
    isPlatformAdmin,
    isImpersonating,
  };
});

/**
 * For app pages/actions: returns the active org context or redirects. Signed-out
 * users go to /login; signed-in users with no org go to /onboarding to create
 * or join one. Every data query in the app scopes through `org.id`.
 */
export async function requireOrg(): Promise<OrgContext> {
  const user = await getUser();
  if (!user?.id) redirect("/login");
  const ctx = await getOrgContext();
  if (!ctx) redirect("/onboarding");
  return ctx;
}

/** Non-redirecting variant for API routes (returns null instead of redirecting). */
export async function getOrgContextForApi(): Promise<OrgContext | null> {
  return getOrgContext();
}

/** Gate platform-admin-only routes/actions. Returns the signed-in admin. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await getUser();
  if (!user?.id) redirect("/login");
  if (!isAdminEmail(user.email)) redirect("/dashboard");
  return user;
}
