import { redirect } from "next/navigation";
import { getUser } from "@/server/auth-helpers";
import { AuthForm } from "@/components/auth/AuthForm";
import { Brand } from "@/components/layout/Brand";

export default async function SignUpPage() {
  const user = await getUser();
  if (user) redirect("/dashboard");
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );

  return (
    <main className="flex min-h-dvh items-center justify-center bg-subtle px-6 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-pop ring-1 ring-black/5">
        <Brand height={26} />
        <h1 className="mt-8 text-2xl font-semibold tracking-tight text-ink">
          Create your account
        </h1>
        <p className="mt-2 text-sm text-muted">
          You'll set up (or join) your organization next.
        </p>
        <AuthForm mode="signup" googleEnabled={googleEnabled} />
      </div>
    </main>
  );
}
