import { PrismaClient } from "@prisma/client";
import { encryptField, decryptField } from "@/server/crypto";

/**
 * BetterAuth stores the login-side Google OAuth tokens in the `account` table.
 * The adapter never filters/queries ON those columns (only by id / userId /
 * providerId), so we can transparently encrypt them at rest with a Prisma client
 * extension: writes are encrypted on the way in, reads are decrypted on the way
 * out, and BetterAuth is none the wiser. `password` (already scrypt-hashed) and
 * the non-secret columns are left alone. The GoogleSendingConnection tokens are
 * encrypted separately at their call sites (see server/google/*).
 */
const ACCOUNT_SECRET_FIELDS = ["accessToken", "refreshToken", "idToken"] as const;

type Rec = Record<string, unknown>;

/** Encrypt the secret token fields on an account write payload (clone-first, so
 *  the caller's object isn't mutated). Handles single objects and arrays. */
function encryptAccountWrite(data: unknown): unknown {
  if (Array.isArray(data)) return data.map(encryptAccountWrite);
  if (!data || typeof data !== "object") return data;
  const out: Rec = { ...(data as Rec) };
  for (const f of ACCOUNT_SECRET_FIELDS) {
    if (typeof out[f] === "string") out[f] = encryptField(out[f] as string);
  }
  return out;
}

/** Decrypt the secret token fields on an account record read back from the DB.
 *  Non-record results (counts, {count}, null) pass straight through. */
function decryptAccountRecord(rec: unknown): unknown {
  if (!rec || typeof rec !== "object") return rec;
  const out = rec as Rec;
  for (const f of ACCOUNT_SECRET_FIELDS) {
    if (typeof out[f] === "string") out[f] = decryptField(out[f] as string);
  }
  return out;
}

function decryptAccountResult(result: unknown): unknown {
  if (Array.isArray(result)) return result.map(decryptAccountRecord);
  return decryptAccountRecord(result);
}

const WRITE_OPS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "upsert",
]);

function createPrismaClient() {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

  return base.$extends({
    query: {
      account: {
        async $allOperations({ operation, args, query }) {
          if (WRITE_OPS.has(operation) && args && typeof args === "object") {
            const a = args as {
              data?: unknown;
              create?: unknown;
              update?: unknown;
            };
            if (a.data != null) a.data = encryptAccountWrite(a.data);
            if (operation === "upsert") {
              if (a.create != null) a.create = encryptAccountWrite(a.create);
              if (a.update != null) a.update = encryptAccountWrite(a.update);
            }
          }
          const result = await query(args);
          return decryptAccountResult(result);
        },
      },
    },
  });
}

type ExtendedPrismaClient = ReturnType<typeof createPrismaClient>;

const globalForPrisma = globalThis as unknown as {
  prisma: ExtendedPrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
