"use client";

import { useRouter } from "next/navigation";
import { TrashIcon } from "@heroicons/react/24/outline";
import { deleteSegmentAction } from "../actions";

export function DeleteSegmentButton({
  id,
  name,
  variant = "icon",
  redirectTo,
}: {
  id: string;
  name: string;
  variant?: "icon" | "button";
  redirectTo?: string;
}) {
  const router = useRouter();
  async function onDelete() {
    if (!confirm(`Delete the segment “${name}”?`)) return;
    await deleteSegmentAction(id);
    if (redirectTo) router.push(redirectTo);
    else router.refresh();
  }

  if (variant === "button") {
    return (
      <button
        type="button"
        onClick={onDelete}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-muted transition-colors hover:border-signal-200 hover:text-signal-600"
      >
        <TrashIcon className="h-4 w-4" strokeWidth={1.5} />
        Delete
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onDelete}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-faint opacity-0 transition-all hover:bg-hover hover:text-signal-600 group-hover:opacity-100"
      aria-label={`Delete ${name}`}
    >
      <TrashIcon className="h-4 w-4" strokeWidth={1.5} />
    </button>
  );
}
