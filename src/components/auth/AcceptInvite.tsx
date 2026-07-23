"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui";

/** Accept (or decline) an org invitation for the signed-in user. */
export function AcceptInvite({ invitationId }: { invitationId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);

  async function accept() {
    setError(null);
    setBusy("accept");
    try {
      const res = await authClient.organization.acceptInvitation({ invitationId });
      if (res.error) throw new Error(res.error.message || "Could not accept");
      const orgId = res.data?.invitation?.organizationId;
      if (orgId) await authClient.organization.setActive({ organizationId: orgId });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(null);
    }
  }

  async function reject() {
    setBusy("reject");
    try {
      await authClient.organization.rejectInvitation({ invitationId });
      router.push("/");
    } catch {
      setBusy(null);
    }
  }

  return (
    <div className="mt-6">
      {error && (
        <p className="mb-4 rounded-lg bg-signal-50 px-3 py-2 text-sm text-signal-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="accent" size="md" onClick={accept} disabled={busy !== null}>
          {busy === "accept" ? "Joining…" : "Accept invitation"}
        </Button>
        <Button variant="ghost" size="md" onClick={reject} disabled={busy !== null}>
          Decline
        </Button>
      </div>
    </div>
  );
}
