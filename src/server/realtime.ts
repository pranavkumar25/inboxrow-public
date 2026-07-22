const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Fire a content-free "changed" ping to a campaign's Supabase Realtime channel
 * so any open dashboard refreshes instantly the moment we record an event.
 *
 * Broadcast-only: the payload carries no data, just the signal to re-fetch. The
 * page stays the source of truth (Prisma) — the client just calls router.refresh().
 *
 * Fire-and-forget by contract: this ALWAYS resolves and swallows errors so a
 * Realtime hiccup can never block or fail event ingestion. Call it with `void`.
 * No-ops silently when Supabase env vars are absent (polling still covers it).
 */
export async function broadcastCampaignChange(campaignId: string): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  try {
    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          { topic: `campaign:${campaignId}`, event: "changed", payload: {} },
        ],
      }),
      // Never let a slow Realtime endpoint stall the ingestion request path.
      signal: AbortSignal.timeout(2500),
    });
  } catch {
    // Best-effort only — the client's fallback poll still catches the update.
  }
}
