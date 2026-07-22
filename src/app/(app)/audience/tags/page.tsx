import { requireOrg } from "@/server/auth-helpers";
import { listTags } from "@/server/audience";
import { TagsClient } from "./TagsClient";

export const dynamic = "force-dynamic";

export default async function TagsPage() {
  const { org } = await requireOrg();
  const tags = await listTags(org.id);

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">Label and organize your contacts.</p>
      <TagsClient tags={tags} />
    </div>
  );
}
