"use client";

import * as React from "react";
import { PlusIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui";
import { SegmentFormModal } from "./SegmentFormModal";

export function CreateSegmentButton({
  variant = "default",
}: {
  variant?: "default" | "empty";
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        size={variant === "empty" ? "md" : "sm"}
        onClick={() => setOpen(true)}
      >
        <PlusIcon className="h-4 w-4" strokeWidth={1.5} />
        Create segment
      </Button>
      <SegmentFormModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
