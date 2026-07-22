"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "@/lib/supabase-browser";

/**
 * Live campaign metrics via Supabase Realtime Broadcast. Subscribes to the
 * campaign's channel and re-runs the (force-dynamic) page the instant the
 * server records an event — opens/clicks/sends/replies show with ~no delay.
 *
 * Degrades gracefully: a slow fallback poll covers any missed ping or Realtime
 * downtime, and if the Supabase env vars are absent it runs on the poll alone.
 * Pauses while the tab is hidden; refreshes immediately on refocus.
 */
export function RealtimeRefresh({
  campaignId,
  fallbackMs = 20000,
}: {
  campaignId: string;
  fallbackMs?: number;
}) {
  const router = useRouter();

  useEffect(() => {
    // Coalesce bursts (e.g. a wave of opens) into a single refresh.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (document.hidden || pending) return;
      pending = setTimeout(() => {
        pending = null;
        router.refresh();
      }, 250);
    };

    const supabase = getSupabaseBrowser();
    let channel: RealtimeChannel | null = null;
    if (supabase) {
      channel = supabase
        .channel(`campaign:${campaignId}`)
        .on("broadcast", { event: "changed" }, refresh)
        .subscribe();
    }

    // Safety-net poll + immediate refresh on refocus.
    const interval = setInterval(refresh, fallbackMs);
    const onVisible = () => {
      if (!document.hidden) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      if (pending) clearTimeout(pending);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [router, campaignId, fallbackMs]);

  return null;
}
