import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { TERMINAL_STATUSES } from "@/server/sendState";
import { senderFromSecret } from "@/server/google/sharedScript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_THREADS = 200;

/** Threads the shared script should check for replies/bounces, for this sender. */
export async function GET(req: Request) {
  const conn = await senderFromSecret(req.headers.get("x-sender-secret"));
  if (!conn) return NextResponse.json({ error: "unauthorized", revoked: true }, { status: 401 });

  await prisma.googleSendingConnection.update({
    where: { id: conn.id },
    data: { lastSyncAt: new Date() },
  });

  const contacts = await prisma.contact.findMany({
    where: {
      threadId: { not: null },
      NOT: { threadId: "" },
      status: { notIn: TERMINAL_STATUSES },
      campaign: {
        organizationId: conn.organizationId,
        createdById: conn.userId,
        transport: "SHARED_SCRIPT",
        status: { in: ["ACTIVE", "PAUSED"] },
      },
    },
    select: { id: true, email: true, threadId: true, campaignId: true },
    orderBy: { lastSentAt: "desc" },
    take: MAX_THREADS,
  });

  return NextResponse.json({
    threads: contacts.map((c) => ({
      campaignId: c.campaignId,
      contactId: c.id,
      email: c.email,
      threadId: c.threadId,
    })),
  });
}
