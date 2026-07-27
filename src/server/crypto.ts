import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";

/**
 * AES-256-GCM at-rest encryption for sensitive values (e.g. refresh tokens we
 * manage ourselves). Key comes from TOKEN_ENCRYPTION_KEY (32-byte base64).
 */
function key(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY is not set");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must decode to 32 bytes (base64)");
  }
  return buf;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, enc].map((b) => b.toString("base64")).join(".");
}

export function decrypt(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/** Constant-time string compare that also tolerates unequal lengths. */
function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Constant-time check used to authenticate the Apps Script -> app ingest
 * webhook (X-Ingest-Secret header) against a SPECIFIC campaign's secret.
 *
 * Each campaign gets its own random `ingestSecret` at provision time (stored on
 * the Campaign row and written into that campaign's own Google Sheet), so a
 * secret read from one org's Sheet can never authenticate a call scoped to
 * another org's campaign. `expected` is null for a campaign provisioned before
 * per-campaign secrets existed — such a campaign must be re-synced (which mints
 * one) before its script can talk to the API again; we fail closed until then.
 */
export function verifyCampaignSecret(
  expected: string | null | undefined,
  provided: string | null,
): boolean {
  if (!expected || !provided) return false;
  return safeEqual(provided, expected);
}

/** A URL-safe random secret (used for per-campaign ingest secrets). */
export function randomSecret(): string {
  return randomBytes(24).toString("base64url");
}

// ─── Column-level encryption for mixed (legacy plaintext + new ciphertext) ──
// Used to encrypt BetterAuth `account` OAuth tokens at rest via a Prisma client
// extension (see server/db.ts). Ciphertext is tagged with a version prefix so a
// row written before encryption was enabled (plaintext) is left untouched on
// read — letting the change roll out over a table with mixed rows.
const FIELD_PREFIX = "enc:v1:";

/** Encrypt a nullable DB field value. Idempotent (won't double-encrypt) and
 *  null/empty-safe, so it's safe to run over every write. */
export function encryptField<T extends string | null | undefined>(value: T): T {
  if (value == null || value === "") return value;
  if (value.startsWith(FIELD_PREFIX)) return value; // already encrypted
  return (FIELD_PREFIX + encrypt(value)) as T;
}

/** Inverse of encryptField. A value without the prefix is assumed legacy
 *  plaintext and returned unchanged; an undecryptable one is returned as-is
 *  rather than throwing into a caller (e.g. BetterAuth) that can't handle it. */
export function decryptField<T extends string | null | undefined>(value: T): T {
  if (value == null || !value.startsWith(FIELD_PREFIX)) return value;
  try {
    return decrypt(value.slice(FIELD_PREFIX.length)) as T;
  } catch {
    return value;
  }
}

/**
 * HMAC tag for tamper-proofing public links (tracking pixels, click redirects,
 * unsubscribe). Fails closed: without a signing key we cannot produce or verify
 * a tag, so link signing/verification must not silently degrade to "".
 */
function signingKey(): string {
  const secret = process.env.INGEST_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "No signing key: set INGEST_SECRET (or BETTER_AUTH_SECRET) to sign links.",
    );
  }
  return secret;
}

/** Full-length HMAC-SHA256 tag (hex) for `value`. */
export function sign(value: string): string {
  return createHmac("sha256", signingKey()).update(value).digest("hex");
}

/** Constant-time verification of a `sign()` tag. Never throws on a bad tag. */
export function verifySignature(value: string, provided: string | null): boolean {
  if (!provided) return false;
  try {
    return safeEqual(provided, sign(value));
  } catch {
    return false;
  }
}
