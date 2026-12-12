/**
 * How the direct sender reacts to a Gmail API / OAuth failure.
 *
 *   auth       Google no longer accepts the grant (revoked, password reset,
 *              admin removed trust, scope unticked). Nothing was sent. Pause
 *              the mailbox and ask the member to reconnect.
 *   transient  Rate or quota limit. Nothing was sent. Stop this run; the
 *              contact is re-offered later.
 *   uncertain  The request may have reached Gmail (5xx, timeout, dropped
 *              connection). Stop this run and keep the idempotency key, so the
 *              retry checks Sent mail before sending again.
 *   permanent  This message can never go (bad recipient, malformed MIME).
 *              Record FAILED for the contact and carry on with the next one.
 */
export type GmailErrorKind = "auth" | "transient" | "uncertain" | "permanent";

export type ClassifiedError = { kind: GmailErrorKind; status: number | null; message: string };

/** Raised when a mailbox's grant is dead; the dispatcher marks it broken. */
export class GmailAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GmailAuthError";
  }
}

type GaxiosLike = {
  code?: string | number;
  status?: number;
  message?: string;
  response?: {
    status?: number;
    data?: unknown;
  };
};

const AUTH_REASONS = new Set([
  "invalid_grant",
  "unauthorized_client",
  "invalid_client",
  "insufficientpermissions",
  "access_token_scope_insufficient",
  "forbidden",
  "domainpolicy",
  "autherror",
  "unauthenticated",
  "permission_denied",
]);

const TRANSIENT_REASONS = new Set([
  "ratelimitexceeded",
  "userratelimitexceeded",
  "dailylimitexceeded",
  "quotaexceeded",
  "resource_exhausted",
  "backenderror",
]);

const NETWORK_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPIPE",
  "ECONNABORTED",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "ABORT_ERR",
]);

/** Pull every machine-readable reason Google put in an error body. */
function reasonsOf(data: unknown): string[] {
  const out: string[] = [];
  if (!data || typeof data !== "object") return out;
  const d = data as Record<string, unknown>;
  // OAuth token endpoint: { error: "invalid_grant", error_description }
  if (typeof d.error === "string") out.push(d.error);
  // API errors: { error: { status, errors: [{ reason }], details: [{ reason }] } }
  const e = d.error as Record<string, unknown> | undefined;
  if (e && typeof e === "object") {
    if (typeof e.status === "string") out.push(e.status);
    for (const key of ["errors", "details"] as const) {
      const list = e[key];
      if (Array.isArray(list)) {
        for (const item of list) {
          const r = (item as Record<string, unknown>)?.reason;
          if (typeof r === "string") out.push(r);
        }
      }
    }
  }
  return out.map((r) => r.toLowerCase());
}

export function classifyGmailError(err: unknown): ClassifiedError {
  const e = (err ?? {}) as GaxiosLike;
  const message = e.message ? String(e.message) : String(err);
  const statusRaw = e.response?.status ?? e.status ?? (typeof e.code === "number" ? e.code : undefined);
  const status = typeof statusRaw === "number" ? statusRaw : null;
  const reasons = reasonsOf(e.response?.data);
  const lower = message.toLowerCase();

  if (err instanceof GmailAuthError) return { kind: "auth", status, message };

  if (reasons.some((r) => AUTH_REASONS.has(r)) || lower.includes("invalid_grant")) {
    // A 403 "forbidden" can also be a sending limit; check the limit reasons first.
    if (!reasons.some((r) => TRANSIENT_REASONS.has(r))) {
      return { kind: "auth", status, message };
    }
  }
  if (status === 401) return { kind: "auth", status, message };

  if (status === 429 || reasons.some((r) => TRANSIENT_REASONS.has(r))) {
    return { kind: "transient", status, message };
  }
  if (lower.includes("sending limit") || lower.includes("limit exceeded")) {
    return { kind: "transient", status, message };
  }
  if (status === 403) return { kind: "auth", status, message };

  if (status !== null && status >= 500) return { kind: "uncertain", status, message };
  if (status === null) {
    const code = typeof e.code === "string" ? e.code.toUpperCase() : "";
    if (NETWORK_CODES.has(code) || lower.includes("timeout") || lower.includes("socket hang up") || lower.includes("network")) {
      return { kind: "uncertain", status, message };
    }
    // Unknown, response-less failure: assume it may have gone out.
    return { kind: "uncertain", status, message };
  }

  return { kind: "permanent", status, message };
}

/** True for a 404 (deleted thread or message, expired history cursor). */
export function isNotFound(err: unknown): boolean {
  const e = (err ?? {}) as GaxiosLike;
  return e.response?.status === 404 || e.status === 404 || e.code === 404;
}
