"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui";
import { syncAudienceAction } from "../actions";

export function SyncAudienceButton() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);

  async function onSync() {
    setPending(true);
    setNote(null);
    const res = await syncAudienceAction();
    setPending(false);
    if (res.ok) {
      const parts = [`${res.upserted} synced`];
      if (res.removed > 0) parts.push(`${res.removed} removed`);
      setNote(parts.join(" · "));
      router.refresh();
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      {note && <span className="text-xs text-muted tabular-nums">{note}</span>}
      <Button
        variant="secondary"
        size="sm"
        onClick={onSync}
        disabled={pending}
        title="Pull everyone you've emailed into your audience"
      >
        <ArrowPathIcon
          className={pending ? "h-4 w-4 animate-spin" : "h-4 w-4"}
          strokeWidth={1.5}
        />
        {pending ? "Syncing…" : "Sync from campaigns"}
      </Button>
    </span>
  );
}
