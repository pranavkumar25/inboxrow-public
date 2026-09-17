"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRightIcon,
  EyeIcon,
  EyeSlashIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";
import { authClient } from "@/lib/auth-client";
import { restartPendingSignupAction } from "@/app/signup/actions";
import { buttonClass, inputClass, Label, cn } from "@/components/ui";

type Mode = "signin" | "signup";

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
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /**
   * Set when signup succeeds but BetterAuth withholds a session because
   * REQUIRE_EMAIL_VERIFICATION is on. Without this the form pushed to
   * /dashboard, which found no session and bounced the new user straight back
   * to the login page with no explanation.
   */
  const [verifySent, setVerifySent] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "signup") {
        const resolvedName = name.trim() || email.split("@")[0];

        // An unverified address is an unfinished signup, not a taken one. Clear
        // that case first, otherwise BetterAuth returns a success-shaped
        // response without sending anything and the person is stuck with no
        // activation email and no error.
        const pending = await restartPendingSignupAction({
          name: resolvedName,
          email: email.trim(),
          password,
        });
        if (pending.status === "active") {
          throw new Error(
            "An account with this email already exists. Sign in instead, or reset your password.",
          );
        }
        if (pending.status === "restarted") {
          setVerifySent(email.trim());
          setBusy(false);
          return;
        }

        const { data, error } = await authClient.signUp.email({
          name: resolvedName,
          email: email.trim(),
          password,
        });
        if (error) throw new Error(error.message || "Could not create account");
        // A null token means sign-in is gated on email verification. There is
        // no session to route with, so confirm instead of navigating.
        if (!data?.token) {
          setVerifySent(email.trim());
          setBusy(false);
          return;
        }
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

  if (verifySent) {
    return (
      <div className="mt-8">
        <div className="rounded-xl border border-line bg-subtle/60 p-5">
          <p className="text-card font-medium text-ink">Check your email</p>
          <p className="mt-1.5 text-body leading-relaxed text-muted">
            We sent a confirmation link to{" "}
            <span className="font-medium text-ink">{verifySent}</span>. Open it
            to activate your account, then sign in.
          </p>
          <p className="mt-3 text-body leading-relaxed text-faint">
            Nothing yet? Check your spam folder — the link expires in an hour.
          </p>
        </div>
        <Link
          href="/login"
          className={cn(buttonClass("secondary", "lg"), "mt-5 w-full")}
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-8">
      {googleEnabled && (
        <>
          <button
            type="button"
            onClick={onGoogle}
            disabled={busy}
            className={cn(buttonClass("secondary", "lg"), "w-full gap-2.5")}
          >
            <GoogleGlyph />
            Continue with Google
          </button>
          <div className="my-6 flex items-center gap-3 text-micro font-medium uppercase tracking-eyebrow text-faint">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className="space-y-4">
        {mode === "signup" && (
          <div className="space-y-1.5">
            <Label htmlFor="name">Name</Label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ada Lovelace"
              className={cn(inputClass, "h-11 text-card")}
              autoComplete="name"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="email">Work email</Label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className={cn(inputClass, "h-11 text-card")}
            autoComplete="email"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            {mode === "signin" && (
              <span className="text-caption text-faint">Min. 8 characters</span>
            )}
          </div>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className={cn(inputClass, "h-11 pr-11 text-card")}
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              tabIndex={-1}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-faint transition-colors hover:text-muted"
            >
              {showPassword ? (
                <EyeSlashIcon className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <EyeIcon className="h-4 w-4" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </div>

        {error && (
          <p className="flex items-start gap-2 rounded-lg bg-signal-50 px-3 py-2.5 text-body text-signal-700">
            <ExclamationCircleIcon
              className="mt-px h-4 w-4 shrink-0"
              strokeWidth={1.5}
            />
            <span>{error}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className={cn(buttonClass("accent", "lg"), "group w-full")}
        >
          {busy
            ? "Please wait…"
            : mode === "signup"
              ? "Create account"
              : "Sign in"}
          {!busy && (
            <ArrowRightIcon
              className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
              strokeWidth={1.5}
            />
          )}
        </button>
      </form>

      <p className="mt-6 text-body text-muted">
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-medium text-ink underline-offset-2 hover:underline"
            >
              Sign in
            </Link>
          </>
        ) : (
          <>
            New to inboxrow?{" "}
            <Link
              href="/signup"
              className="font-medium text-ink underline-offset-2 hover:underline"
            >
              Create an account
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

/** The multi-color Google mark for the OAuth button. */
function GoogleGlyph() {
  return (
    <svg className="h-[18px] w-[18px]" viewBox="0 0 18 18" aria-hidden>
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.997 8.997 0 0 0 0 9c0 1.452.348 2.826.957 4.038l3.007-2.332Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.582c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.167 6.656 3.582 9 3.582Z"
      />
    </svg>
  );
}
