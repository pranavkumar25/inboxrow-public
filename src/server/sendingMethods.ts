import type { SendingMethod, SendingTransport } from "@prisma/client";
import { prisma } from "@/server/db";
import { isConsumerGmail } from "@/server/sendState";

/**
 * Which sending methods a member can use, and which one is best for them.
 *
 * Two policies, per organization:
 *   - AUTOMATIC (allowedSendingMethods empty): self-serve signups from the
 *     website. Every method that works is offered and the best is recommended:
 *     the org's own client if it has one, else Direct once their Workspace
 *     admin has trusted inboxrow, else the individual script, which works
 *     immediately (no warning on Workspace) with a prompt to upgrade to Direct.
 *     The shared script is never offered automatically: it's unverified under
 *     inboxrow's name, so untrusted users would hit its 100-user cap.
 *   - MANAGED (non-empty): a platform admin picked the methods in /admin for a
 *     customer deployed by hand. Members only see those, default first.
 */

export const METHOD_TRANSPORT: Record<SendingMethod, SendingTransport> = {
  DIRECT: "GMAIL_API",
  DIRECT_BYO: "GMAIL_API",
  SCRIPT_INDIVIDUAL: "APPS_SCRIPT",
  SCRIPT_SHARED: "SHARED_SCRIPT",
};

/** The connect route's ?mode= value for each method. */
export const METHOD_MODE: Record<SendingMethod, "direct" | "direct_byo" | "script" | "shared"> = {
  DIRECT: "direct",
  DIRECT_BYO: "direct_byo",
  SCRIPT_INDIVIDUAL: "script",
  SCRIPT_SHARED: "shared",
};

export const METHOD_LABEL: Record<SendingMethod, string> = {
  DIRECT: "Direct",
  DIRECT_BYO: "Direct (your Google app)",
  SCRIPT_INDIVIDUAL: "Apps Script in your Drive",
  SCRIPT_SHARED: "Shared Apps Script",
};

export const ALL_METHODS: SendingMethod[] = ["DIRECT", "DIRECT_BYO", "SCRIPT_INDIVIDUAL", "SCRIPT_SHARED"];

export type MethodUnavailableReason =
  | "not_configured" // the deployment lacks the client / script for it
  | "not_trusted" // Direct: the org hasn't confirmed Workspace admin trust
  | "no_byo" // Direct (BYO): the org hasn't added its own client
  | "not_allowed" // managed org: not on the admin's list
  | "personal_gmail"; // Direct needs a Workspace account

export type MethodOption = {
  method: SendingMethod;
  available: boolean;
  reason: MethodUnavailableReason | null;
};

export type SendingPolicy = {
  managed: boolean;
  /** Methods to show, in display order (managed: the allowed list, default first). */
  options: MethodOption[];
  /** The method "Connect Gmail" uses, or null if nothing is available. */
  recommended: SendingMethod | null;
};

type OrgPolicyFields = {
  googleClientId: string | null;
  gmailDirectTrustedAt: Date | null;
  allowedSendingMethods: SendingMethod[];
  defaultSendingMethod: SendingMethod | null;
};

function envFlags() {
  return {
    central: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    centralGmail: Boolean(process.env.GOOGLE_GMAIL_CLIENT_ID && process.env.GOOGLE_GMAIL_CLIENT_SECRET),
    sharedScript: Boolean(process.env.SHARED_SCRIPT_WEBAPP_URL),
  };
}

/** Pure policy decision, so it can be checked without a database. */
export function decidePolicy(
  org: OrgPolicyFields,
  opts: { email?: string | null; env?: ReturnType<typeof envFlags> } = {},
): SendingPolicy {
  const env = opts.env ?? envFlags();
  const managed = org.allowedSendingMethods.length > 0;
  const consumer = isConsumerGmail(opts.email);
  const hasByo = Boolean(org.googleClientId);

  const check = (m: SendingMethod): MethodUnavailableReason | null => {
    if (managed && !org.allowedSendingMethods.includes(m)) return "not_allowed";
    switch (m) {
      case "DIRECT":
        if (!env.centralGmail) return "not_configured";
        // A platform admin enabling Direct for a managed org has confirmed
        // the customer's trust step; self-serve orgs confirm it in Settings.
        if (!managed && !org.gmailDirectTrustedAt) return "not_trusted";
        return consumer ? "personal_gmail" : null;
      case "DIRECT_BYO":
        if (!hasByo) return "no_byo";
        return consumer ? "personal_gmail" : null;
      case "SCRIPT_INDIVIDUAL":
        return hasByo || env.central ? null : "not_configured";
      case "SCRIPT_SHARED":
        if (!managed) return "not_allowed";
        return env.sharedScript ? null : "not_configured";
    }
  };

  const order: SendingMethod[] = managed
    ? [
        ...(org.defaultSendingMethod && org.allowedSendingMethods.includes(org.defaultSendingMethod)
          ? [org.defaultSendingMethod]
          : []),
        ...ALL_METHODS.filter((m) => org.allowedSendingMethods.includes(m) && m !== org.defaultSendingMethod),
      ]
    : // Automatic: shared is hidden; Direct (BYO) only matters for BYO orgs.
      (["DIRECT_BYO", "DIRECT", "SCRIPT_INDIVIDUAL"] as SendingMethod[]).filter(
        (m) => m !== "DIRECT_BYO" || hasByo,
      );

  const options = order.map((method) => {
    const reason = check(method);
    return { method, available: reason === null, reason };
  });
  const recommended = options.find((o) => o.available)?.method ?? null;
  return { managed, options, recommended };
}

/** The sending policy for one member of an org. */
export async function getSendingPolicy(orgId: string, email?: string | null): Promise<SendingPolicy> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      googleClientId: true,
      gmailDirectTrustedAt: true,
      allowedSendingMethods: true,
      defaultSendingMethod: true,
    },
  });
  if (!org) return { managed: false, options: [], recommended: null };
  return decidePolicy(org, { email });
}

/** True when `method` is currently usable by this member. */
export async function methodAvailable(
  orgId: string,
  method: SendingMethod,
  email?: string | null,
): Promise<{ ok: boolean; reason: MethodUnavailableReason | null }> {
  const policy = await getSendingPolicy(orgId, email);
  const opt = policy.options.find((o) => o.method === method);
  return opt ? { ok: opt.available, reason: opt.reason } : { ok: false, reason: "not_allowed" };
}
