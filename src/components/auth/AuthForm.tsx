"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRightIcon } from "@heroicons/react/24/outline";
import { authClient } from "@/lib/auth-client";
import { buttonClass } from "@/components/ui";

type Mode = "signin" | "signup";

const fieldClass =
  "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent-400 focus:ring-2 focus:ring-accent-100";

/**
 * Email/password auth (BetterAuth) with an optional "Continue with Google"
 * login button. Google here is LOGIN only (non-sensitive scopes) — the Google
 * sending connection is a separate step inside Settings.
 */
export function AuthForm({
  mode,
  googleEnabled,
}: {
  mode: Mode;
  googleEnabled: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await authClient.signUp.email({
          name: name.trim() || email.split("@")[0],
          email: email.trim(),
          password,
        });
        if (error) throw new Error(error.message || "Could not create account");
      } else {
        const { error } = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (error) throw new Error(error.message || "Invalid email or password");
      }
      // Onboarding routing (create/join org) happens at /dashboard → requireOrg.
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  async function onGoogle() {
    setError(null);
    setBusy(true);
    try {
      await authClient.signIn.social({
        provider: "google",
        callbackURL: "/dashboard",
      });
    } catch {
      setError("Google sign-in failed");
      setBusy(false);
    }
  }

  return (
    <div className="mt-9">
      {googleEnabled && (
        <>
          <button
            type="button"
            onClick={onGoogle}
            disabled={busy}
            className={buttonClass("secondary", "lg") + " w-full"}
          >
            Continue with Google
          </button>
          <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-faint">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className="space-y-4">
        {mode === "signup" && (
          <label className="block">
            <span className="text-sm font-medium text-ink">Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ada Lovelace"
              className={fieldClass}
              autoComplete="name"
            />
          </label>
        )}
        <label className="block">
          <span className="text-sm font-medium text-ink">Work email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className={fieldClass}
            autoComplete="email"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-ink">Password</span>
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            className={fieldClass}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
          />
        </label>

        {error && (
          <p className="rounded-lg bg-signal-50 px-3 py-2 text-sm text-signal-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className={buttonClass("accent", "lg") + " group w-full"}
        >
          {busy
            ? "Please wait…"
            : mode === "signup"
              ? "Create account"
              : "Sign in"}
          <ArrowRightIcon
            className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
            strokeWidth={1.5}
          />
        </button>
      </form>

      <p className="mt-6 text-body text-muted">
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-accent-700 hover:underline">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New to inboxrow?{" "}
            <Link
              href="/signup"
              className="font-medium text-accent-700 hover:underline"
            >
              Create an account
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
