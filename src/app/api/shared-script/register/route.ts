import { NextResponse } from "next/server";
import { z } from "zod";
import { registerSharedSender, SharedLinkError } from "@/server/google/sharedScript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ token: z.string().min(10), email: z.string().min(3) });

/**
 * Called by the shared Apps Script (running as the sender) right after they
 * authorize it from the single-use link in Settings. Binds their Gmail address
 * to their inboxrow membership and returns the per-sender secret the script
 * keeps in that user's UserProperties.
 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    const secret = await registerSharedSender(parsed.data.token, parsed.data.email);
    return NextResponse.json({ secret });
  } catch (err) {
    if (err instanceof SharedLinkError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    throw err;
  }
}
