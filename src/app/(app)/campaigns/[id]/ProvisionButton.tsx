"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { WrenchIcon, ArrowRightIcon } from "@heroicons/react/24/outline";
import { Button, ButtonLink } from "@/components/ui";

export function ProvisionButton({ campaignId }: { campaignId: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the failure is a missing Google connection — a setup step, not a
  // fault — so we render a "Connect Google" CTA instead of a bare error.
  const [needsGoogle, setNeedsGoogle] = useState(false);
  const router = useRouter();

  async function provision() {
    setLoading(true);
    setError(null);
    setNeedsGoogle(false);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/provision`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body.code === "google_setup") {
          setNeedsGoogle(true);
          setError(
            "Your Google account isn't connected yet — connect it once, then provision.",
          );
          return;
        }
        setError(
          typeof body.error === "string"
            ? body.error
            : "Provisioning failed. Check the server logs.",
        );
        return;
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Provisioning failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <Button onClick={provision} disabled={loading}>
        <WrenchIcon className="h-4 w-4" strokeWidth={1.5} />
        {loading ? "Provisioning…" : "Provision Sheet + script"}
      </Button>
      {error && <p className="mt-2 text-sm text-signal-600">{error}</p>}
      {needsGoogle && (
        <ButtonLink
          href="/settings/google"
          variant="accent"
          size="sm"
          className="mt-2"
        >
          Connect Google
          <ArrowRightIcon className="h-4 w-4" strokeWidth={1.5} />
        </ButtonLink>
      )}
    </div>
  );
}
