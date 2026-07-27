import { redirect } from "next/navigation";
import Link from "next/link";
import { getUser } from "@/server/auth-helpers";
import { AuthForm } from "@/components/auth/AuthForm";
import { AuthLayout } from "@/components/auth/AuthLayout";

export const metadata = { title: "Create your account" };

export default async function SignUpPage() {
  const user = await getUser();
  if (user) redirect("/dashboard");
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );

  return (
    <AuthLayout
      eyebrow="Get started"
      title="Create your account"
      subtitle="Set up your team in minutes. You'll create or join your organization next — no credit card required."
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
      <AuthForm mode="signup" googleEnabled={googleEnabled} />
    </AuthLayout>
  );
}
