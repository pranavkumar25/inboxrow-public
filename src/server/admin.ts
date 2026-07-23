/**
 * Platform admin access is granted by a server-only allowlist (ADMIN_EMAILS),
 * not a DB role — it can never be set by a client. This is inboxrow staff /
 * support access ACROSS organizations, separate from an org's own roles
 * (owner/admin/member). A platform admin may "view as" an organization; the
 * target organizationId is held in an httpOnly cookie that is only ever honored
 * when the signed-in user is a platform admin (see getOrgContext in auth-helpers).
 */

/** Comma-separated emails, e.g. ADMIN_EMAILS="pk@pranavkumar.co,other@x.com". */
export const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export function isAdminEmail(email?: string | null): boolean {
  return !!email && ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

/** httpOnly cookie holding the organizationId a platform admin is viewing as. */
export const IMPERSONATION_COOKIE = "ibr_view_as";
