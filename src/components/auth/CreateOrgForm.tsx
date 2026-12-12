"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightIcon } from "@heroicons/react/24/outline";
import { authClient } from "@/lib/auth-client";
import { buttonClass } from "@/components/ui";

const fieldClass =
  "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent-400 focus:ring-2 focus:ring-accent-100";

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = Math.floor(Math.random() * 1e6).toString(36);
  return `${base || "org"}-${suffix}`;
}

/** Creates the user's first organization and drops them into the app. */
export function CreateOrgForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const created = await authClient.organization.create({
        name: name.trim(),
        slug: slugify(name),
      });
      if (created.error) {
        throw new Error(created.error.message || "Could not create organization");
      }
      const orgId = created.data?.id;
      if (orgId) {
        await authClient.organization.setActive({ organizationId: orgId });
      }
      // Self-serve signups go straight to connecting Gmail, where the best
      // sending method for them is preselected (Settings → Google, ?welcome).
      router.push("/settings/google?welcome=1");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 space-y-4">
      <label className="block">
        <span className="text-sm font-medium text-ink">Organization name</span>
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Acme Inc."
          className={fieldClass}
          autoFocus
        />
        <span className="mt-1.5 block text-body text-faint">
          This is your team's workspace — invite colleagues once you're in.
        </span>
      </label>

      {error && (
        <p className="rounded-lg bg-signal-50 px-3 py-2 text-sm text-signal-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy || !name.trim()}
        className={buttonClass("accent", "lg") + " group w-full"}
      >
        {busy ? "Creating…" : "Create organization"}
        <ArrowRightIcon
          className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
          strokeWidth={1.5}
        />
      </button>
    </form>
  );
}
