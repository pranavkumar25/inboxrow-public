"use client";

import * as React from "react";
import { PencilSquareIcon } from "@heroicons/react/24/outline";
import type { Segment } from "@/data/segments";
import { SegmentFormModal } from "./SegmentFormModal";

/**
 * Edit affordance for a segment. Renders a compact icon button by default
 * (for cards); pass `variant="button"` for a labelled button (detail page).
 */
export function EditSegmentButton({
  segment,
  variant = "icon",
}: {
  segment: Segment;
  variant?: "icon" | "button";
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-faint opacity-0 transition-all hover:bg-hover hover:text-ink group-hover:opacity-100"
          aria-label={`Edit ${segment.name}`}
        >
          <PencilSquareIcon className="h-4 w-4" strokeWidth={1.5} />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-hover"
        >
          <PencilSquareIcon className="h-4 w-4" strokeWidth={1.5} />
          Edit
        </button>
      )}
      <SegmentFormModal
        open={open}
        onClose={() => setOpen(false)}
        segment={segment}
      />
    </>
  );
}
