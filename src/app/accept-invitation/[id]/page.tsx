import { redirect } from "next/navigation";
import { getUser } from "@/server/auth-helpers";
import { prisma } from "@/server/db";
import { AcceptInvite } from "@/components/auth/AcceptInvite";
import { Brand } from "@/components/layout/Brand";

/**
 * Landing page for an org invitation link (emailed via server/email.ts).
 * Signed-out users are sent to sign in first (with the invite preserved as the
 * return path).
 */
export default async function AcceptInvitationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getUser();
  if (!user) redirect(`/?next=${encodeURIComponent(`/accept-invitation/${id}`)}`);

  const invitation = await prisma.invitation.findUnique({
    where: { id },
    select: {
      status: true,
      email: true,
      role: true,
      expiresAt: true,
      organization: { select: { name: true } },
    },
  });

  const invalid =
    !invitation ||
    invitation.status !== "pending" ||
    invitation.expiresAt < new Date();

  return (
    <main className="flex min-h-dvh items-center justify-center bg-subtle px-6 py-16">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-pop ring-1 ring-black/5">
        <Brand height={26} />
        {invalid ? (
          <>
            <h1 className="mt-8 text-2xl font-semibold tracking-tight text-ink">
              Invitation unavailable
            </h1>
            <p className="mt-2 text-sm text-muted">
              This invitation has expired or was already used. Ask the organization
              owner to send a new one.
            </p>
          </>
        ) : (
          <>
            <p className="eyebrow mt-8">You're invited</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              Join {invitation!.organization.name}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              You'll join as <span className="font-medium text-ink">{invitation!.role ?? "member"}</span>.
              Campaigns, audience, and templates are shared across the team; you'll
              connect your own Gmail to send.
            </p>
            <AcceptInvite invitationId={id} />
          </>
        )}
      </div>
    </main>
  );
}
