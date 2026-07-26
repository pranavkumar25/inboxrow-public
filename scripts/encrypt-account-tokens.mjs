/**
 * One-time backfill: encrypt the BetterAuth `account` OAuth tokens that were
 * written as plaintext before column encryption was enabled (see server/db.ts).
 *
 * The Prisma extension auto-heals mixed rows over time (any future write
 * encrypts), but tokens that are never re-written would stay plaintext — this
 * encrypts them all now. Idempotent: rows already tagged `enc:v1:` are skipped,
 * so it's safe to re-run. Uses the SAME AES-256-GCM format as server/crypto.ts.
 *
 * Usage (dry run by default):
 *   npx dotenv -e .env.local -- node scripts/encrypt-account-tokens.mjs
 *   npx dotenv -e .env.local -- node scripts/encrypt-account-tokens.mjs --apply
 */
import { createCipheriv, randomBytes } from "node:crypto";

const FIELD_PREFIX = "enc:v1:";
const FIELDS = ["accessToken", "refreshToken", "idToken"];

function key() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY is not set");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must decode to 32 bytes (base64)");
  }
  return buf;
}

function encryptField(value) {
  if (value == null || value === "" || value.startsWith(FIELD_PREFIX)) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = [iv, tag, enc].map((b) => b.toString("base64")).join(".");
  return FIELD_PREFIX + payload;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const { PrismaClient } = await import("@prisma/client");
  // Raw client on purpose — bypass the encrypt/decrypt extension so we read the
  // true stored bytes and decide per-field whether they still need encrypting.
  const prisma = new PrismaClient();

  try {
    key(); // fail fast if the key is missing/invalid
    const accounts = await prisma.account.findMany({
      select: { id: true, accessToken: true, refreshToken: true, idToken: true },
    });

    let toUpdate = 0;
    let fieldsEncrypted = 0;
    for (const acct of accounts) {
      const data = {};
      for (const f of FIELDS) {
        const v = acct[f];
        if (typeof v === "string" && v !== "" && !v.startsWith(FIELD_PREFIX)) {
          data[f] = encryptField(v);
          fieldsEncrypted++;
        }
      }
      if (Object.keys(data).length === 0) continue;
      toUpdate++;
      if (apply) {
        await prisma.account.update({ where: { id: acct.id }, data });
      }
    }

    console.log(
      `${accounts.length} account row(s) scanned; ${toUpdate} row(s) / ` +
        `${fieldsEncrypted} field(s) ${apply ? "encrypted" : "would be encrypted"}.`,
    );
    if (!apply) {
      console.log("\nDRY RUN — no changes written. Re-run with --apply to persist.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
