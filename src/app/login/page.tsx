import { redirect } from "next/navigation";
import Link from "next/link";
import { getUser } from "@/server/auth-helpers";
import { AuthForm } from "@/components/auth/AuthForm";
import { AuthLayout } from "@/components/auth/AuthLayout";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const user = await getUser();
  if (user) redirect("/dashboard");
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );

  return (
    <AuthLayout
      eyebrow="Welcome back"
      title={
        <>
          Sign in to
          <br />
          inboxrow.
        </>
      }
      subtitle="Pick up where you left off — your campaigns, sequences, and reports are right where you left them."
      footer={
        <>
          <Link href="/" className="hover:text-ink">
            ← Back to home
          </Link>
          <span aria-hidden>·</span>
          <span>© {new Date().getFullYear()} inboxrow</span>
          <span aria-hidden>·</span>
          <Link href="/privacy" className="hover:text-ink">
            Privacy
          </Link>
          <span aria-hidden>·</span>
          <Link href="/terms" className="hover:text-ink">
            Terms
          </Link>
        </>
      }
    >
      <AuthForm mode="signin" googleEnabled={googleEnabled} />
    </AuthLayout>
  );
}
