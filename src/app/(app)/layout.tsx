import { requireOrg } from "@/server/auth-helpers";
import { AppFrame } from "@/components/layout/AppFrame";

/**
 * Persistent shell for every signed-in page. The sidebar lives here so it stays
 * mounted across navigations (no re-fetch, no flicker); only the page content
 * swaps — and Suspense `loading.tsx` skeletons paint instantly while it loads.
 *
 * requireOrg() gates the whole app: signed-out users go to "/", and signed-in
 * users with no organization go to "/onboarding" to create or join one.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, org, isPlatformAdmin, isImpersonating } = await requireOrg();

  return (
    <AppFrame
      email={user.email ?? null}
      name={user.name ?? null}
      isAdmin={isPlatformAdmin}
      viewingAs={isImpersonating ? org.name : null}
    >
      {children}
    </AppFrame>
  );
}
