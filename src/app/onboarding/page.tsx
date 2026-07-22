import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { CreateOrgForm } from "@/components/auth/CreateOrgForm";
import { Brand } from "@/components/layout/Brand";

/**
 * Shown to a signed-in user who has no organization yet. Creating one makes them
 * its owner and drops them into the app. (Invited users join via their invite
 * link, which adds them to the inviting org directly.)
 */
export default async function OnboardingPage() {
  const user = await requireUser();

  const membership = await prisma.member.findFirst({
    where: { userId: user.id },
    select: { organizationId: true },
  });
  if (membership) redirect("/dashboard");

  return (
    <main className="flex min-h-dvh items-center justify-center bg-subtle px-6 py-16">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-pop ring-1 ring-black/5">
        <Brand height={26} />
        <p className="eyebrow mt-8">Welcome{user.name ? `, ${user.name}` : ""}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Create your organization
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Your organization is the workspace your whole team shares — campaigns,
          audience, and templates live here. Each teammate then connects their
          own Gmail and sends on their own daily quota.
        </p>
        <CreateOrgForm />
      </div>
    </main>
  );
}
