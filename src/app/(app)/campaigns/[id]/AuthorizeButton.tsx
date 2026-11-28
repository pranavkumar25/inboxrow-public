"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyIcon, ArrowPathIcon } from "@heroicons/react/24/outline";
import { Button, buttonClass } from "@/components/ui";
import { reconnectGoogleAction } from "@/server/actions";

type Phase = "idle" | "opening" | "waiting" | "done" | "error" | "reauth";

/**
 * One-click, in-app authorize. Opens the bound script's web-app authorizer in a
 * popup (Google's consent runs inside it), then waits for the script to report
 * back — via a fast postMessage and a status poll — and refreshes the page to
 * its "Sending live" state. No Sheet, no menu.
 */
export function AuthorizeButton({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const finish = useCallback(() => {
    stopPolling();
    setPhase("done");
    router.refresh();
  }, [router, stopPolling]);

  // Poll the campaign until the script's doGet has stamped authorizedAt. This is
  // the source of truth; the postMessage below is just a faster nudge.
  const startWaiting = useCallback(() => {
    setPhase("waiting");
    const started = Date.now();
    stopPolling();
    pollRef.current = setInterval(async () => {
      if (Date.now() - started > 3 * 60_000) {
        stopPolling(); // give up quietly after ~3 min; manual refresh still works
        return;
      }
      try {
        const res = await fetch(`/api/campaigns/${campaignId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const campaign = await res.json();
        if (campaign?.authorizedAt) finish();
      } catch {
        // transient; keep polling
      }
    }, 2500);
  }, [campaignId, finish, stopPolling]);

  // Fast path: the authorizer page postMessages us when it finishes.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.data === "inboxrow:authorized") finish();
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stopPolling();
    };
  }, [finish, stopPolling]);

  async function authorize() {
    setError(null);
    setFallbackUrl(null);
    setPhase("opening");

    // Open the popup synchronously in the click handler so it isn't blocked,
    // then point it at the URL once we have it.
    const popup = window.open(
      "",
      "inboxrow-authorize",
      "popup,width=560,height=720",
    );

    try {
      const res = await fetch(`/api/campaigns/${campaignId}/authorize-link`, {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        popup?.close();
        // A one-time Google reconnect is needed (new scope) — show the reconnect
        // button rather than a dead-end error.
        if (res.status === 403 || body.code === "reauth") {
          setPhase("reauth");
          return;
        }
        setPhase("error");
        setError(
          typeof body.error === "string"
            ? body.error
            : "Couldn't open authorization. Try again.",
        );
        return;
      }

      if (popup && !popup.closed) {
        popup.location.href = body.url;
      } else {
        // Popup was blocked — surface a link the sender can click themselves.
        setFallbackUrl(body.url);
      }
      startWaiting();
    } catch (e) {
      popup?.close();
      setPhase("error");
      setError(e instanceof Error ? e.message : "Authorization failed.");
    }
  }

  if (phase === "reauth") {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted">
          One-time: your Google connection needs an added permission before it
          can authorize sending from the app.
        </p>
        <form action={reconnectGoogleAction}>
          <input
            type="hidden"
            name="redirectTo"
            value={`/campaigns/${campaignId}`}
          />
          <button type="submit" className={buttonClass("primary", "md")}>
            <ArrowPathIcon className="h-4 w-4" strokeWidth={1.5} />
            Reconnect Google
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={authorize} disabled={phase === "opening" || phase === "waiting"}>
          <KeyIcon className="h-4 w-4" strokeWidth={1.5} />
          {phase === "waiting"
            ? "Waiting for authorization…"
            : phase === "opening"
              ? "Opening…"
              : "Authorize sending"}
        </Button>
        {phase === "waiting" && (
          <span className="text-sm text-muted">
            Approve access in the popup — this flips to live automatically.
          </span>
        )}
      </div>

      {phase === "waiting" && (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Choose your Google account, then <b>Review permissions</b>.</li>
          <li>
            Personal Gmail only: on &ldquo;Google hasn&rsquo;t verified this
            app&rdquo;, click <b>Advanced</b> → <b>Go to inboxrow sending</b>.
            It&rsquo;s your own script, running in your own account.
          </li>
          <li>
            Tick <b>Select all</b>, then <b>Continue</b>. You won&rsquo;t be
            asked again for future campaigns.
          </li>
        </ol>
      )}

      {fallbackUrl && (
        <p className="text-sm text-muted">
          Popup blocked?{" "}
          <a
            href={fallbackUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-600 underline"
          >
            Open the authorization page
          </a>
          .
        </p>
      )}
      {error && <p className="text-sm text-signal-600">{error}</p>}
    </div>
  );
}
